const { createTransformersEmbeddings } = require('./embedding/transformersEmbeddings');
const { normalizeDocumentMetadata, processDocumentsInline } = require('./workers/vectorWorker');
const modelManifest = require('./inference/modelManifest');
const { writeProfile, deleteProfile } = require('./embedding/indexProfile');
const {
  RAG_TABLE_NAME,
  createRagIndexProfile,
  ensureRagIndexProfile,
} = require('./embedding/ragVectorIndex');
const { buildKeywordIndex, retrieveKeywordCandidates } = require('./rag/retrieval/keywordRetriever');
const { retrieveHybridCandidates } = require('./rag/retrieval/hybridRetriever');
const { expandCandidates, normalizeRows } = require('./rag/retrieval/contextExpander');
const { getRagIndexStatus } = require('./rag/indexStatus');
const {
  buildChangedChunkDeleteWhere,
  buildStaleChunkDeleteWhere,
  readRowsForNote,
  readRowsForNoteFiltered,
  splitCachedDocuments,
} = require('./rag/chunkCache');
const path = require('path');
const { app } = require('electron');
const lancedb = require("@lancedb/lancedb");
const arrow = require("apache-arrow");
const EventEmitter = require('events');
const DEFAULT_ADD_DOCUMENTS_BATCH_SIZE = 16;

function getAddDocumentsBatchSize() {
  const configured = Number(process.env.AIDOC_RAG_ADD_BATCH_SIZE);
  if (Number.isInteger(configured) && configured > 0) {
    return configured;
  }
  return DEFAULT_ADD_DOCUMENTS_BATCH_SIZE;
}

function logEvalIndex(message) {
  if (process.env.AIDOC_EVAL_MODE === 'obbase-real') {
    console.log(message);
  }
}

function makeRecordFromCachedVector({ doc, existingRow }) {
  return {
    vector: existingRow.vector,
    text: doc.pageContent,
    ...normalizeDocumentMetadata(doc, 0),
  };
}

