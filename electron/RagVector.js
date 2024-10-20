const { OpenAIEmbeddings } = require("@langchain/openai");
const { OllamaEmbeddings } = require("@langchain/ollama");
const path = require('path');
const { app } = require('electron');
const lancedb = require("@lancedb/lancedb");
const arrow = require("apache-arrow");

class RagVector {
  constructor() {
    this.vectorStore = null;
    this.embeddings = null;
    this.vectorStoreDirectory = path.join(app.getPath('userData'), 'LanceDB','ragVectorStore');
    this.db = null;
    this.table = null;
  }

  async initialize(embeddingConfig) {
    this.embeddings = this.createEmbeddings(embeddingConfig);

    try {
      this.db = await lancedb.connect(this.vectorStoreDirectory);
      
      try {
        this.table = await this.db.openTable("rag_vectors");
      } catch (error) 
        {
        console.log('创建新的RAG向量存储表');
        
        const embeddingDimension = await this.getEmbeddingDimension();
        
        const schema = new arrow.Schema([
            new arrow.Field(
                "vector",
                new arrow.FixedSizeList(
                  2,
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
    if (embeddingConfig.interfaceType === 'openai') {
      return new OpenAIEmbeddings({
        openAIApiKey: embeddingConfig.apiKey,
        modelName: embeddingConfig.model,
      });
    } else if (embeddingConfig.interfaceType === 'ollama') {
      return new OllamaEmbeddings({
        baseUrl: embeddingConfig.baseUrl,
        model: embeddingConfig.model,
        requestOptions: {
          useMmap: embeddingConfig.useMmap,
          numThread: embeddingConfig.numThread,
          numGpu: embeddingConfig.numGpu,
        },
      });
    } else {
      throw new Error('Unsupported embedding interface type');
    }
  }

  async addDocuments(docs) {
    console.log("添加前数据库中RAG向量存储表的行数：", await this.table.countRows());
    console.log(`向向量存储添加 ${docs.length} 个档`);
    const vectors = await this.embeddings.embedDocuments(docs.map(doc => doc.pageContent));
    //console.log("通过嵌入模型得到的向量vectors：",vectors);
    const records = docs.map((doc, index) => ({
      vector: vectors[index],
      text: doc.pageContent,
      noteid: doc.metadata.noteId.toString(), // 确保 noteId 是字符串
      source: doc.metadata.source,
      timestamp: doc.metadata.timestamp,
      chunkindex: doc.metadata.chunkIndex
    }));
    console.log("添加的记录records：",records);
    await this.table.add(records);
    console.log('文档添加成功');
  }

  async performRAG(query, k) {
    console.log(`执行RAG搜索，查询: "${query}", k: ${k}`);
    const queryVector = await this.embeddings.embedQuery(query);
    const results = await this.table.search(queryVector).limit(k).execute();
    console.log(`RAG搜索完成，找到 ${results.length} 个结果`);
    return results.map(item => ({
      pageContent: item.text,
      metadata: {
        noteId: item.noteId,
        source: item.source,
        timestamp: item.timestamp,
        chunkIndex: item.chunkIndex
      },
      score: item.score
    }));
  }

  async save() {
    console.log('LanceDB自动保存数据，无需手动保存');
  }

  async load(embeddingConfig) {
    await this.initialize(embeddingConfig);
  }

  async deleteSavedIndex() {
    await this.db.dropTable("rag_vectors");
    console.log('已删除rag_vectors表');
  }

  async removeDocuments(noteId) {
    console.log(`开始从向量存储中移除noteId为 ${noteId} 的文档`);
    const initialCount = await this.table.countRows();
    console.log("移除前数据库中RAG向量存储表的行数：", initialCount);

    try {
      await this.table.delete(`noteid = "${noteId}"`);
      console.log(`已执行删除操作`);
      const finalCount = await this.table.countRows();
      console.log("移除后数据库中RAG向量存储表的行数：", finalCount);
      console.log(`实际删除的行数：${initialCount - finalCount}`);
    } catch (error) {
      console.error('删除文档时出错：', error);
      throw error;
    }
  }

  // 添加这个新方法来获取嵌入维度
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
}

module.exports = new RagVector();
