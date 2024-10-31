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

class NoteVectorStore {
  constructor() {
    this.vectorStore = null;
    this.embeddings = null;
    this.vectorStoreDirectory = path.join(app.getPath('userData'), 'LanceDB', 'noteVectorStore');
    this.db = null;
    this.table = null;
  }

  async initialize(embeddingConfig) {
    this.embeddings = this.createEmbeddings(embeddingConfig);

    try {
      console.log("尝试连接LanceDB数据库，路径：", this.vectorStoreDirectory);
      this.db = await lancedb.connect(this.vectorStoreDirectory);
      
      try {
        this.table = await this.db.openTable("notes");
        console.log('已加载现有笔记向量存储表');
      } catch (error) {
        console.log('创建新的笔记向量存储表');
        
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

  async addNote(noteId, summary) {
    console.log(`添加笔记，noteId: ${noteId}`);
    const vector = await this.embeddings.embedQuery(summary);
    const record = {
      vector: vector,
      content: summary,
      noteid: noteId.toString()
    };
    await this.table.add([record]);
    console.log('笔记添加成功');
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
      const newVector = await this.embeddings.embedQuery(newSummary);
      
      // 使用 LanceDB 的原生 update 方法更新记录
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

  async save() {
    console.log('LanceDB自动保存数据无需手动保存');
  }

  // 添加这个新方法来获取嵌入维度
  async getEmbeddingDimension() {
    const testEmbedding = await this.embeddings.embedQuery("测试文本");
    return testEmbedding.length;
  }
}

module.exports = new NoteVectorStore();
