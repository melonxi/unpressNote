const test = require('node:test')
const assert = require('node:assert/strict')

const {
  HYBRID_RRF_C,
  HYBRID_OVERFETCH,
  rrfFuse,
} = require('./hybridRetriever')

function cand(chunkId, distance = 0.5, extra = {}) {
  return {
    rank: 1,
    distance,
    displaySimilarity: distance == null ? null : 1 - distance,
    pageContent: chunkId,
    metadata: { chunkId, noteId: 'n', headingPath: [], blockType: 'paragraph', contentHash: chunkId },
    ...extra,
  }
}

test('exports HYBRID_RRF_C=60 and HYBRID_OVERFETCH=20', () => {
  assert.equal(HYBRID_RRF_C, 60)
  assert.equal(HYBRID_OVERFETCH, 20)
})

test('non-overlapping lists merge with rrf score = 1/(c+rank)', () => {
  const fused = rrfFuse(
    [[cand('a', 0.1), cand('b', 0.2)], [cand('c', null), cand('d', null)]],
    { c: 60, k: 4 },
  )
  assert.equal(fused.length, 4)
  assert.ok(fused[0].rrfScore > fused[3].rrfScore)
  assert.equal(fused[0].sourceRanks.vector === 1 || fused[0].sourceRanks.keyword === 1, true)
})

test('overlapping ids sum scores so the union candidate ranks first', () => {
  const fused = rrfFuse(
    [
      [cand('a', 0.1), cand('b', 0.2), cand('c', 0.3)],
      [cand('c', null), cand('a', null)],
    ],
    { c: 60, k: 3 },
  )
  // a is rank 1 in vector + rank 2 in keyword: 1/61 + 1/62 ≈ 0.0325
  // c is rank 3 in vector + rank 1 in keyword: 1/63 + 1/61 ≈ 0.0323
  // b is rank 2 in vector only: 1/62 ≈ 0.0161
  assert.equal(fused[0].metadata.chunkId, 'a')
  assert.equal(fused[1].metadata.chunkId, 'c')
  assert.equal(fused[2].metadata.chunkId, 'b')
  assert.equal(fused[0].sourceRanks.vector, 1)
  assert.equal(fused[0].sourceRanks.keyword, 2)
})

test('tie-break uses smaller known distance when scores match', () => {
  // Cross ranks so a is rank1 in vector + rank2 in keyword (1/61+1/62)
  // and b is rank2 in vector + rank1 in keyword (1/62+1/61) → equal scores
  const fused = rrfFuse(
    [[cand('a', 0.5), cand('b', 0.1)], [cand('b', null), cand('a', null)]],
    { c: 60, k: 2 },
  )
  // Tie-break: smaller distance wins → b(0.1) before a(0.5)
  assert.equal(fused[0].metadata.chunkId, 'b')
  assert.equal(fused[1].metadata.chunkId, 'a')
})

test('tie-break preserves insertion order when both candidates lack distance', () => {
  const fused = rrfFuse(
    [[], [cand('x', null), cand('y', null)]],
    { c: 60, k: 2 },
  )
  assert.equal(fused[0].metadata.chunkId, 'x')
  assert.equal(fused[1].metadata.chunkId, 'y')
})

test('slices to k', () => {
  const list = []
  for (let i = 0; i < 25; i++) list.push(cand(`x${i}`, i / 100))
  const fused = rrfFuse([list, []], { c: 60, k: 5 })
  assert.equal(fused.length, 5)
})

test('fused candidates carry rrfScore and sourceRanks', () => {
  const fused = rrfFuse([[cand('a', 0.1)], [cand('a', null)]], { c: 60, k: 1 })
  assert.equal(typeof fused[0].rrfScore, 'number')
  assert.deepEqual(fused[0].sourceRanks, { vector: 1, keyword: 1 })
  assert.equal(fused[0].rank, 1)
})

test('rrfFuse uses provided names array for sourceRanks labels', () => {
  const fused = rrfFuse(
    [
      [cand('a', 0.1), cand('b', 0.2)],
      [cand('a', null), cand('c', null)],
      [cand('d', null)],
    ],
    { c: 60, k: 4, names: ['q0', 'q1', 'q2'] },
  )
  const a = fused.find((c) => c.metadata.chunkId === 'a')
  assert.equal(a.sourceRanks.q0, 1)
  assert.equal(a.sourceRanks.q1, 1)
  assert.equal(a.sourceRanks.q2 ?? null, null)
  const d = fused.find((c) => c.metadata.chunkId === 'd')
  assert.equal(d.sourceRanks.q0 ?? null, null)
  assert.equal(d.sourceRanks.q2, 1)
})

