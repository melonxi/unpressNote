const { OpenAIEmbeddings } = require("@langchain/openai");
const { OllamaEmbeddings } = require("@langchain/ollama");
const path = require('path');
const { app } = require('electron');
const lancedb = require("@lancedb/lancedb");
const arrow = require("apache-arrow");

class ChatVectorStore {
  constructor() {
    this.vectorStore = null;
    this.embeddings = null;
    this.vectorStoreDirectory = path.join(app.getPath('userData'), 'LanceDB', 'chatVectorStore');
    this.db = null;
    this.table = null;
  }

  async initialize(embeddingConfig) {
    console.log('初始化聊天向量存储，配置：', JSON.stringify(embeddingConfig));
    this.embeddings = this.createEmbeddings(embeddingConfig);

    try {
      console.log("尝试连接LanceDB数据库，路径：", this.vectorStoreDirectory);
      this.db = await lancedb.connect(this.vectorStoreDirectory);
      
      try {
        this.table = await this.db.openTable("chat_vectors");
        console.log('已加载现有聊天向量存储表');
      } catch (error) {
        console.log('创建新的聊天向量存储表');
        
        const embeddingDimension = await this.getEmbeddingDimension();
        
        const schema = new arrow.Schema([
          new arrow.Field("vector", new arrow.Float32()),
          new arrow.Field("content", new arrow.Utf8()),
          new arrow.Field("chatId", new arrow.Utf8())
        ]);
        this.table = await this.db.createEmptyTable("chat_vectors", schema);
      }
      console.log("chat_vectors表初始化完成");
      console.log("chat_vectors表行数：",this.table.countRows());
      console.log("chat_vectors表概略：",this.table.display());
      console.log('LanceDB聊天向量存储初始化完成');
    } catch (error) {
      console.error('初始化LanceDB时出错：', error);
      throw error;
    }
  }

  createEmbeddings(embeddingConfig) {
    if (embeddingConfig.interfaceType === 'openai') {
      return new OpenAIEmbeddings({
        openAIApiKey: embeddingConfig.apiKey,
        modelName: embeddingConfig.model,
      });
    } else if (embeddingConfig.interfaceType === 'ollama') {
      return new OllamaEmbeddings({
        baseUrl: embeddingConfig.baseUrl,
        model: embeddingConfig.model,
      });
    } else {
      throw new Error('不支持的嵌入接口类型');
    }
  }

  async addChat(chatId, summary) {
    const vector = await this.embeddings.embedQuery(summary);
    await this.table.add([{ vector, content: summary, chatId }]);
  }

  async updateChat(chatId, newSummary) {
    await this.removeChat(chatId);
    await this.addChat(chatId, newSummary);
  }

  async removeChat(chatId) {
    await this.table.delete(`metadata.chatId = '${chatId}'`);
  }

  async searchSimilarChats(query, k = 5) {
    const queryVector = await this.embeddings.embedQuery(query);
    return await this.table.search(queryVector).limit(k).execute();
  }

  async save() {
    console.log('LanceDB自动保存数据，无需手动保存');
  }

  // 添加这个新方法来获取嵌入维度
  async getEmbeddingDimension() {
    const testEmbedding = await this.embeddings.embedQuery("测试文本");
    return testEmbedding.length;
  }
}

module.exports = new ChatVectorStore();
