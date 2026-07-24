const test = require('node:test')
const assert = require('node:assert/strict')

const { retrieveMultiQuery } = require('./multiQueryRetriever')
const { HYBRID_OVERFETCH, HYBRID_RRF_C } = require('./hybridRetriever')

function makeStubTable(rowsPerQuery, capture = {}) {
  capture.searches = []
  return {
    search(vector) {
      const callIdx = capture.searches.length
      capture.searches.push({ vector })
      const rows = Array.isArray(rowsPerQuery)
        ? (rowsPerQuery[callIdx] || [])
        : rowsPerQuery
      const chain = {
        distanceType() { return chain },
        limit() { return chain },
        where(filter) { capture.searches[callIdx].where = filter; return chain },
        async toArray() { return rows },
      }
      return chain
    },
  }
}

function makeStubEmbeddings({ vectorsByQuery = null, capture = {} } = {}) {
  capture.calls = []
  return {
    config: { interfaceType: 'ollama', model: 'bge-m3', baseUrl: 'http://localhost:11434' },
    async embedQuery(text) {
      capture.calls.push(text)
      const idx = capture.calls.length - 1
      const fallback = [0.1 + idx * 0.01, 0.2]
      return vectorsByQuery ? (vectorsByQuery[idx] || fallback) : fallback
    },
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

function row(chunkId, distance) {
  return {
    text: `content-${chunkId}`,
    _distance: distance,
    noteid: 'note-x',
    source: 'note',
    timestamp: 1,
    chunkindex: 0,
    chunkid: chunkId,
    headingpath: [],
    blocktype: 'paragraph',
    tokenestimate: 5,
    contenthash: chunkId,
  }
}

function makeNow(start = 1000, step = 1) {
  let t = start
  return () => { const v = t; t += step; return v }
}

test('throws when queries is empty', async () => {
  await assert.rejects(
    () => retrieveMultiQuery({
      queries: [],
      table: makeStubTable([]),
      embeddings: makeStubEmbeddings(),
      keywordIndex: makeStubKeywordIndex(),
      now: makeNow(),
    }),
    /non-empty queries/,
  )
})

test('throws when queries is not an array', async () => {
  await assert.rejects(
    () => retrieveMultiQuery({
      queries: 'just a string',
      table: makeStubTable([]),
      embeddings: makeStubEmbeddings(),
      keywordIndex: makeStubKeywordIndex(),
      now: makeNow(),
    }),
    /non-empty queries/,
  )
})

test('single-query short-circuits to retrieveHybridCandidates with rerank=true', async () => {
  const embedCapture = {}
  const tableCapture = {}
  const result = await retrieveMultiQuery({
    queries: ['solo question'],
    k: 5,
    table: makeStubTable([], tableCapture),
    embeddings: makeStubEmbeddings({ capture: embedCapture }),
    keywordIndex: makeStubKeywordIndex(),
    now: makeNow(),
  })
  assert.equal(embedCapture.calls.length, 1)
  assert.equal(embedCapture.calls[0], 'solo question')
  assert.equal(result.trace.retriever, 'hybrid-rerank')
  assert.equal(result.trace.k, 5)
})

test('multi-query happy path: 3 queries fan out to 3 hybrid calls without rerank, then RRF-fuse + rerank', async () => {
  const embedCapture = {}
  const tableCapture = {}
  const result = await retrieveMultiQuery({
    queries: ['original q', 'paraphrase one', 'paraphrase two'],
    k: 2,
    table: makeStubTable(
      [
        [row('a', 0.1), row('b', 0.2)],
        [row('b', 0.15), row('c', 0.25)],
        [row('c', 0.18), row('a', 0.3)],
      ],
      tableCapture,
    ),
    embeddings: makeStubEmbeddings({ capture: embedCapture }),
    keywordIndex: makeStubKeywordIndex(),
    now: makeNow(),
  })

  assert.equal(embedCapture.calls.length, 3,
    'one embedQuery per query')
  assert.equal(tableCapture.searches.length, 3,
    'one vector search per query')
  assert.equal(result.candidates.length, 2, 'rerank caps to k=2')
  assert.equal(result.trace.retriever, 'multi-query')
  assert.deepEqual(result.trace.queries, ['original q', 'paraphrase one', 'paraphrase two'])
  assert.equal(result.trace.fusion.numQueries, 3)
  assert.equal(result.trace.fusion.rrfC, HYBRID_RRF_C)
  assert.equal(result.trace.fusion.overfetch, HYBRID_OVERFETCH)
  assert.equal(result.trace.fusion.finalK, 2)
  assert.equal(result.trace.fusion.fusedUniqueCount >= 1, true)
  assert.equal(result.trace.perQueryTraces.length, 3)
  assert.equal(result.trace.perQueryTraces[0].query, 'original q')
  assert.equal(typeof result.trace.timings.totalMs, 'number')
  assert.equal(typeof result.trace.timings.perQueryMaxMs, 'number')
  assert.equal(typeof result.trace.timings.fuseMs, 'number')
  assert.equal(typeof result.trace.timings.rerankMs, 'number')
  assert.equal(typeof result.trace.rerank.inputCount, 'number')
  assert.equal(result.trace.rerank.outputCount, 2)
})

test('multi-query returns stage candidates for eval diagnostics', async () => {
  const result = await retrieveMultiQuery({
    queries: ['original q', 'paraphrase one'],
    k: 2,
    table: makeStubTable(
      [
        [row('a', 0.1), row('b', 0.2)],
        [row('b', 0.15), row('c', 0.25)],
      ],
    ),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    now: makeNow(),
  })

  assert.equal(Array.isArray(result.stages.vector), true)
  assert.equal(Array.isArray(result.stages.keyword), true)
  assert.equal(Array.isArray(result.stages.hybrid), true)
  assert.equal(Array.isArray(result.stages.rerank), true)
  assert.equal(result.stages.vector.length, 4)
  assert.equal(result.stages.hybrid.length >= result.stages.rerank.length, true)
  assert.equal(result.stages.rerank.length, 2)
})

test('multi-query reranks with queries[0] as the rerank query', async () => {
  const calls = []
  const strategy = {
    name: 'capture',
    async rerank({ query, candidates, k }) {
      calls.push({ query, count: candidates.length, k })
      return candidates.slice(0, k).map((c, i) => ({
        ...c,
        rank: i + 1,
        rerank: { originalRank: c.rank ?? i + 1, score: 1, signals: {} },
      }))
    },
  }
  await retrieveMultiQuery({
    queries: ['original q', 'paraphrase one'],
    k: 3,
    table: makeStubTable([[row('a', 0.1)], [row('b', 0.2)]]),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    rerankStrategy: strategy,
    now: makeNow(),
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].query, 'original q',
    'rerank receives queries[0], NOT a paraphrase')
  assert.equal(calls[0].k, 3)
})

test('trace.retriever uses multi-query-<strategy.name> for non-heuristic strategies', async () => {
  const strategy = {
    name: 'cross-encoder',
    async rerank({ candidates, k }) {
      return candidates.slice(0, k).map((c, i) => ({
        ...c, rank: i + 1, rerank: { originalRank: i + 1, score: 1, signals: {} },
      }))
    },
  }
  const result = await retrieveMultiQuery({
    queries: ['q', 'q paraphrase'],
    k: 1,
    table: makeStubTable([[row('a', 0.1)], [row('b', 0.2)]]),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    rerankStrategy: strategy,
    now: makeNow(),
  })
  assert.equal(result.trace.retriever, 'multi-query-cross-encoder')
})

test('multi-query propagates noteId to per-query hybrid calls (vector path)', async () => {
  const tableCapture = {}
  await retrieveMultiQuery({
    queries: ['q1', 'q2'],
    k: 1,
    noteId: 'note-42',
    table: makeStubTable([[row('a', 0.1)], [row('b', 0.2)]], tableCapture),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    now: makeNow(),
  })
  assert.equal(tableCapture.searches.length, 2)
  for (const search of tableCapture.searches) {
    assert.equal(search.where, "noteid = 'note-42'",
      'each per-query vector search must filter by noteId')
  }
})

test('multi-query degrades per-query hybrid when keyword path fails', async () => {
  const result = await retrieveMultiQuery({
    queries: ['q1', 'q2'],
    k: 1,
    table: makeStubTable([[row('a', 0.1)], [row('b', 0.2)]]),
    embeddings: makeStubEmbeddings(),
    keywordIndex: {
      idToRow: new Map(),
      bm25: {
        documents: { size: 1, values: () => { throw new Error('bm25 broken') } },
        docFrequency: new Map(),
        avgDocLength: 1,
      },
    },
    now: makeNow(),
  })
  assert.ok(result.candidates.length >= 1)
  for (const pt of result.trace.perQueryTraces) {
    assert.equal(pt.degradation?.mode, 'vector-only')
  }
})

test('multi-query trace perQueryTraces includes embed/search/fuse timings per query', async () => {
  const result = await retrieveMultiQuery({
    queries: ['a', 'b'],
    k: 1,
    table: makeStubTable([[row('x', 0.1)], [row('y', 0.2)]]),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    now: makeNow(),
  })
  assert.equal(result.trace.perQueryTraces.length, 2)
  for (const pt of result.trace.perQueryTraces) {
    assert.equal(typeof pt.embedMs, 'number')
    assert.equal(typeof pt.vectorSearchMs, 'number')
    assert.equal(typeof pt.keywordSearchMs, 'number')
    assert.equal(typeof pt.fuseMs, 'number')
    assert.equal(typeof pt.totalMs, 'number')
    assert.equal(Array.isArray(pt.candidates), true)
  }
})

test('multi-query trace exposes top-level reranked candidate scores for readiness gates', async () => {
  const result = await retrieveMultiQuery({
    queries: ['original q', 'paraphrase one'],
    k: 2,
    table: makeStubTable(
      [
        [row('a', 0.1), row('b', 0.2)],
        [row('b', 0.15), row('c', 0.25)],
      ],
    ),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    now: makeNow(),
  })

  assert.equal(result.trace.retriever, 'multi-query')
  assert.equal(result.trace.candidates.length, result.candidates.length)
  for (const item of result.trace.candidates) {
    assert.equal(typeof item.rank, 'number')
    assert.equal(typeof item.originalRank, 'number')
    assert.equal(typeof item.rerankScore, 'number')
    assert.equal(typeof item.rerankSignals, 'object')
    assert.equal(typeof item.rerankSignals.rrfScore, 'number')
    assert.equal(typeof item.rerankSignals.vectorSimilarity, 'number')
    assert.equal(typeof item.rerankSignals.tokenOverlap, 'number')
    assert.equal(typeof item.rerankSignals.headingOverlap, 'number')
    assert.equal(typeof item.rerankSignals.exactPhrase, 'number')
    assert.equal(typeof item.sourceRanks, 'object')
    assert.equal(typeof item.noteId, 'string')
    assert.equal(typeof item.chunkId, 'string')
    assert.equal(Array.isArray(item.headingPath), true)
    assert.equal(typeof item.preview, 'string')
  }
})