test('rrfFuse falls back to default vector/keyword names when names is omitted', () => {
  const fused = rrfFuse(
    [[cand('a', 0.1)], [cand('a', null)]],
    { c: 60, k: 1 },
  )
  assert.deepEqual(fused[0].sourceRanks, { vector: 1, keyword: 1 })
})

const { composeHybridTrace, retrieveHybridCandidates } = require('./hybridRetriever')

function makeNow(start = 1000) {
  let t = start
  return () => { const v = t; t += 1; return v }
}

function makeVectorTrace(overrides = {}) {
  return {
    traceId: 'rt-20260507-vec',
    retriever: 'vector',
    query: 'q', k: 20, noteId: null,
    embedding: { provider: 'ollama', model: 'bge-m3', dim: 1024 },
    timings: { embedMs: 42, searchMs: 18, totalMs: 60 },
    candidates: [],
    ...overrides,
  }
}

function makeKeywordTrace(overrides = {}) {
  return {
    traceId: 'rt-20260507-kw',
    retriever: 'keyword',
    query: 'q', k: 20, noteId: null,
    tokenCount: 4, staleIds: [],
    timings: { tokenizeMs: 1, searchMs: 5, totalMs: 6 },
    candidates: [],
    ...overrides,
  }
}

test('composeHybridTrace assembles the hybrid trace shape', () => {
  const fused = [
    { rank: 1, rrfScore: 0.033, sourceRanks: { vector: 2, keyword: 1 },
      metadata: { chunkId: 'a', noteId: 'n', headingPath: [], blockType: 'paragraph', contentHash: 'a' },
      pageContent: 'preview', distance: 0.1, displaySimilarity: 0.9 },
  ]
  const trace = composeHybridTrace({
    query: 'q', k: 5, noteId: null, questionId: 'rag-001',
    vectorTrace: makeVectorTrace({ candidates: new Array(15).fill(0).map((_, i) => ({ rank: i + 1 })) }),
    keywordTrace: makeKeywordTrace({ candidates: new Array(8).fill(0).map((_, i) => ({ rank: i + 1 })) }),
    fusedCandidates: fused,
    fuseMs: 1,
    now: () => 1778112000000,
  })
  assert.equal(trace.retriever, 'hybrid')
  assert.equal(trace.traceId, 'rt-20260507-rag-001')
  assert.equal(trace.k, 5)
  assert.equal(trace.embedding.model, 'bge-m3')
  assert.equal(trace.timings.embedMs, 42)
  assert.equal(trace.timings.vectorSearchMs, 18)
  assert.equal(trace.timings.keywordSearchMs, 5)
  assert.equal(trace.timings.fuseMs, 1)
  assert.equal(typeof trace.timings.totalMs, 'number')
  assert.deepEqual(trace.fusion, {
    rrfC: 60, overfetch: 20,
    vectorCount: 15, keywordCount: 8, fusedUniqueCount: 1, finalK: 5,
  })
  assert.equal(trace.candidates.length, 1)
  assert.equal(trace.candidates[0].chunkId, 'a')
  assert.equal(trace.candidates[0].rrfScore, 0.033)
  assert.deepEqual(trace.candidates[0].sourceRanks, { vector: 2, keyword: 1 })
  assert.equal(typeof trace.candidates[0].preview, 'string')
})

function makeStubTable(rows, capture = {}) {
  const chain = {
    distanceType(v) { capture.distanceType = v; return chain },
    limit(v) { capture.limit = v; return chain },
    where(v) { capture.where = v; return chain },
    async toArray() { return rows },
  }
  return { search(v) { capture.searchVector = v; return chain } }
}

function makeStubEmbeddings({ vector = [0.1, 0.2], capture = {} } = {}) {
  return {
    config: { interfaceType: 'ollama', model: 'bge-m3', baseUrl: 'http://localhost:11434' },
    async embedQuery(text) { capture.calls = (capture.calls || 0) + 1; capture.lastQuery = text; return vector },
  }
}

function makeStubKeywordIndex() {
  return {
    index: { search: () => [] },
    idToRow: new Map(),
    chunkCount: 0,
    builtAtMs: 0,
  }
}

