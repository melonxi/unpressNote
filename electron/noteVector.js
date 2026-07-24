const { createTransformersEmbeddings } = require('./embedding/transformersEmbeddings');
const { validateVectorTableDimension } = require('./embedding/vectorTableSchema');
const modelManifest = require('./inference/modelManifest');
const { assertSafeNoteId, buildNoteIdEqualsWhere } = require('./rag/noteIdSql');
const { resolveEmbeddingDimension } = require('./embedding/embeddingDimension');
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
      const embeddingDimension = await this.getEmbeddingDimension();
      let openedExistingTable = false;

      try {
        this.table = await this.db.openTable("notes");
        openedExistingTable = true;
      } catch (error) {
        console.log('未找到笔记向量存储表，创建新的笔记向量存储表');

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
      if (openedExistingTable) {
        await validateVectorTableDimension(this.table, "notes", embeddingDimension);
        console.log('已加载现有笔记向量存储表');
      }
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

  async addNote(noteId, summary) {
    assertSafeNoteId(noteId);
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
      assertSafeNoteId(noteId);
      await this.table.delete(buildNoteIdEqualsWhere(noteId));
      console.log('笔记向量删除成功');
    } catch (error) {
      console.error('删除笔记向量时出错：', error);
      throw error;
    }
  }
  
  async updateNote(noteId, newSummary) {
    try {
      assertSafeNoteId(noteId);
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
        where: buildNoteIdEqualsWhere(noteId),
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
      assertSafeNoteId(noteId);
      const results = await this.table.query()
        .where(buildNoteIdEqualsWhere(noteId))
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
