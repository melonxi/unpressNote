const { OpenAIEmbeddings } = require("@langchain/openai");
const { OllamaEmbeddings } = require("@langchain/ollama");
const path = require('path');
const { app } = require('electron');
const lancedb = require("@lancedb/lancedb");
const arrow = require("apache-arrow");
const { HuggingFaceTransformersEmbeddings } = require("@langchain/community/embeddings/hf_transformers");

// 设置 LanceDB 的路径
process.env.LANCEDB_LIBRARY_PATH = app.isPackaged
  ? path.join(process.resourcesPath, 'lancedb')
  : path.join(__dirname, '../node_modules/@lancedb/lancedb/dist');

class ChatVectorStore {
  constructor() {
    this.vectorStore = null;
    this.embeddings = null;
    this.vectorStoreDirectory = path.join(app.getPath('userData'), 'LanceDB', 'chatVectorStore');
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
    //如果嵌入模型是huggingface模型，通过this.getEmbeddingDimension来下载模型
    const embeddingDimension = await this.getEmbeddingDimension();
    console.log(`嵌入维度为：${embeddingDimension}`);
    console.log("embeddings",this.embeddings)
    try {
      console.log("尝试连接LanceDB数据库，路径：", this.vectorStoreDirectory);
      this.db = await lancedb.connect(this.vectorStoreDirectory);
      
      try {
        this.table = await this.db.openTable("chat_vectors");
        console.log('已加载现有聊天向量存储表');
      } catch (error) {
        console.log('未找到聊天向量存储表，创建新的聊天向量存储表');
        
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
          new arrow.Field("chatid", new arrow.Utf8(), true)
        ]);
        this.table = await this.db.createEmptyTable("chat_vectors", schema);
      }
      console.log("chat_vectors表初始化完成");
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
          quantized: false // Add this to use unquantized model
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
            quantized: false // Add this to use unquantized model
          }
        });
        
      default:
        console.log('使用默认 HuggingFace 模型: BAAI/bge-small-zh-v1.5');
        return new HuggingFaceTransformersEmbeddings({
          model: "BAAI/bge-small-zh-v1.5",
          pretrainedOptions: {
            quantized: false // Add this to use unquantized model
          }
        });
    }
  }

    // 添加这个新方法来获取嵌入维度
  async getEmbeddingDimension() {
    const testEmbedding = await this.embeddings.embedQuery("测试文本");
    return testEmbedding.length;
  }

  async addChat(chatId, summary) {
    console.log(`开始将聊天 ${chatId} 添加到向量存储中`);
    const vector = await this.embeddings.embedQuery(summary);
    console.log(`聊天摘要嵌入完成，向量长度为：${vector.length}`);
    const record = {
      vector: vector,
      content: summary,
      chatid: chatId.toString()
    };
    console.log(`准备添加的聊天记录：`, record);
    await this.table.add([record]);
    console.log('聊天记录添加成功');
  }

  async removeChat(chatId) {
    console.log(`开始从向量存储中移除chatId为 ${chatId} 的聊天记录`);
    try {
      await this.table.delete(`chatid = "${chatId}"`);
      console.log(`已执行删除操作`);
    } catch (error) {
      console.error('删除聊天记录时出错：', error);
      throw error;
    }
  }

  async updateChat(chatId, newSummary) {
    try {
      // First, create the embedding for the new summary
      console.log(`开始更新聊天 ${chatId} 的摘要`);
      const newVector = await this.embeddings.embedQuery(newSummary);
      console.log(`聊天摘要嵌入完成，向量长度为：${newVector.length}`);
      const newRecord = {
        vector: newVector,
        content: newSummary,
        chatid: chatId.toString()
      };
      console.log(`准备更新的聊天记录：`, newRecord);
      // Update both the vector and content fields where chatid matches
      await this.table.update({
        where: `chatid = '${chatId}'`,
        values: {
          vector: newVector,
          content: newSummary
        }
      });
      console.log(`聊天记录更新成功`);
    } catch (error) {
      console.error('Error updating chat:', error);
      throw error;
    }
  }

  async searchSimilarChats(query, k = 5) {
    const queryVector = await this.embeddings.embedQuery(query);
    const results = await this.table.search(queryVector)
    .distanceType("cosine")
    .limit(k)
    .toArray();
    console.log("聊天搜索完成",results.map(item=>item._distance));
    const scoredResults = results.map(item => {
        return [
            {
                pageContent: item.content,
                metadata: {
                    chatId: item.chatid,
                }
            },
            item._distance
        ];
    });
    return scoredResults;
  }



  async hasChat(chatId) {
    try {
      const results = await this.table.query()
        .where(`chatid = '${chatId}'`)
        .limit(1)
        .toArray();
      return results.length > 0;
    } catch (error) {
      console.error('查询聊天记录是否存在时出错：', error);
      throw error;
    }
  }

  async deleteSavedChatIndex() {
    await this.db.dropTable("chat_vectors");
    console.log('已删除chat_vectors表');
  }
}
   
module.exports = new ChatVectorStore();
