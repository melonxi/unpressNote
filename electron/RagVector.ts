const { createTransformersEmbeddings } = require('./embedding/transformersEmbeddings');
const { createRemoteEmbeddings } = require('./embedding/remoteEmbeddings');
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
const { applyRelevanceGate } = require('./rag/retrieval/relevanceGate');
const { getRagIndexStatus } = require('./rag/indexStatus');
const {
  hasReusableVector,
  readRowsForNote,
  readRowsForNoteFiltered,
  splitCachedDocuments,
} = require('./rag/chunkCache');
const {
  assertSafeNoteId,
  buildNoteIdEqualsWhere,
} = require('./rag/noteIdSql');
const { resolveEmbeddingDimension } = require('./embedding/embeddingDimension');
const { encodeHeadingPathForStorage, decodeHeadingPathFromStorage } = require('./rag/headingPathStorage');
const path = require('path');
const { app } = require('electron');
const { resolveLanceDbLibraryPath } = require('./runtimePaths');
const lancedb = require("@lancedb/lancedb");
const arrow = require("apache-arrow");
const EventEmitter = require('events');
const DEFAULT_ADD_DOCUMENTS_BATCH_SIZE = 16;

export {}

interface EmbeddingConfig {
  interfaceType?: string
  model?: string
  dtype?: string
  revision?: string
  [field: string]: unknown
}

interface EmbeddingClient {
  config: EmbeddingConfig
  embedQuery(query: string): Promise<number[]>
  embedDocuments(documents: string[]): Promise<number[][]>
}

interface RagDocumentMetadata {
  noteId: string
  chunkId: string
  [field: string]: unknown
}

interface RagDocument {
  pageContent: string
  metadata: RagDocumentMetadata
}

interface RagRow extends Record<string, unknown> {
  vector?: unknown
  text?: unknown
  noteid?: unknown
  source?: unknown
  timestamp?: unknown
  chunkindex?: unknown
  chunkid?: unknown
  headingpath?: unknown
  blocktype?: unknown
  tokenestimate?: unknown
  contenthash?: unknown
}

interface RagRecord extends RagRow {
  vector: unknown
  text: unknown
  noteid: unknown
  chunkid: unknown
}

interface RagQueryChain {
  where(filter: string): RagQueryChain
  limit(limit: number): RagQueryChain
  toArray(): Promise<RagRow[]>
}

interface RagSearchChain extends RagQueryChain {
  distanceType(name: string): RagSearchChain
}

interface RagMergeBuilder {
  whenMatchedUpdateAll(): RagMergeBuilder
  whenNotMatchedInsertAll(): RagMergeBuilder
  whenNotMatchedBySourceDelete(options: { where: string }): RagMergeBuilder
  execute(records: unknown): Promise<void>
}

interface RagTable {
  schema?(): Promise<unknown>
  add(records: RagRecord[]): Promise<void>
  query(): RagQueryChain
  search(vector: number[]): RagSearchChain
  countRows(): Promise<number>
  delete(predicate: string): Promise<void>
  mergeInsert(keys: string[]): RagMergeBuilder
}

interface RagDatabase {
  tableNames(): Promise<string[]>
  openTable(name: string): Promise<RagTable>
  createEmptyTable(name: string, schema: unknown): Promise<RagTable>
  dropTable(name: string): Promise<void>
}

interface KeywordRebuildState {
  consecutiveFailures: number
  nextAllowedAtMs: number
  lastError: string | null
  stale: boolean
}

interface KeywordIndex {
  chunkCount: number
  bm25?: unknown
  [field: string]: unknown
}

interface RerankStrategy {
  name: string
  [field: string]: unknown
}

interface RagCandidate {
  pageContent: string
  distance: number
  keywordScore?: number
  metadata: Record<string, unknown>
  [field: string]: unknown
}

interface RetrievalTrace {
  retriever?: string
  timings?: { totalMs?: number; [field: string]: unknown }
  [field: string]: unknown
}