test('retrieveHybridCandidates embeds once, runs both retrievers, fuses', async () => {
  const tableCapture = {}
  const embedCapture = {}
  const result = await retrieveHybridCandidates({
    query: 'how to embed',
    k: 5,
    table: makeStubTable([], tableCapture),
    embeddings: makeStubEmbeddings({ capture: embedCapture }),
    keywordIndex: makeStubKeywordIndex(),
    now: makeNow(),
  })
  assert.equal(embedCapture.calls, 1)
  assert.equal(embedCapture.lastQuery, 'how to embed')
  assert.equal(tableCapture.limit, 20)
  assert.equal(result.trace.retriever, 'hybrid')
  assert.equal(result.trace.fusion.overfetch, 20)
  assert.equal(result.trace.fusion.rrfC, 60)
  assert.equal(result.trace.fusion.finalK, 5)
})

test('retrieveHybridCandidates reranks fused candidates when enabled', async () => {
  const result = await retrieveHybridCandidates({
    query: 'citation 幻觉',
    k: 1,
    table: makeStubTable([
      {
        text: 'cache 重建 UI',
        _distance: 0.1,
        noteid: 'note-cache',
        source: 'note',
        timestamp: 1,
        chunkindex: 0,
        chunkid: 'cache',
        headingpath: ['cache'],
        blocktype: 'paragraph',
        tokenestimate: 10,
        contenthash: 'cache-hash',
      },
      {
        text: 'citation 可以减少幻觉，并让用户核验来源',
        _distance: 0.2,
        noteid: 'note-citation',
        source: 'note',
        timestamp: 1,
        chunkindex: 0,
        chunkid: 'citation',
        headingpath: ['citation 方案'],
        blocktype: 'paragraph',
        tokenestimate: 10,
        contenthash: 'citation-hash',
      },
    ]),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    rerank: true,
    now: makeNow(),
  })

  assert.equal(result.candidates[0].metadata.chunkId, 'citation')
  assert.equal(result.trace.retriever, 'hybrid-rerank')
  assert.equal(result.trace.hybrid.retriever, 'hybrid')
  assert.equal(result.trace.rerank.inputCount, 2)
  assert.equal(result.trace.candidates[0].originalRank, 2)
})

test('retrieveHybridCandidates returns stage candidates for diagnostics', async () => {
  const result = await retrieveHybridCandidates({
    query: 'citation 幻觉',
    k: 1,
    table: makeStubTable([
      {
        text: 'cache 重建 UI',
        _distance: 0.1,
        noteid: 'note-cache',
        source: 'note',
        timestamp: 1,
        chunkindex: 0,
        chunkid: 'cache',
        headingpath: ['cache'],
        blocktype: 'paragraph',
        tokenestimate: 10,
        contenthash: 'cache-hash',
      },
      {
        text: 'citation 可以减少幻觉',
        _distance: 0.2,
        noteid: 'note-citation',
        source: 'note',
        timestamp: 1,
        chunkindex: 0,
        chunkid: 'citation',
        headingpath: ['citation'],
        blocktype: 'paragraph',
        tokenestimate: 10,
        contenthash: 'citation-hash',
      },
    ]),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    rerank: true,
    now: makeNow(),
  })

  assert.equal(result.stages.vector.length, 2)
  assert.equal(result.stages.keyword.length, 0)
  assert.equal(result.stages.hybrid.length, 2)
  assert.equal(result.stages.rerank.length, 1)
  assert.equal(result.stages.vector[0].pageContent, 'cache 重建 UI')
  assert.equal(result.stages.rerank[0].metadata.chunkId, 'citation')
})

test('retrieveHybridCandidates accepts a rerankStrategy and uses it instead of the default heuristic', async () => {
  const calls = []
  const strategy = {
    name: 'mock',
    async rerank({ query, candidates, k }) {
      calls.push({ query, count: candidates.length, k })
      return candidates.slice(0, k).map((c, i) => ({
        ...c,
        rank: i + 1,
        rerank: { originalRank: c.rank ?? i + 1, score: 1, signals: { mock: true } },
      }))
    },
  }

  const result = await retrieveHybridCandidates({
    query: 'q', k: 3,
    table: makeStubTable([]),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    rerank: true,
    rerankStrategy: strategy,
    now: makeNow(),
  })

  assert.equal(calls.length, 1)
  assert.equal(calls[0].k, 3)
  assert.equal(result.trace.retriever, 'hybrid-mock')
})

