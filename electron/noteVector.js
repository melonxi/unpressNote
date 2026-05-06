const { OpenAIEmbeddings } = require("@langchain/openai");
const { OllamaEmbeddings } = require("@langchain/ollama");
const { HuggingFaceTransformersEmbeddings } = require("@langchain/community/embeddings/hf_transformers");
const path = require('path');
const { app } = require('electron');
const lancedb = require("@lancedb/lancedb");
const arrow = require("apache-arrow");

// 设置 LanceDB 的路径
process.env.LANCEDB_LIBRARY_PATH = app.isPackaged
  ? path.join(process.resourcesPath, 'lancedb')
  : path.join(__dirname, '../node_modules/@lancedb/lancedb/dist');

class NoteVectorStore {
  constructor() {
    this.vectorStore = null;
    this.embeddings = null;
    this.vectorStoreDirectory = path.join(app.getPath('userData'), 'LanceDB', 'noteVectorStore');
    this.db = null;
    this.table = null;
  }

  async initialize(embeddingConfig) {
    // 在初始化时动态导入并设置环境
    const { env } = await import('@xenova/transformers');
    const transformersPath = app.isPackaged
      ? path.join(process.resourcesPath, 'transformers')
      : path.join(app.getPath('userData'), 'transformers');
    
    env.localModelPath = transformersPath;
    env.cacheDir = transformersPath;
    env.allowRemoteModels = false;
    env.useFSCache = true;
    env.allowLocalModels = true;

    this.embeddings = this.createEmbeddings(embeddingConfig);

    try {
      console.log("尝试连接LanceDB数据库，路径：", this.vectorStoreDirectory);
      this.db = await lancedb.connect(this.vectorStoreDirectory);
      
      try {
        this.table = await this.db.openTable("notes");
        console.log('已加载现有笔记向量存储表');
      } catch (error) {
        console.log('未找到笔记向量存储表，创建新的笔记向量存储表');
        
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
          new arrow.Field("content", new arrow.Utf8(), true),
          new arrow.Field("noteid", new arrow.Utf8(), true)
        ]);
        this.table = await this.db.createEmptyTable("notes", schema);
      }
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

    // 添加这个新方法来获取嵌入维度
    async getEmbeddingDimension() {
      const testEmbedding = await this.embeddings.embedQuery("测试文本");
      return testEmbedding.length;
    }

  async addNote(noteId, summary) {
    console.log(`开始将笔记 ${noteId} 添加到向量存储中`);
    const vector = await this.embeddings.embedQuery(summary);
    console.log(`笔记摘要嵌入完成，向量长度为：${vector.length}`);
    const record = {
      vector: vector,
      content: summary,
      noteid: noteId.toString()
    };
    console.log(`准备添加的笔记记录：`, record);
    await this.table.add([record]);
    console.log('笔记记录添加成功');
  }

  async removeNote(noteId) {
    try {
      await this.table.delete(`noteid = "${noteId}"`);
      console.log('笔记向量删除成功');
    } catch (error) {
      console.error('删除笔记向量时出错：', error);
      throw error;
    }
  }
  
  async updateNote(noteId, newSummary) {
    try {
      // 获取新的向量嵌入
      console.log(`开始更新笔记 ${noteId} 的摘要`);
      const newVector = await this.embeddings.embedQuery(newSummary);
      console.log(`笔记摘要嵌入完成，向量长度为：${newVector.length}`);
      const updateRecord = {
        vector: newVector,
        content: newSummary,
        noteid: noteId.toString()
      };
      console.log(`准备更新的笔记记录：`, updateRecord);
      await this.table.update({
        where: `noteid = '${noteId}'`,
        values: {
          vector: newVector,
          content: newSummary
        }
      });
      
      console.log(`笔记 ${noteId} 更新成功`);
    } catch (error) {
      console.error('更新笔记时出错：', error);
      throw error;
    }
  }

  async searchSimilarNotes(query, k = 5) {
    console.log(`执行笔记搜索，查询: "${query}", k: ${k}`);
    const queryVector = await this.embeddings.embedQuery(query);
    const results = await this.table.search(queryVector)
    .distanceType("cosine")
    .limit(k)
    .toArray();
    console.log("笔记搜索完成",results.map(item=>item._distance));
    const scoredResults = results.map(item => {
        //console.log("处理结果项:", item.vector.length);
        //const score = this.cosineSimilarity(queryVector, item.vector);
        return [
          {
            pageContent: item.content,
            metadata: {
              noteId: item.noteid,
            }
          },
          item._distance
        ];
    });
    return scoredResults;
  }



  async hasNote(noteId) {
    try {
      const results = await this.table.query()
        .where(`noteid = '${noteId}'`)
        .limit(1)
        .toArray();
      return results.length > 0;
    } catch (error) {
      console.error('查询笔记是否存在时出错：', error);
      throw error;
    }
  }
  async deleteSavedNoteIndex() {
    await this.db.dropTable("notes");
    console.log('已删除notes表');
  }
}

module.exports = new NoteVectorStore();
