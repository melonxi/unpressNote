const { OpenAIEmbeddings } = require("@langchain/openai");
const { OllamaEmbeddings } = require("@langchain/ollama");
const path = require('path');
const { app } = require('electron');
const lancedb = require("@lancedb/lancedb");
const arrow = require("apache-arrow");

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
    const record = {
      vector: vector,
      content: summary,
      chatid: chatId.toString()
    };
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
      const newVector = await this.embeddings.embedQuery(newSummary);
      
      // Update both the vector and content fields where chatid matches
      await this.table.update({
        where: `chatid = '${chatId}'`,
        values: {
          vector: newVector,
          content: newSummary
        }
      });
      
      console.log(`Successfully updated chat ${chatId} with new summary`);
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