function hasReusableVector(row) {
  return Array.isArray(row?.vector) || ArrayBuffer.isView(row?.vector);
}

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
    this.lastRetrievalTrace = null;
    this.keywordIndex = null;
    this.keywordIndexRefresh = Promise.resolve();
  }

  async refreshKeywordIndex() {
    const rebuild = async () => {
      const table = this.table;
      if (!table) {
        this.keywordIndex = null;
        return null;
      }

      try {
        const nextIndex = await buildKeywordIndex({ table });
        if (this.table === table) {
          this.keywordIndex = nextIndex;
        }
        return nextIndex;
      } catch (error) {
        if (this.table === table) {
          this.keywordIndex = null;
        }
        throw error;
      }
    };

    const pending = this.keywordIndexRefresh.then(rebuild, rebuild);
    this.keywordIndexRefresh = pending.catch(() => null);
    return pending;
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
      await this.refreshKeywordIndex();
      console.log(`rag_vectors keyword index built: ${this.keywordIndex.chunkCount} chunks`);
      console.log("rag_vectors表初始化完成");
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

  async addDocuments(docs, { refreshKeywordIndex = true } = {}) {
    if (!docs || !docs.length) throw new Error('No documents provided');
    const noteId = docs[0].metadata.noteId;
    try {
      const batchSize = getAddDocumentsBatchSize();
      logEvalIndex(`rag_vectors addDocuments start: noteId=${noteId}, docs=${docs.length}, batchSize=${batchSize}`);
      let added = 0;
      for (let i = 0; i < docs.length; i += batchSize) {
        const batch = docs.slice(i, i + batchSize);
        const result = await processDocumentsInline({
          docs: batch,
          embeddingConfig: this.embeddings.config,
          table: this.table,
          embeddings: this.embeddings,
          onProgress: (p) => this.emit('vectorStatus', {
            type: 'progress',
            noteId,
            batchStart: i,
            batchSize: batch.length,
            ...p,
          }),
        });
        added += result.added;
        logEvalIndex(`rag_vectors addDocuments wrote batch: noteId=${noteId}, added=${added}/${docs.length}`);
      }
      this.table = await this.db.openTable(RAG_TABLE_NAME);
      if (refreshKeywordIndex) {
        await this.refreshKeywordIndex();
      }
      logEvalIndex(`rag_vectors addDocuments reopened table: noteId=${noteId}`);
      this.emit('vectorStatus', { type: 'success', noteId, message: 'Documents added successfully' });
      return { type: 'success', noteId, added };
    } catch (error) {
      this.emit('vectorStatus', { type: 'error', noteId, error: error.message });
      throw error;
    }
  }

  async addDocumentsCached(docs) {
    if (!docs || !docs.length) {
      throw new Error('No documents provided');
    }

    const noteId = docs[0].metadata.noteId;
    const existingRows = await readRowsForNote(this.table, noteId);
    const { cachedDocs, metadataChangedDocs, changedDocs } = splitCachedDocuments(docs, existingRows);
    const incomingHashes = new Set(docs.map((doc) => doc.metadata.contentHash));
    const staleRows = existingRows.filter((row) => !incomingHashes.has(row.contenthash));

    if (staleRows.length > 0) {
      await this.table.delete(buildStaleChunkDeleteWhere(noteId, incomingHashes));
    }

    const metadataWithReusableVectors = metadataChangedDocs.filter((entry) => hasReusableVector(entry.existingRow));
    const metadataNeedingEmbedding = metadataChangedDocs
      .filter((entry) => !hasReusableVector(entry.existingRow))
      .map((entry) => entry.doc);
    const docsNeedingEmbedding = [...changedDocs, ...metadataNeedingEmbedding];

    const changedHashes = new Set([
      ...docsNeedingEmbedding.map((doc) => doc.metadata.contentHash),
      ...metadataWithReusableVectors.map((entry) => entry.doc.metadata.contentHash),
    ]);
    if (changedHashes.size > 0) {
      await this.table.delete(buildChangedChunkDeleteWhere(noteId, changedHashes));
    }

    if (metadataWithReusableVectors.length > 0) {
      await this.table.add(metadataWithReusableVectors.map(makeRecordFromCachedVector));
      this.table = await this.db.openTable(RAG_TABLE_NAME);
    }

    if (docsNeedingEmbedding.length === 0) {
      if (staleRows.length > 0 || metadataWithReusableVectors.length > 0 || !this.keywordIndex) {
        await this.refreshKeywordIndex();
      }
      return {
        type: 'success',
        noteId,
        totalChunks: docs.length,
        cachedChunks: cachedDocs.length,
        indexedChunks: metadataWithReusableVectors.length,
        embeddedChunks: 0,
        metadataUpdatedChunks: metadataWithReusableVectors.length,
        deletedStaleChunks: staleRows.length,
        message: metadataWithReusableVectors.length > 0
          ? 'Chunk metadata updated without re-embedding'
          : 'All chunks already indexed',
      };
    }

    const result = await this.addDocuments(docsNeedingEmbedding, { refreshKeywordIndex: false });
    await this.refreshKeywordIndex();
    return {
      ...result,
      totalChunks: docs.length,
      cachedChunks: cachedDocs.length,
      indexedChunks: docsNeedingEmbedding.length + metadataWithReusableVectors.length,
      embeddedChunks: docsNeedingEmbedding.length,
      metadataUpdatedChunks: metadataWithReusableVectors.length,
      deletedStaleChunks: staleRows.length,
    };
  }

  // 清理资源（保留接口，但 inferenceClient 由主进程统一管理）
  async cleanup() {
    // no-op: worker_threads 已取消，inferenceClient 由 main.js 在 will-quit 阶段 shutdown
  }

  async performRAG(queryOrQueries, k, noteId = null, options = {}) {
    const queries = Array.isArray(queryOrQueries) ? queryOrQueries : [queryOrQueries]
    const strategyName = options.rerankStrategyName || 'heuristic'
    console.log(
      `执行RAG搜索，queries=${queries.length}, k=${k}${noteId ? `, noteId: ${noteId}` : ''}, strategy: ${strategyName}`,
    );
    try {
      const rerankStrategy = await this.resolveRerankStrategy(strategyName)

      let candidates, trace, stages
      if (queries.length <= 1) {
        ({ candidates, trace, stages } = await retrieveHybridCandidates({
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
        ;({ candidates, trace, stages } = await retrieveMultiQuery({
          queries,
          k,
          noteId,
          table: this.table,
          embeddings: this.embeddings,
          keywordIndex: this.keywordIndex,
          rerankStrategy,
        }))
      }

      if (
        options.expandContext !== false
        && process.env.RAG_CONTEXT_EXPANSION_DISABLE !== '1'
      ) {
        const expansionStart = Date.now()
        const expanded = await expandCandidates({
          candidates,
          loadNoteChunks: async (candidateNoteId) => normalizeRows(
            await readRowsForNoteFiltered(this.table, candidateNoteId),
          ),
          options: { ...options, query: queries.join(' ') },
        })
        const expansionMs = Date.now() - expansionStart
        candidates = expanded.candidates
        trace = {
          ...trace,
          expansion: expanded.expansionTrace,
          timings: {
            ...trace.timings,
            expansionMs,
            totalMs: (trace.timings?.totalMs ?? 0) + expansionMs,
          },
        }
      }

      this.lastRetrievalTrace = trace;

      console.log(`RAG搜索完成（${trace.retriever}，${candidates.length} 个结果）`);

      const results = candidates.map((candidate) => [
        {
          pageContent: candidate.pageContent,
          metadata: candidate.metadata,
        },
        candidate.distance,
      ]);
      if (options.returnTrace) {
        return {
          results,
          trace,
          stages: {
            ...(stages || {}),
            final: candidates,
          },
        };
      }
      return results;
    } catch (error) {
      console.error('执行RAG搜索时出错：', error);
      throw error;
    }
  }

  async readNoteRows(noteId) {
    if (!this.table) throw new Error('RAG vector store is not initialized')
    return readRowsForNoteFiltered(this.table, noteId)
  }

  async performKeywordRAG(query, k = 8, noteId = null, options = {}) {
    if (!this.table || !this.keywordIndex) throw new Error('RAG keyword index is not initialized')
    const { candidates, trace } = await retrieveKeywordCandidates({
      query,
      k,
      noteId,
      pathPrefix: options.pathPrefix ?? null,
      maxPerNote: options.maxPerNote ?? null,
      keywordIndex: this.keywordIndex,
    })
    this.lastRetrievalTrace = trace
    return candidates.map((candidate) => [
      { pageContent: candidate.pageContent, metadata: candidate.metadata },
      candidate.keywordScore,
    ])
  }

  async resolveRerankStrategy(name) {
    if (name === 'cross-encoder') {
      if (!this._crossEncoderStrategy) {
        const { createCrossEncoderStrategy } = require('./rag/retrieval/crossEncoderReranker')
        const { createCrossEncoderScoreFn } = require('./rag/retrieval/crossEncoderModel')
        const scoreFn = createCrossEncoderScoreFn()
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

      await this.refreshKeywordIndex();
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
    await this.refreshKeywordIndex();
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
