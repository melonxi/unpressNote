const { OpenAIEmbeddings } = require("@langchain/openai");
const { OllamaEmbeddings } = require("@langchain/ollama");
const { HuggingFaceTransformersEmbeddings } = require("@langchain/community/embeddings/hf_transformers");
const path = require('path');
const { app } = require('electron');
const lancedb = require("@lancedb/lancedb");
const arrow = require("apache-arrow");
const { Worker } = require('worker_threads');
const EventEmitter = require('events');

// 设置 LanceDB 的路径
process.env.LANCEDB_LIBRARY_PATH = app.isPackaged
  ? path.join(process.resourcesPath, 'lancedb')
  : path.join(__dirname, '../node_modules/@lancedb/lancedb/dist');

class RagVector extends EventEmitter {
  constructor() {
    super();
    this.vectorStore = null;
    this.embeddings = null;
    this.vectorStoreDirectory = path.join(app.getPath('userData'), 'LanceDB', 'ragVectorStore');
    this.db = null;
    this.table = null;
    this.activeWorkers = new Map(); // 跟踪活动的 workers
  }

  async initialize(embeddingConfig) {
    // 在初始化时动态导入并设置环境
    const { env } = await import('@xenova/transformers');
    const transformersPath = app.isPackaged
      ? path.join(process.resourcesPath, 'transformers')
      : path.join(app.getPath('userData'), 'transformers');
    
    env.localModelPath = transformersPath;
    env.cacheDir = transformersPath;
    //禁用远程模型
    env.allowRemoteModels = false;
    env.useFSCache = true;
    env.allowLocalModels = true;

    this.embeddings = this.createEmbeddings(embeddingConfig);

    try {
      this.db = await lancedb.connect(this.vectorStoreDirectory);
      
      try {
        this.table = await this.db.openTable("rag_vectors");
      } catch (error) 
        {
        console.log('未找到RAG向量存储表，创建新的RAG向量存储表');
        
        const embeddingDimension = await this.getEmbeddingDimension();
        console.log(`嵌入维度为：${embeddingDimension}`);
        const schema = new arrow.Schema([
            new arrow.Field(
                "vector",
                new arrow.FixedSizeList(
                    embeddingDimension,
                  new arrow.Field("item", new arrow.Float32(), true),
                ),
              ),
          new arrow.Field("text", new arrow.Utf8(), true),
          new arrow.Field("noteid", new arrow.Utf8(), true),
          new arrow.Field("source", new arrow.Utf8(), true),
          new arrow.Field("timestamp", new arrow.Int64(), true),
          new arrow.Field("chunkindex", new arrow.Int32(), true)
        ]);
        this.table = await this.db.createEmptyTable("rag_vectors", schema);
      }
      console.log("rag_vectors表初始化完成");
    } catch (error) {
      console.error('初始化LanceDB时出错：', error);
      throw error;
    }
  }

  createEmbeddings(embeddingConfig) {
    // 如果没有配置，使用默认的 HuggingFace 模型
    if (!embeddingConfig || !embeddingConfig.interfaceType) {
      console.log('使用默认 HuggingFace 模型: BAAI/bge-small-zh-v1.5');
      return new HuggingFaceTransformersEmbeddings({
        model: "BAAI/bge-small-zh-v1.5",
        pretrainedOptions: {
          quantized: false
        }
      });
    }
  
    // 根据配置创建相应的 embeddings
    switch (embeddingConfig.interfaceType) {
      case 'openai':
        return new OpenAIEmbeddings({
          openAIApiKey: embeddingConfig.apiKey,
          modelName: embeddingConfig.model,
        });
        
      case 'ollama':
        return new OllamaEmbeddings({
          baseUrl: embeddingConfig.baseUrl,
          model: embeddingConfig.model,
          requestOptions: {
            useMmap: embeddingConfig.useMmap,
            numThread: embeddingConfig.numThread,
            numGpu: embeddingConfig.numGpu,
          },
        });
        
      case 'huggingface':
        return new HuggingFaceTransformersEmbeddings({
          model: embeddingConfig.model || "BAAI/bge-small-zh-v1.5",
          pretrainedOptions: {
            quantized: false
          }
        });
        
      default:
        console.log('使用默认 HuggingFace 模型: BAAI/bge-small-zh-v1.5');
        return new HuggingFaceTransformersEmbeddings({
          model: "BAAI/bge-small-zh-v1.5",
          pretrainedOptions: {
            quantized: false
          }
        });
    }
  }

