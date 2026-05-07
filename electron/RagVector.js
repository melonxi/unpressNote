const { createOllamaEmbeddings } = require('./embedding/ollamaEmbeddings');
const { writeProfile, deleteProfile } = require('./embedding/indexProfile');
const {
  RAG_TABLE_NAME,
  createRagIndexProfile,
  ensureRagIndexProfile,
} = require('./embedding/ragVectorIndex');
const { buildKeywordIndex } = require('./rag/retrieval/keywordRetriever');
const { retrieveHybridCandidates } = require('./rag/retrieval/hybridRetriever');
const { getRagIndexStatus } = require('./rag/indexStatus');
const { buildStaleChunkDeleteWhere, readRowsForNote, splitCachedDocuments } = require('./rag/chunkCache');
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

function createRagVectorSchema(embeddingDimension) {
  return new arrow.Schema([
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
    new arrow.Field("chunkindex", new arrow.Int32(), true),
    new arrow.Field("chunkid", new arrow.Utf8(), true),
    new arrow.Field(
      "headingpath",
      new arrow.List(new arrow.Field("item", new arrow.Utf8(), true)),
      true,
    ),
    new arrow.Field("blocktype", new arrow.Utf8(), true),
    new arrow.Field("tokenestimate", new arrow.Int32(), true),
    new arrow.Field("contenthash", new arrow.Utf8(), true),
  ]);
}

class RagVector extends EventEmitter {
  constructor() {
    super();
    this.vectorStore = null;
    this.embeddings = null;
    this.vectorStoreDirectory = path.join(app.getPath('userData'), 'LanceDB', 'ragVectorStore');
    this.db = null;
    this.table = null;
    this.activeWorkers = new Map(); // 跟踪活动的 workers
    this.lastRetrievalTrace = null;
    this.keywordIndex = null;
  }

  async initialize(embeddingConfig) {
    this.embeddings = this.createEmbeddings(embeddingConfig);

    try {
      this.db = await lancedb.connect(this.vectorStoreDirectory);
      const embeddingDimension = await this.getEmbeddingDimension();
      const now = new Date().toISOString();
      const tableNames = await this.db.tableNames();
      const openedExistingTable = tableNames.includes(RAG_TABLE_NAME);

      if (openedExistingTable) {
        this.table = await this.db.openTable(RAG_TABLE_NAME);
      } else {
        console.log('未找到RAG向量存储表，创建新的RAG向量存储表');

        console.log(`嵌入维度为：${embeddingDimension}`);
        const schema = createRagVectorSchema(embeddingDimension);
        this.table = await this.db.createEmptyTable(RAG_TABLE_NAME, schema);
      }
      if (openedExistingTable) {
        await ensureRagIndexProfile({
          table: this.table,
          tableName: RAG_TABLE_NAME,
          vectorStoreDirectory: this.vectorStoreDirectory,
          embeddingConfig: this.embeddings.config,
          embeddingDimension,
          timestamp: now,
          logger: console,
        });
      } else {
        writeProfile(
          this.vectorStoreDirectory,
          createRagIndexProfile(this.embeddings.config, embeddingDimension, now),
        );
      }
      this.keywordIndex = await buildKeywordIndex({ table: this.table });
      console.log(`rag_vectors keyword index built: ${this.keywordIndex.chunkCount} chunks`);
      console.log("rag_vectors表初始化完成");
    } catch (error) {
      console.error('初始化LanceDB时出错：', error);
      throw error;
    }
  }

