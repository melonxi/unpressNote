const { createTransformersEmbeddings } = require('./embedding/transformersEmbeddings');
const { validateVectorTableDimension } = require('./embedding/vectorTableSchema');
const modelManifest = require('./inference/modelManifest');
const { assertSafeChatId, buildChatIdEqualsWhere } = require('./rag/noteIdSql');
const { resolveEmbeddingDimension } = require('./embedding/embeddingDimension');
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
    console.log("embeddings",this.embeddings)
    try {
      console.log("尝试连接LanceDB数据库，路径：", this.vectorStoreDirectory);
      this.db = await lancedb.connect(this.vectorStoreDirectory);
      const embeddingDimension = await this.getEmbeddingDimension();
      console.log(`嵌入维度为：${embeddingDimension}`);
      let openedExistingTable = false;

      try {
        this.table = await this.db.openTable("chat_vectors");
        openedExistingTable = true;
      } catch (error) {
        console.log('未找到聊天向量存储表，创建新的聊天向量存储表');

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
      if (openedExistingTable) {
        await validateVectorTableDimension(this.table, "chat_vectors", embeddingDimension);
        console.log('已加载现有聊天向量存储表');
      }
      console.log("chat_vectors表初始化完成");
    } catch (error) {
      console.error('初始化LanceDB时出错：', error);
      throw error;
    }
  }

  createEmbeddings(embeddingConfig) {
    return createTransformersEmbeddings({
      ...embeddingConfig,
      revision: modelManifest.embed.revision,
      dtype: modelManifest.embed.dtype,
    });
  }

  async getEmbeddingDimension({ forceProbe = false } = {}) {
    return resolveEmbeddingDimension({
      embeddings: this.embeddings,
      vectorStoreDirectory: this.vectorStoreDirectory,
      forceProbe,
    })
  }

  async addChat(chatId, summary) {
    assertSafeChatId(chatId);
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
      assertSafeChatId(chatId);
      await this.table.delete(buildChatIdEqualsWhere(chatId));
      console.log(`已执行删除操作`);
    } catch (error) {
      console.error('删除聊天记录时出错：', error);
      throw error;
    }
  }

  async updateChat(chatId, newSummary) {
    try {
      assertSafeChatId(chatId);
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
        where: buildChatIdEqualsWhere(chatId),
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
      assertSafeChatId(chatId);
      const results = await this.table.query()
        .where(buildChatIdEqualsWhere(chatId))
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