  async addDocuments(docs) {
    return new Promise((resolve, reject) => {
      const noteId = docs[0].metadata.noteId;
      console.log(`Starting worker for noteId: ${noteId}`);
      
      const worker = new Worker(path.join(__dirname, 'workers', 'vectorWorker.js'));
      
      // 存储 worker 引用
      this.activeWorkers.set(noteId, worker);

      // 处理 worker 消息
      worker.on('message', async (message) => {
        console.log(`Received message from worker for noteId ${noteId}:`, message.type);
        this.emit('vectorStatus', message);
        
        if (message.type === 'success') {
          // 在工作线程成功后重新打开表
          try {
            this.table = await this.db.openTable("rag_vectors");
            console.log('Successfully reopened table after worker completion');
            this.cleanupWorker(noteId);
            resolve(message);
          } catch (error) {
            console.error('Error reopening table:', error);
            this.cleanupWorker(noteId);
            reject(error);
          }
        } else if (message.type === 'error') {
          console.error('Worker error details:', message.error, message.stack);
          this.cleanupWorker(noteId);
          reject(new Error(message.error));
        }
      });

      // 处理 worker 错误
      worker.on('error', (error) => {
        console.error(`Worker error for noteId ${noteId}:`, error);
        this.emit('vectorStatus', {
          type: 'error',
          noteId,
          error: error.message,
          stack: error.stack
        });
        this.cleanupWorker(noteId);
        reject(error);
      });

      // 处理 worker 退出
      worker.on('exit', (code) => {
        console.log(`Worker for noteId ${noteId} exited with code ${code}`);
        this.cleanupWorker(noteId);
        // 只有在非成功消息的情况下才处理退出码
        if (code !== 0 && !this.hasReceivedSuccess) {
          const error = new Error(`Worker stopped with exit code ${code}`);
          this.emit('vectorStatus', {
            type: 'error',
            noteId,
            error: error.message
          });
          reject(error);
        }
      });

      try {
        // 发送数据到 worker
        const workerData = {
          docs,
          embeddingConfig: this.embeddings.config,
          vectorStoreDirectory: this.vectorStoreDirectory,
          transformersPath: app.isPackaged
            ? path.join(process.resourcesPath, 'transformers')
            : path.join(app.getPath('userData'), 'transformers')
        };
        
        console.log(`Sending data to worker for noteId ${noteId}`);
        worker.postMessage(workerData);
      } catch (error) {
        console.error(`Error sending data to worker for noteId ${noteId}:`, error);
        this.cleanupWorker(noteId);
        reject(error);
      }
    });
  }

  // 清理 worker
  cleanupWorker(noteId) {
    const worker = this.activeWorkers.get(noteId);
    if (worker) {
      // 给 worker 一些时间完成清理
      setTimeout(() => {
        worker.terminate();
        this.activeWorkers.delete(noteId);
      }, 100);
    }
  }

  // 清理所有活动的 workers
  async cleanup() {
    for (const [noteId, worker] of this.activeWorkers) {
      await worker.terminate();
      this.activeWorkers.delete(noteId);
    }
  }

  async performRAG(query, k, noteId = null) {
    console.log(`执行RAG搜索，查询: "${query}", k: ${k}${noteId ? `, noteId: ${noteId}` : ''}`);
    try {
      const queryVector = await this.embeddings.embedQuery(query);
      
      // 创搜索链
      let searchChain = this.table.search(queryVector)
        .distanceType("cosine")
        .limit(k);
      
      // 如果指定了noteId，添加过滤条件
      if (noteId) {
        searchChain = searchChain.where(`noteid = "${noteId}"`);
      }

      const results = await searchChain.toArray();

      console.log(`RAG搜索完成，找到 ${results.length} 个结果`);
      
      // 计算每个结果的相似度分数
      const scoredResults = results.map(item => {
        //console.log("处理结果项:", item.vector.length);
        //const score = this.cosineSimilarity(queryVector, item.vector);
        return [
          {
            pageContent: item.text,
            metadata: {
              noteId: item.noteid,
              source: item.source,
              timestamp: item.timestamp,
              chunkIndex: item.chunkindex
            }
            
          },
          item._distance
          
        ];
      });

      //console.log("最终评分结果:", scoredResults);
      return scoredResults;
    } catch (error) {
      console.error('执行RAG搜索时出错：', error);
      throw error;
    }
  }

  async deleteSavedRagIndex() {
    await this.db.dropTable("rag_vectors");
    console.log('已删除rag_vectors表');
  }

  async removeDocuments(noteId) {
    console.log(`开始从向量存储中移除noteId为 ${noteId} 的文档`);
    const initialCount = await this.table.countRows();

    try {
      await this.table.delete(`noteid = "${noteId}"`);
      const finalCount = await this.table.countRows();
      console.log(`删除完成，实际删除的行数：${initialCount - finalCount}`);
    } catch (error) {
      console.error('删除文档时出错：', error);
      throw error;
    }
  }

  // 添加这个新方法来获取入维度
  async getEmbeddingDimension() {
    // 使用一个简单的文本来获取嵌入维度
    const testEmbedding = await this.embeddings.embedQuery("测试文本");
    return testEmbedding.length;
  }

  // 新增方法：按条件过滤文档
  async filterDocuments(condition) {
    const results = await this.table.filter(condition).execute();
    return results;
  }

  // 新增方法：更新文档
  async updateDocuments(condition, updates) {
    await this.table.update(condition, updates);
  }

  // 新增方法：获取表的统计信息
  async getTableStats() {
    return await this.table.stats();
  }

  // 新增方法：执行复杂查询
  async executeQuery(query) {
    return await this.table.query(query).execute();
  }

  // 新增方法：计算余弦相似度
  cosineSimilarity(vecA, vecB) {
    // 确保两个向量都是数组
    const arrayA = Array.isArray(vecA) ? vecA : Object.values(vecA);
    const arrayB = Array.isArray(vecB) ? vecB : Object.values(vecB);

    if (arrayA.length !== arrayB.length) {
      console.error('向量长度不匹配:', arrayA.length, arrayB.length);
      return 0; // 或者抛出一个错误
    }

    const dotProduct = arrayA.reduce((sum, a, i) => sum + a * arrayB[i], 0);
    const magnitudeA = Math.sqrt(arrayA.reduce((sum, a) => sum + a * a, 0));
    const magnitudeB = Math.sqrt(arrayB.reduce((sum, b) => sum + b * b, 0));

    if (magnitudeA === 0 || magnitudeB === 0) {
      console.error('向量大小为零');
      return 0; // 避免除以零
    }

    return dotProduct / (magnitudeA * magnitudeB);
  }
}

module.exports = new RagVector();