interface RetrievalOutcome {
  candidates: RagCandidate[]
  trace: RetrievalTrace
  stages?: Record<string, RagCandidate[]>
}

interface ContextExpansionOutcome {
  candidates: RagCandidate[]
  expansionTrace: unknown
}

interface RagAbortSignal {
  throwIfAborted?(): void
}

interface PerformRagOptions extends Record<string, unknown> {
  signal?: RagAbortSignal
  rerankStrategyName?: string
  relevanceGate?: boolean
  relevanceMinScore?: number
  expandContext?: boolean
  returnTrace?: boolean
  pathPrefix?: string | null
  maxPerNote?: number | null
}

type RagSearchResult = [{ pageContent: string; metadata: Record<string, unknown> }, number]
type PerformRagResult = RagSearchResult[] | { results: RagSearchResult[]; trace: RetrievalTrace; stages: Record<string, RagCandidate[]> }

interface CachedSplit {
  cachedDocs: RagDocument[]
  metadataChangedDocs: Array<{ doc: RagDocument; existingRow: RagRow }>
  changedDocs: RagDocument[]
  staleChunkIds: string[]
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function getAddDocumentsBatchSize(): number {
  const configured = Number(process.env.AIDOC_RAG_ADD_BATCH_SIZE);
  if (Number.isInteger(configured) && configured > 0) {
    return configured;
  }
  return DEFAULT_ADD_DOCUMENTS_BATCH_SIZE;
}

function logEvalIndex(message: string): void {
  if (process.env.AIDOC_EVAL_MODE === 'obbase-real') {
    console.log(message);
  }
}

function makeRecordFromCachedVector({ doc, existingRow }: { doc: RagDocument; existingRow: RagRow }): RagRecord {
  return {
    vector: existingRow.vector,
    text: doc.pageContent,
    ...normalizeDocumentMetadata(doc, 0),
  };
}

function normalizeIterable(value: unknown): unknown[] {
  if (Array.isArray(value)) return decodeHeadingPathFromStorage(value)
  if (value && typeof value === 'object' && Symbol.iterator in value) {
    return decodeHeadingPathFromStorage(Array.from(value as Iterable<unknown>))
  }
  return []
}

function normalizeRecordForStorage(record: RagRecord): RagRecord {
  return { ...record, headingpath: encodeHeadingPathForStorage(record.headingpath) }
}

async function toTypedLanceRecords(table: RagTable, records: RagRecord[]): Promise<unknown> {
  if (typeof table.schema !== 'function' || typeof lancedb.makeArrowTable !== 'function') return records
  const schema = await table.schema()
  return schema ? lancedb.makeArrowTable(records, { schema }) : records
}

function recordFromExistingRow(row: RagRow): RagRecord {
  const headingPath = normalizeIterable(row.headingpath)
  return {
    vector: row.vector,
    text: row.text,
    noteid: row.noteid,
    source: row.source,
    timestamp: row.timestamp,
    chunkindex: row.chunkindex,
    chunkid: row.chunkid,
    headingpath: headingPath,
    blocktype: row.blocktype,
    tokenestimate: row.tokenestimate,
    contenthash: row.contenthash,
  }
}

async function embedDocsToRecords(docs: RagDocument[], embeddings: EmbeddingClient): Promise<RagRecord[]> {
  if (!docs.length) return []
  const batchSize = 32
  const vectors: number[][] = []
  for (let i = 0; i < docs.length; i += batchSize) {
    const batch = docs.slice(i, i + batchSize)
    const batchVectors = await embeddings.embedDocuments(batch.map((doc) => doc.pageContent))
    vectors.push(...batchVectors)
  }
  return docs.map((doc, index) => ({
    vector: vectors[index],
    text: doc.pageContent,
    ...normalizeDocumentMetadata(doc, index),
  }))
}

// 设置 LanceDB 的路径
process.env.LANCEDB_LIBRARY_PATH = resolveLanceDbLibraryPath(app, __dirname);

function createRagVectorSchema(embeddingDimension: number): unknown {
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
  vectorStore: null
  embeddings: EmbeddingClient | null
  vectorStoreDirectory: string
  db: RagDatabase | null
  table: RagTable | null
  lastRetrievalTrace: RetrievalTrace | null
  keywordIndex: KeywordIndex | null
  keywordIndexRefresh: Promise<KeywordIndex | null>
  _keywordRebuildTimer: NodeJS.Timeout | null
  _keywordRebuildState: KeywordRebuildState
  _crossEncoderStrategy: RerankStrategy | null

  constructor() {
    super();
    this.vectorStore = null;
    this.embeddings = null;
    this.vectorStoreDirectory = path.join(app.getPath('userData'), 'LanceDB', 'ragVectorStore');
    this.db = null;
    this.table = null;
    this.lastRetrievalTrace = null;
    this.keywordIndex = null;
    this.keywordIndexRefresh = Promise.resolve<KeywordIndex | null>(null);
    this._keywordRebuildTimer = null;
    // Rebuild health: last-known-good may be kept in memory but marked stale for search.
    this._keywordRebuildState = {
      consecutiveFailures: 0,
      nextAllowedAtMs: 0,
      lastError: null,
      stale: false,
    };
    this._crossEncoderStrategy = null;
  }

  _clearKeywordRebuildTimer(): void {
    if (this._keywordRebuildTimer) {
      clearTimeout(this._keywordRebuildTimer);
      this._keywordRebuildTimer = null;
    }
  }

  /**
   * Index used for retrieval. Stale last-known-good is NOT served (vector-only
   * until a successful rebuild), avoiding deleted/outdated keyword hits.
   */
  getKeywordIndexForSearch(): KeywordIndex | null {
    if (!this.keywordIndex) return null
    if (this._keywordRebuildState?.stale) return null
    return this.keywordIndex
  }

  _scheduleKeywordIndexRebuild(reason: string | null | undefined): void {
    if (this._keywordRebuildTimer) return;
    const now = Date.now();
    const delayMs = Math.max(0, this._keywordRebuildState.nextAllowedAtMs - now);
    this._keywordRebuildTimer = setTimeout(async () => {
      this._keywordRebuildTimer = null;
      try {
        await this.refreshKeywordIndex({ reason, force: false });
      } catch (error) {
        console.warn(
          '[rag] background keyword index rebuild failed:',
          errorMessage(error),
          reason ? `(${reason})` : '',
        );
      }
      if (this.table && (this._keywordRebuildState.stale || !this.keywordIndex)) {
        this._scheduleKeywordIndexRebuild(reason || 'keyword-retry');
      }
    }, delayMs);
    this._keywordRebuildTimer.unref?.();
  }

  async refreshKeywordIndex({ force = false, reason = null }: { force?: boolean; reason?: string | null } = {}): Promise<KeywordIndex | null> {
    const rebuild = async (): Promise<KeywordIndex | null> => {
      const table = this.table;
      if (!table) {
        this._clearKeywordRebuildTimer();
        this.keywordIndex = null;
        this._keywordRebuildState.stale = false;
        return null;
      }

      const now = Date.now();
      if (!force && this._keywordRebuildState.nextAllowedAtMs > now) {
        return this.keywordIndex;
      }

      try {
        const nextIndex = await buildKeywordIndex({ table }) as KeywordIndex;
        // Atomic replace only after a full successful rebuild.
        if (this.table === table) {
          this.keywordIndex = nextIndex;
          this._keywordRebuildState.consecutiveFailures = 0;
          this._keywordRebuildState.nextAllowedAtMs = 0;
          this._keywordRebuildState.lastError = null;
          this._keywordRebuildState.stale = false;
          this._clearKeywordRebuildTimer();
        }
        return nextIndex;
      } catch (error) {
        // Never null out last-known-good, but mark it unusable for search until rebuild.
        this._keywordRebuildState.consecutiveFailures += 1;
        this._keywordRebuildState.lastError = errorMessage(error);
        this._keywordRebuildState.stale = true;
        const exp = Math.min(this._keywordRebuildState.consecutiveFailures - 1, 5);
        const backoffMs = Math.min(60_000, 1000 * (2 ** exp));
        this._keywordRebuildState.nextAllowedAtMs = Date.now() + backoffMs;
        console.error(
          '[rag] keyword index rebuild failed; marking stale (vector-only until rebuild)',
          this._keywordRebuildState.lastError,
          reason ? `reason=${reason}` : '',
          `backoffMs=${backoffMs}`,
        );
        // Do not throw: callers (initialize / writes) can continue without keyword.
        return this.keywordIndex;
      }
    };

    const pending = this.keywordIndexRefresh.then(rebuild, rebuild);
    this.keywordIndexRefresh = pending.catch(() => this.keywordIndex);
    return pending;
  }

  async initialize(embeddingConfig: EmbeddingConfig = {}): Promise<void> {
    this.embeddings = this.createEmbeddings(embeddingConfig);

    try {
      this.db = await lancedb.connect(this.vectorStoreDirectory) as RagDatabase;
      const embeddingDimension = await this.getEmbeddingDimension({
        forceProbe: this.embeddings.config.interfaceType !== 'transformers',
      });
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
      await this.refreshKeywordIndex({ force: true, reason: 'initialize' });
      if (this.getKeywordIndexForSearch()) {
        console.log(`rag_vectors keyword index built: ${this.getKeywordIndexForSearch()!.chunkCount} chunks`);
      } else {
        console.warn(
          'rag_vectors keyword index unavailable after initialize; hybrid will degrade to vector-only',
          this._keywordRebuildState.lastError || '',
        );
        this._scheduleKeywordIndexRebuild('initialize-retry');
      }
      console.log("rag_vectors表初始化完成");
    } catch (error) {
      console.error('初始化LanceDB时出错：', error);
      throw error;
    }
  }

  createEmbeddings(embeddingConfig: EmbeddingConfig = {}): EmbeddingClient {
    // Eval-only escape hatch: diagnostic index rebuilds may need a remote
    // embedding provider instead of the local transformers.js model. Never
    // set outside an explicit eval run.
    if (process.env.AIDOC_EVAL_REMOTE_EMBEDDING === '1') {
      return createRemoteEmbeddings({
        baseURL: process.env.AIDOC_EVAL_REMOTE_EMBEDDING_BASE_URL,
        apiKey: process.env.AIDOC_EVAL_REMOTE_EMBEDDING_API_KEY,
        model: process.env.AIDOC_EVAL_REMOTE_EMBEDDING_MODEL,
      });
    }
    return createTransformersEmbeddings({
      ...embeddingConfig,
      revision: modelManifest.embed.revision,
      dtype: modelManifest.embed.dtype,
    });
  }

  async addDocuments(docs: RagDocument[], { refreshKeywordIndex = true }: { refreshKeywordIndex?: boolean } = {}): Promise<{ type: 'success'; noteId: string; added: number }> {
    if (!docs || !docs.length) throw new Error('No documents provided');
    const noteId = docs[0].metadata.noteId;
    assertSafeNoteId(noteId);
    try {
      const batchSize = getAddDocumentsBatchSize();
      logEvalIndex(`rag_vectors addDocuments start: noteId=${noteId}, docs=${docs.length}, batchSize=${batchSize}`);
      let added = 0;
      for (let i = 0; i < docs.length; i += batchSize) {
        const batch = docs.slice(i, i + batchSize);
        const result = await processDocumentsInline({
          docs: batch,
          embeddingConfig: this.requireEmbeddings().config,
          table: this.requireTable(),
          embeddings: this.requireEmbeddings(),
          onProgress: (p: Record<string, unknown>) => this.emit('vectorStatus', {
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
      this.table = await this.requireDatabase().openTable(RAG_TABLE_NAME);
      if (refreshKeywordIndex) {
        await this.refreshKeywordIndex();
      }
      logEvalIndex(`rag_vectors addDocuments reopened table: noteId=${noteId}`);
      this.emit('vectorStatus', { type: 'success', noteId, message: 'Documents added successfully' });
      return { type: 'success', noteId, added };
    } catch (error) {
      this.emit('vectorStatus', { type: 'error', noteId, error: errorMessage(error) });
      throw error;
    }
  }

  async addDocumentsCached(docs: RagDocument[]): Promise<Record<string, unknown>> {
    if (!docs || !docs.length) {
      throw new Error('No documents provided');
    }

    const noteId = docs[0].metadata.noteId;
    assertSafeNoteId(noteId);

    const existingRows = await readRowsForNote(this.requireTable(), noteId) as RagRow[];
    const {
      cachedDocs,
      metadataChangedDocs,
      changedDocs,
      staleChunkIds,
    } = splitCachedDocuments(docs, existingRows) as CachedSplit;

    const metadataWithReusableVectors = metadataChangedDocs.filter((entry) => (
      hasReusableVector(entry.existingRow)
    ));
    const metadataNeedingEmbedding = metadataChangedDocs
      .filter((entry) => !hasReusableVector(entry.existingRow))
      .map((entry: { doc: RagDocument }) => entry.doc);
    const docsNeedingEmbedding = [...changedDocs, ...metadataNeedingEmbedding];

    // Embed before any destructive deletes so a failed embedding never drops old rows.
    const embeddedRecords = await embedDocsToRecords(docsNeedingEmbedding, this.requireEmbeddings());
    const reuseRecords = metadataWithReusableVectors.map((entry: { doc: RagDocument; existingRow: RagRow }) => makeRecordFromCachedVector(entry));
    const writeRecords = [...reuseRecords, ...embeddedRecords];

    const existingByChunkId = new Map(
      existingRows
        .filter((row: RagRow) => typeof row.chunkid === 'string' && row.chunkid)
        .map((row: RagRow) => [row.chunkid as string, row]),
    );
    const writeByChunkId = new Map(writeRecords.map((record: RagRecord) => [record.chunkid, record]));
    const desiredRecords = docs.map((doc: RagDocument) => {
      const chunkId = doc.metadata.chunkId;
      const next = writeByChunkId.get(chunkId);
      if (next) return next;
      const existing = existingByChunkId.get(chunkId);
      if (existing) return recordFromExistingRow(existing);
      throw new Error(`Missing target record for chunkId ${String(chunkId)}`);
    });

    const didMutate = writeRecords.length > 0 || staleChunkIds.length > 0;
    if (didMutate) {
      if (!this.table || typeof this.table.mergeInsert !== 'function') {
        throw new Error('RAG table does not support atomic mergeInsert');
      }
      const table = this.requireTable()
      const records = desiredRecords.map(normalizeRecordForStorage)
      await table
        .mergeInsert(['noteid', 'chunkid'])
        .whenMatchedUpdateAll()
        .whenNotMatchedInsertAll()
        .whenNotMatchedBySourceDelete({ where: buildNoteIdEqualsWhere(noteId) })
        .execute(await toTypedLanceRecords(table, records));
      this.table = await this.requireDatabase().openTable(RAG_TABLE_NAME);
    }

    const deletedStaleChunks = staleChunkIds.length;
    if (didMutate || !this.keywordIndex || this._keywordRebuildState.stale) {
      await this.refreshKeywordIndex({ force: true, reason: 'addDocumentsCached' });
      if (this._keywordRebuildState.stale) {
        this._scheduleKeywordIndexRebuild('post-write-stale');
      }
    }

    return {
      type: 'success',
      noteId,
      totalChunks: docs.length,
      cachedChunks: cachedDocs.length,
      indexedChunks: writeRecords.length,
      embeddedChunks: docsNeedingEmbedding.length,
      metadataUpdatedChunks: metadataWithReusableVectors.length,
      deletedStaleChunks,
      keywordIndexStale: Boolean(this._keywordRebuildState.stale),
      message: docsNeedingEmbedding.length === 0 && metadataWithReusableVectors.length > 0
        ? 'Chunk metadata updated without re-embedding'
        : docsNeedingEmbedding.length === 0
          ? 'All chunks already indexed'
          : 'Documents added successfully',
    };
  }

  // 清理资源（保留接口，但 inferenceClient 由主进程统一管理）
  async cleanup(): Promise<void> {
    this._clearKeywordRebuildTimer();
  }

  async performRAG(
    queryOrQueries: string | string[],
    k: number,
    noteId: string | null = null,
    options: PerformRagOptions = {},
  ): Promise<PerformRagResult> {
    options.signal?.throwIfAborted?.()
    const queries = Array.isArray(queryOrQueries) ? queryOrQueries : [queryOrQueries]
    const strategyName = options.rerankStrategyName || 'cross-encoder'
    console.log(
      `执行RAG搜索，queries=${queries.length}, k=${k}${noteId ? `, noteId: ${noteId}` : ''}, strategy: ${strategyName}`,
    );
    try {
      const rerankStrategy = await this.resolveRerankStrategy(strategyName)
      const activeRerankStrategyName = rerankStrategy?.name || 'heuristic'

      const onKeywordUnavailable = (error: unknown): void => {
        this._scheduleKeywordIndexRebuild(errorMessage(error) || 'keyword-unavailable')
      }

      // Stale last-known-good is not served: hybrid degrades to vector-only.
      if (this._keywordRebuildState.stale) {
        this._scheduleKeywordIndexRebuild('search-while-stale')
      }
      const keywordIndexForSearch = this.getKeywordIndexForSearch()

      let candidates: RagCandidate[]
      let trace: RetrievalTrace
      let stages: Record<string, RagCandidate[]> | undefined
      if (queries.length <= 1) {
        ({ candidates, trace, stages } = await retrieveHybridCandidates({
          query: queries[0],
          k,
          noteId,
          table: this.table,
          embeddings: this.embeddings,
          keywordIndex: keywordIndexForSearch,
          rerank: true,
          rerankStrategy,
          onKeywordUnavailable,
        }) as RetrievalOutcome);
      } else {
        const { retrieveMultiQuery } = require('./rag/retrieval/multiQueryRetriever')
        ;({ candidates, trace, stages } = await retrieveMultiQuery({
          queries,
          k,
          noteId,
          table: this.table,
          embeddings: this.embeddings,
          keywordIndex: keywordIndexForSearch,
          rerankStrategy,
          onKeywordUnavailable,
        }) as RetrievalOutcome)
      }

      if (options.relevanceGate === true) {
        const gateStart = Date.now()
        const gated = applyRelevanceGate({
          candidates,
          strategyName: activeRerankStrategyName,
          ...(Number.isFinite(options.relevanceMinScore)
            ? { minScore: Number(options.relevanceMinScore) }
            : {}),
        })
        const gateMs = Date.now() - gateStart
        candidates = gated.accepted
        stages = {
          ...(stages || {}),
          relevanceAccepted: gated.accepted,
          relevanceRejected: gated.rejected.map((item: { candidate: RagCandidate; reason: string }) => ({
            ...item.candidate,
            relevance: { accepted: false, reason: item.reason },
          })),
        }
        trace = {
          ...trace,
          relevanceGate: gated.trace,
          timings: {
            ...trace.timings,
            relevanceGateMs: gateMs,
            totalMs: (trace.timings?.totalMs ?? 0) + gateMs,
          },
        }
      }

      if (
        options.expandContext !== false
        && process.env.RAG_CONTEXT_EXPANSION_DISABLE !== '1'
      ) {
        const expansionStart = Date.now()
        const expanded = await expandCandidates({
          candidates,
          loadNoteChunks: async (candidateNoteId: string) => normalizeRows(
            await readRowsForNoteFiltered(this.requireTable(), candidateNoteId),
          ),
          options: { ...options, query: queries.join(' ') },
        }) as ContextExpansionOutcome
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

      options.signal?.throwIfAborted?.()

      this.lastRetrievalTrace = trace;

      console.log(`RAG搜索完成（${trace.retriever}，${candidates.length} 个结果）`);

      const results: RagSearchResult[] = candidates.map((candidate): RagSearchResult => [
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

  async readIndexedNoteRows(noteId: string): Promise<RagRow[]> {
    return readRowsForNoteFiltered(this.requireTable(), noteId) as Promise<RagRow[]>
  }

  async performKeywordRAG(
    query: string,
    k = 8,
    noteId: string | null = null,
    options: Pick<PerformRagOptions, 'pathPrefix' | 'maxPerNote'> = {},
  ): Promise<RagSearchResult[]> {
    const keywordIndex = this.getKeywordIndexForSearch()
    if (!this.table || !keywordIndex) {
      if (this._keywordRebuildState.stale) this._scheduleKeywordIndexRebuild('keyword-rag-stale')
      throw new Error('RAG keyword index is not initialized')
    }
    const { candidates, trace } = await retrieveKeywordCandidates({
      query,
      k,
      noteId,
      pathPrefix: options.pathPrefix ?? null,
      maxPerNote: options.maxPerNote ?? null,
      keywordIndex,
    }) as RetrievalOutcome
    this.lastRetrievalTrace = trace
    return candidates.map((candidate): RagSearchResult => [
      { pageContent: candidate.pageContent, metadata: candidate.metadata },
      candidate.keywordScore as number,
    ])
  }

  async resolveRerankStrategy(name: string): Promise<RerankStrategy | null> {
    if (name === 'cross-encoder') {
      if (!this._crossEncoderStrategy) {
        const { createCrossEncoderStrategy } = require('./rag/retrieval/crossEncoderReranker')
        const { createCrossEncoderScoreFn } = require('./rag/retrieval/crossEncoderModel')
        const scoreFn = createCrossEncoderScoreFn()
        this._crossEncoderStrategy = createCrossEncoderStrategy({ scoreFn }) as RerankStrategy
      }
      return this._crossEncoderStrategy
    }
    return null
  }

  async deleteSavedRagIndex(): Promise<void> {
    this._clearKeywordRebuildTimer();
    if (!this.db) {
      this.db = await lancedb.connect(this.vectorStoreDirectory) as RagDatabase;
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

  async getIndexStatus(): Promise<unknown> {
    const db = this.db || await lancedb.connect(this.vectorStoreDirectory) as RagDatabase;
    return getRagIndexStatus({ db, vectorStoreDirectory: this.vectorStoreDirectory });
  }

  async removeDocuments(noteId: string): Promise<void> {
    assertSafeNoteId(noteId);
    console.log(`开始从向量存储中移除noteId为 ${noteId} 的文档`);
    const initialCount = await this.requireTable().countRows();

    try {
      await this.requireTable().delete(buildNoteIdEqualsWhere(noteId));
      const finalCount = await this.requireTable().countRows();
      console.log(`删除完成，实际删除的行数：${initialCount - finalCount}`);

      await this.refreshKeywordIndex();
    } catch (error) {
      console.error('删除文档时出错：', error);
      throw error;
    }
  }

  /**
   * Prefer modelManifest.dims / index profile; probe embed only as last resort.
   */
  async getEmbeddingDimension({ forceProbe = false }: { forceProbe?: boolean } = {}): Promise<number> {
    return resolveEmbeddingDimension({
      embeddings: this.embeddings,
      vectorStoreDirectory: this.vectorStoreDirectory,
      forceProbe,
    })
  }

  private requireEmbeddings(): EmbeddingClient {
    if (!this.embeddings) throw new Error('RAG vector store is not initialized')
    return this.embeddings
  }

  private requireDatabase(): RagDatabase {
    if (!this.db) throw new Error('RAG vector store database is not initialized')
    return this.db
  }

  private requireTable(): RagTable {
    if (!this.table) throw new Error('RAG vector store is not initialized')
    return this.table
  }
}

module.exports = new RagVector();