test('retrieveHybridCandidates degrades to vector-only when keyword path fails', async () => {
  const scheduled = []
  const result = await retrieveHybridCandidates({
    query: 'q',
    k: 1,
    table: makeStubTable([
      {
        text: 'vector hit body',
        _distance: 0.1,
        noteid: 'note-1',
        source: 'note',
        timestamp: 1,
        chunkindex: 0,
        chunkid: 'v1',
        headingpath: [],
        blocktype: 'paragraph',
        tokenestimate: 3,
        contenthash: 'h1',
      },
    ]),
    embeddings: makeStubEmbeddings(),
    keywordIndex: {
      idToRow: new Map(),
      bm25: {
        documents: { size: 1, values: () => { throw new Error('bm25 broken') } },
        docFrequency: new Map(),
        avgDocLength: 1,
      },
    },
    questionId: 'rag-007',
    now: makeNow(),
    onKeywordUnavailable: (error) => scheduled.push(error.message),
  })

  assert.equal(result.candidates.length, 1)
  assert.equal(result.candidates[0].metadata.chunkId, 'v1')
  assert.equal(result.trace.degradation.mode, 'vector-only')
  assert.match(result.trace.degradation.keywordError, /bm25 broken/)
  assert.equal(result.stages.keyword.length, 0)
  assert.equal(result.stages.vector.length, 1)
  assert.deepEqual(scheduled, ['bm25 broken'])
})

test('retrieveHybridCandidates degrades to keyword-only when vector path fails', async () => {
  const brokenTable = {
    search() {
      throw new Error('vector search down')
    },
  }
  // Real keyword index so BM25 can return a hit without the vector store.
  const { buildKeywordIndex } = require('./keywordRetriever')
  const ki = await buildKeywordIndex({
    table: {
      async toArray() {
        return [{
          text: 'keyword only hit about cache',
          noteid: 'note-k',
          source: 'note',
          timestamp: 1,
          chunkindex: 0,
          chunkid: 'k1',
          headingpath: [],
          blocktype: 'paragraph',
          tokenestimate: 4,
          contenthash: 'kh',
        }]
      },
    },
  })

  const result = await retrieveHybridCandidates({
    query: 'cache',
    k: 1,
    table: brokenTable,
    embeddings: makeStubEmbeddings(),
    keywordIndex: ki,
    now: makeNow(),
  })

  assert.equal(result.candidates.length, 1)
  assert.equal(result.candidates[0].metadata.chunkId, 'k1')
  assert.equal(result.trace.degradation.mode, 'keyword-only')
  assert.match(result.trace.degradation.vectorError, /vector search down/)
  assert.equal(result.stages.vector.length, 0)
  assert.equal(result.stages.keyword.length, 1)
})

test('retrieveHybridCandidates fails only when both branches fail', async () => {
  await assert.rejects(
    () => retrieveHybridCandidates({
      query: 'q',
      k: 1,
      table: {
        search() { throw new Error('vector dead') },
      },
      embeddings: makeStubEmbeddings(),
      keywordIndex: {
        idToRow: new Map(),
        bm25: {
          documents: { size: 1, values: () => { throw new Error('bm25 dead') } },
          docFrequency: new Map(),
          avgDocLength: 1,
        },
      },
      questionId: 'rag-both',
      now: makeNow(),
    }),
    /RAG hybrid retrieval failed for query rag-both:.*vector dead.*bm25 dead/,
  )
})

test('retrieveHybridCandidates treats missing keyword index as vector-only degradation', async () => {
  const result = await retrieveHybridCandidates({
    query: 'q',
    k: 1,
    table: makeStubTable([
      {
        text: 'only vector',
        _distance: 0.05,
        noteid: 'n',
        source: 'note',
        timestamp: 1,
        chunkindex: 0,
        chunkid: 'only',
        headingpath: [],
        blocktype: 'paragraph',
        tokenestimate: 2,
        contenthash: 'h',
      },
    ]),
    embeddings: makeStubEmbeddings(),
    keywordIndex: null,
    now: makeNow(),
  })
  assert.equal(result.trace.degradation.mode, 'vector-only')
  assert.match(result.trace.degradation.keywordError, /unavailable/)
  assert.equal(result.candidates[0].metadata.chunkId, 'only')
})