  createEmbeddings(embeddingConfig) {
    return createOllamaEmbeddings(embeddingConfig);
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
            this.table = await this.db.openTable(RAG_TABLE_NAME);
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
          vectorStoreDirectory: this.vectorStoreDirectory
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

  async addDocumentsCached(docs) {
    if (!docs || !docs.length) {
      throw new Error('No documents provided');
    }

    const noteId = docs[0].metadata.noteId;
    const existingRows = await readRowsForNote(this.table, noteId);
    const { cachedDocs, changedDocs } = splitCachedDocuments(docs, existingRows);
    const incomingHashes = new Set(docs.map((doc) => doc.metadata.contentHash));
    const staleRows = existingRows.filter((row) => !incomingHashes.has(row.contenthash));

    if (staleRows.length > 0) {
      await this.table.delete(buildStaleChunkDeleteWhere(noteId, incomingHashes));
    }

    if (changedDocs.length === 0) {
      return {
        type: 'success',
        noteId,
        totalChunks: docs.length,
        cachedChunks: cachedDocs.length,
        indexedChunks: 0,
        deletedStaleChunks: staleRows.length,
        message: 'All chunks already indexed',
      };
    }

    const result = await this.addDocuments(changedDocs);
    return {
      ...result,
      totalChunks: docs.length,
      cachedChunks: cachedDocs.length,
      indexedChunks: changedDocs.length,
      deletedStaleChunks: staleRows.length,
    };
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

  async performRAG(queryOrQueries, k, noteId = null, options = {}) {
    const queries = Array.isArray(queryOrQueries) ? queryOrQueries : [queryOrQueries]
    const strategyName = options.rerankStrategyName || 'heuristic'
    console.log(
      `执行RAG搜索，queries=${queries.length}, k=${k}${noteId ? `, noteId: ${noteId}` : ''}, strategy: ${strategyName}`,
    );
    try {
      const rerankStrategy = await this.resolveRerankStrategy(strategyName)

      let candidates, trace
      if (queries.length <= 1) {
        ({ candidates, trace } = await retrieveHybridCandidates({
          query: queries[0],
          k,
          noteId,
          table: this.table,
          embeddings: this.embeddings,
          keywordIndex: this.keywordIndex,
          rerank: true,
          rerankStrategy,
        }));
      } else {
        const { retrieveMultiQuery } = require('./rag/retrieval/multiQueryRetriever')
        ;({ candidates, trace } = await retrieveMultiQuery({
          queries,
          k,
          noteId,
          table: this.table,
          embeddings: this.embeddings,
          keywordIndex: this.keywordIndex,
          rerankStrategy,
        }))
      }

      this.lastRetrievalTrace = trace;

      console.log(`RAG搜索完成（${trace.retriever}，${candidates.length} 个结果）`);

      return candidates.map((candidate) => [
        {
          pageContent: candidate.pageContent,
          metadata: candidate.metadata,
        },
        candidate.distance,
      ]);
    } catch (error) {
      console.error('执行RAG搜索时出错：', error);
      throw error;
    }
  }

  async resolveRerankStrategy(name) {
    if (name === 'cross-encoder') {
      if (!this._crossEncoderStrategy) {
        const { createCrossEncoderStrategy } = require('./rag/retrieval/crossEncoderReranker')
        const { createCrossEncoderScoreFn } = require('./rag/retrieval/crossEncoderModel')
        const scoreFn = createCrossEncoderScoreFn({ app: require('electron').app })
        this._crossEncoderStrategy = createCrossEncoderStrategy({ scoreFn })
      }
      return this._crossEncoderStrategy
    }
    return null
  }

  async deleteSavedRagIndex() {
    if (!this.db) {
      this.db = await lancedb.connect(this.vectorStoreDirectory);
    }
    const tableNames = await this.db.tableNames();
    if (tableNames.includes(RAG_TABLE_NAME)) {
      await this.db.dropTable(RAG_TABLE_NAME);
    }
    deleteProfile(this.vectorStoreDirectory);
    this.table = null;
    this.keywordIndex = null;
    console.log('已删除rag_vectors表');
  }

  async getIndexStatus() {
    const db = this.db || await lancedb.connect(this.vectorStoreDirectory);
    return getRagIndexStatus({ db, vectorStoreDirectory: this.vectorStoreDirectory });
  }

  async removeDocuments(noteId) {
    console.log(`开始从向量存储中移除noteId为 ${noteId} 的文档`);
    const initialCount = await this.table.countRows();

    try {
      await this.table.delete(`noteid = "${noteId}"`);
      const finalCount = await this.table.countRows();
      console.log(`删除完成，实际删除的行数：${initialCount - finalCount}`);

      if (this.keywordIndex) {
        for (const [chunkId, row] of this.keywordIndex.idToRow) {
          if (row && row.noteid === noteId) {
            this.keywordIndex.idToRow.delete(chunkId);
          }
        }
      }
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
