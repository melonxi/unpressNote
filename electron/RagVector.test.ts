const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

function loadRagVectorWithStubs() {
  const originalLoad = Module._load
  Module._load = function load(request, parent, isMain) {
    if (request === 'electron') {
      return {
        app: {
          isPackaged: false,
          getPath: () => '/tmp/unpressnote-ragvector-test',
        },
      }
    }
    if (request === '@lancedb/lancedb') {
      return { connect: async () => ({ tableNames: async () => [] }) }
    }
    if (request === 'apache-arrow') {
      class Field {
        constructor(name, type, nullable) {
          this.name = name
          this.type = type
          this.nullable = nullable
        }
      }
      return {
        Field,
        Schema: class Schema { constructor(fields) { this.fields = fields } },
        FixedSizeList: class FixedSizeList {
          constructor(size, field) {
            this.size = size
            this.field = field
          }
        },
        List: class List { constructor(field) { this.field = field } },
        Float32: class Float32 {},
        Utf8: class Utf8 {},
        Int64: class Int64 {},
        Int32: class Int32 {},
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  try {
    delete require.cache[require.resolve('./RagVector')]
    return require('./RagVector')
  } finally {
    Module._load = originalLoad
  }
}

function makeStubTable(rowsPerQuery, capture = {}) {
  capture.searches = []
  return {
    search(vector) {
      const callIdx = capture.searches.length
      capture.searches.push({ vector })
      const rows = rowsPerQuery[callIdx] || []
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

test('performRAG returns multi-query stage candidates when returnTrace is enabled', async () => {
  const ragVector = loadRagVectorWithStubs()
  const embedCalls = []
  ragVector.table = makeStubTable([
    [row('a', 0.1)],
    [row('b', 0.2)],
  ])
  ragVector.embeddings = {
    config: { interfaceType: 'test', model: 'stub', baseUrl: 'memory' },
    async embedQuery(text) {
      embedCalls.push(text)
      return [0.1 + embedCalls.length * 0.01, 0.2]
    },
  }
  ragVector.keywordIndex = {
    index: { search: () => [] },
    idToRow: new Map(),
    chunkCount: 0,
    builtAtMs: 0,
  }

  const result = await ragVector.performRAG(
    ['original q', 'source hint'],
    1,
    null,
    { returnTrace: true, expandContext: false, rerankStrategyName: 'heuristic' },
  )

  assert.equal(embedCalls.length, 2)
  assert.equal(result.stages.vector.length, 2)
  assert.equal(result.stages.hybrid.length, 2)
  assert.equal(result.stages.rerank.length, 1)
  assert.equal(result.stages.final.length, 1)
})

test('performRAG defaults to cross-encoder and relevance gate can reject the whole top-k', async () => {
  const ragVector = loadRagVectorWithStubs()
  let resolvedStrategy = null
  ragVector.table = makeStubTable([[
    row('irrelevant', 0.1),
    row('relevant', 0.2),
  ]])
  ragVector.embeddings = {
    config: { interfaceType: 'test', model: 'stub', baseUrl: 'memory' },
    async embedQuery() { return [0.1, 0.2] },
  }
  ragVector.keywordIndex = {
    index: { search: () => [] },
    idToRow: new Map(),
    chunkCount: 0,
    builtAtMs: 0,
  }
  ragVector.resolveRerankStrategy = async (name) => {
    resolvedStrategy = name
    return {
      name: 'cross-encoder',
      async rerank({ candidates, k }) {
        return candidates.slice(0, k).map((candidate, index) => ({
          ...candidate,
          rerank: {
            originalRank: candidate.rank,
            score: index === 0 ? -2 : -1,
            signals: { crossEncoderScore: index === 0 ? -2 : -1, crossEncoderScoreAvailable: 1 },
          },
        }))
      },
    }
  }

  const result = await ragVector.performRAG('元气森林', 2, null, {
    returnTrace: true,
    expandContext: false,
    relevanceGate: true,
  })

  assert.equal(resolvedStrategy, 'cross-encoder')
  assert.equal(result.results.length, 0)
  assert.equal(result.stages.relevanceRejected.length, 2)
  assert.equal(result.trace.relevanceGate.acceptedCount, 0)
  assert.equal(result.trace.relevanceGate.reasonCounts.below_threshold, 2)
})

test('addDocumentsCached re-embeds metadata-changed chunks with atomic merge', async () => {
  const ragVector = loadRagVectorWithStubs()
  const calls = { embedDocuments: [], merge: [] }
  const existing = {
    text: 'old text',
    noteid: 'note-x',
    source: 'note',
    timestamp: 1,
    chunkindex: 0,
    chunkid: 'note-x:0000:hash-a',
    headingpath: [],
    blocktype: 'paragraph',
    tokenestimate: 2,
    contenthash: 'hash-a',
  }
  const table = {
    query() {
      const chain = {
        where() { return chain },
        async toArray() { return [existing] },
      }
      return chain
    },
    mergeInsert() {
      const builder = {
        whenMatchedUpdateAll() { return builder },
        whenNotMatchedInsertAll() { return builder },
        whenNotMatchedBySourceDelete() { return builder },
        async execute(records) { calls.merge.push(records) },
      }
      return builder
    },
    async toArray() {
      return []
    },
  }
  ragVector.table = table
  ragVector.db = { async openTable() { return table } }
  ragVector.embeddings = {
    config: { interfaceType: 'test', model: 'stub', baseUrl: 'memory' },
    async embedDocuments(texts) {
      calls.embedDocuments.push(texts)
      return texts.map(() => [0.1, 0.2])
    },
  }

  const result = await ragVector.addDocumentsCached([{
    pageContent: 'old text',
    metadata: {
      noteId: 'note-x',
      source: 'Updated Note Title',
      timestamp: 2,
      chunkIndex: 0,
      chunkId: 'note-x:0000:hash-a',
      headingPath: [],
      blockType: 'paragraph',
      tokenEstimate: 2,
      contentHash: 'hash-a',
    },
  }])

  assert.equal(calls.embedDocuments.length, 1)
  assert.deepEqual(calls.embedDocuments[0], ['old text'])
  assert.equal(calls.merge.length, 1)
  assert.equal(calls.merge[0][0].source, 'Updated Note Title')
  assert.deepEqual(calls.merge[0][0].headingpath, [''])
  assert.equal(result.embeddedChunks, 1)
  assert.equal(result.metadataUpdatedChunks, 0)
})

test('addDocumentsCached reuses vectors when content moves to a new chunkId (index shift)', async () => {
  const ragVector = loadRagVectorWithStubs()
  const oldChunkId = 'note-x:0000:hash-a'
  const movedChunkId = 'note-x:0001:hash-a'
  const existing = {
    text: 'stable body',
    noteid: 'note-x',
    source: 'note-x.md',
    timestamp: 1,
    chunkindex: 0,
    chunkid: oldChunkId,
    headingpath: [],
    blocktype: 'paragraph',
    tokenestimate: 2,
    contenthash: 'hash-a',
    vector: [0.42, 0.24],
  }
  const table = makeMutableTable([existing])
  // Prefer query-based note filter like production LanceDB path.
  table.query = function query() {
    const chain = {
      where(expr) {
        chain._where = expr
        return chain
      },
      async toArray() {
        const noteMatch = String(chain._where || '').match(/noteid\s*=\s*['"]([^'"]+)['"]/)
        if (!noteMatch) return table.rows.map((item) => ({ ...item }))
        return table.rows.filter((row) => row.noteid === noteMatch[1]).map((item) => ({ ...item }))
      },
    }
    return chain
  }
  configureMutableRagVector(ragVector, table)

  const result = await ragVector.addDocumentsCached([
    {
      pageContent: 'inserted head',
      metadata: {
        noteId: 'note-x',
        source: 'note-x.md',
        timestamp: 2,
        chunkIndex: 0,
        chunkId: 'note-x:0000:hash-new',
        headingPath: [],
        blockType: 'paragraph',
        tokenEstimate: 2,
        contentHash: 'hash-new',
      },
    },
    {
      pageContent: 'stable body',
      metadata: {
        noteId: 'note-x',
        source: 'note-x.md',
        timestamp: 2,
        chunkIndex: 1,
        chunkId: movedChunkId,
        headingPath: [],
        blockType: 'paragraph',
        tokenEstimate: 2,
        contentHash: 'hash-a',
      },
    },
  ])

  assert.equal(result.embeddedChunks, 1)
  assert.equal(result.metadataUpdatedChunks, 1)
  assert.equal(result.deletedStaleChunks, 1)
  const chunkIds = table.rows.map((row) => row.chunkid).sort()
  assert.deepEqual(chunkIds, ['note-x:0000:hash-new', movedChunkId].sort())
  const moved = table.rows.find((row) => row.chunkid === movedChunkId)
  assert.deepEqual(moved.vector, [0.42, 0.24])
  assert.equal(moved.chunkindex, 1)
})

test('addDocumentsCached does not delete rows when embedding fails', async () => {
  const ragVector = loadRagVectorWithStubs()
  const existing = {
    text: 'keep me',
    noteid: 'note-x',
    source: 'note-x.md',
    timestamp: 1,
    chunkindex: 0,
    chunkid: 'note-x:0000:hash-a',
    headingpath: [],
    blocktype: 'paragraph',
    tokenestimate: 2,
    contenthash: 'hash-a',
    vector: [1, 2],
  }
  const table = makeMutableTable([existing])
  table.query = function query() {
    const chain = {
      where() { return chain },
      async toArray() { return table.rows.map((item) => ({ ...item })) },
    }
    return chain
  }
  configureMutableRagVector(ragVector, table)
  ragVector.embeddings.embedDocuments = async () => {
    throw new Error('embed boom')
  }

  await assert.rejects(
    () => ragVector.addDocumentsCached([
      {
        pageContent: 'brand new body',
        metadata: {
          noteId: 'note-x',
          source: 'note-x.md',
          timestamp: 2,
          chunkIndex: 0,
          chunkId: 'note-x:0000:hash-b',
          headingPath: [],
          blockType: 'paragraph',
          tokenEstimate: 2,
          contentHash: 'hash-b',
        },
      },
    ]),
    /embed boom/,
  )

  assert.equal(table.rows.length, 1)
  assert.equal(table.rows[0].chunkid, 'note-x:0000:hash-a')
})

test('removeDocuments rejects unsafe noteId before delete', async () => {
  const ragVector = loadRagVectorWithStubs()
  const table = makeMutableTable([row('keep', 0)])
  configureMutableRagVector(ragVector, table)
  await assert.rejects(() => ragVector.removeDocuments('bad"id'), /unsupported characters/)
  assert.equal(table.rows.length, 1)
})

test('refreshKeywordIndex keeps last-known-good but marks stale on rebuild failure', async () => {
  const ragVector = loadRagVectorWithStubs()
  const goodTable = makeMutableTable([
    { ...row('keep-me', 0), text: 'stable keyword body' },
  ])
  configureMutableRagVector(ragVector, goodTable)
  await ragVector.refreshKeywordIndex({ force: true })
  const previous = ragVector.keywordIndex
  assert.ok(previous)
  assert.equal(previous.chunkCount, 1)
  assert.equal(ragVector.getKeywordIndexForSearch(), previous)

  ragVector.table = {
    async toArray() { throw new Error('table unreadable') },
    async countRows() { throw new Error('table unreadable') },
  }
  ragVector.db = { async openTable() { return ragVector.table } }

  const retained = await ragVector.refreshKeywordIndex({ force: true })
  assert.equal(retained, previous)
  assert.equal(ragVector.keywordIndex, previous)
  assert.equal(ragVector._keywordRebuildState.stale, true)
  assert.equal(ragVector.getKeywordIndexForSearch(), null)
  assert.ok(ragVector._keywordRebuildState.consecutiveFailures >= 1)
  assert.ok(ragVector._keywordRebuildState.nextAllowedAtMs > Date.now() - 1000)
})

test('refreshKeywordIndex does not throw on first-build failure (vector-only startup)', async () => {
  const ragVector = loadRagVectorWithStubs()
  ragVector.keywordIndex = null
  ragVector.table = {
    async toArray() { throw new Error('cold start fail') },
    async countRows() { throw new Error('cold start fail') },
  }
  ragVector.db = { async openTable() { return ragVector.table } }

  const result = await ragVector.refreshKeywordIndex({ force: true, reason: 'initialize' })
  assert.equal(result, null)
  assert.equal(ragVector.keywordIndex, null)
  assert.equal(ragVector._keywordRebuildState.stale, true)
  assert.equal(ragVector.getKeywordIndexForSearch(), null)
})

test('addDocumentsCached leaves existing rows untouched when atomic merge fails', async () => {
  const ragVector = loadRagVectorWithStubs()
  const existing = {
    text: 'old text',
    noteid: 'note-x',
    source: 'note',
    timestamp: 1,
    chunkindex: 0,
    chunkid: 'note-x:0000:hash-a',
    headingpath: [],
    blocktype: 'paragraph',
    tokenestimate: 2,
    contenthash: 'hash-a',
    vector: [0.1, 0.2],
  }
  const table = makeMutableTable([existing])
  table.query = function query() {
    const chain = {
      where() { return chain },
      async toArray() { return table.rows.map((item) => ({ ...item })) },
    }
    return chain
  }
  table.mergeInsert = () => {
    const builder = {
      whenMatchedUpdateAll() { return builder },
      whenNotMatchedInsertAll() { return builder },
      whenNotMatchedBySourceDelete() { return builder },
      async execute() { throw new Error('disk full') },
    }
    return builder
  }
  configureMutableRagVector(ragVector, table)

  await assert.rejects(
    () => ragVector.addDocumentsCached([{
      pageContent: 'old text',
      metadata: {
        noteId: 'note-x',
        source: 'Updated Note Title',
        timestamp: 2,
        chunkIndex: 0,
        chunkId: 'note-x:0000:hash-a',
        headingPath: [],
        blockType: 'paragraph',
        tokenEstimate: 2,
        contentHash: 'hash-a',
      },
    }]),
    /disk full/,
  )

  assert.equal(table.rows.length, 1)
  assert.equal(table.rows[0].chunkid, 'note-x:0000:hash-a')
  assert.equal(table.rows[0].source, 'note')
  assert.deepEqual(table.rows[0].vector, [0.1, 0.2])
})

test('refreshKeywordIndex respects rebuild backoff without force', async () => {
  const ragVector = loadRagVectorWithStubs()
  const table = makeMutableTable([{ ...row('a', 0), text: 'body a' }])
  configureMutableRagVector(ragVector, table)
  await ragVector.refreshKeywordIndex({ force: true })

  let builds = 0
  const originalToArray = table.toArray.bind(table)
  table.toArray = async () => {
    builds += 1
    throw new Error('boom')
  }
  await ragVector.refreshKeywordIndex({ force: true })
  assert.equal(builds, 1)

  table.toArray = async () => {
    builds += 1
    return originalToArray()
  }
  // Within backoff window and without force: must not rebuild.
  const kept = await ragVector.refreshKeywordIndex({ force: false })
  assert.equal(builds, 1)
  assert.ok(kept)
})

test('keyword rebuild scheduler waits for backoff and retries automatically', async () => {
  const ragVector = loadRagVectorWithStubs()
  let rebuilds = 0
  ragVector._keywordRebuildState.stale = true
  ragVector._keywordRebuildState.nextAllowedAtMs = Date.now() + 5
  ragVector.refreshKeywordIndex = async () => {
    rebuilds += 1
    ragVector.keywordIndex = { chunkCount: 0, bm25: {} }
    ragVector._keywordRebuildState.stale = false
    ragVector._keywordRebuildState.nextAllowedAtMs = 0
    return ragVector.keywordIndex
  }

  ragVector._scheduleKeywordIndexRebuild('test')
  assert.equal(rebuilds, 0)
  await new Promise((resolve) => setTimeout(resolve, 25))
  assert.equal(rebuilds, 1)
  assert.equal(ragVector._keywordRebuildTimer, null)
})

function makeDocument({
  noteId = 'note-x',
  chunkId = `${noteId}:0000:hash-a`,
  contentHash = 'hash-a',
  text = 'fresh keyword content',
} = {}) {
  return {
    pageContent: text,
    metadata: {
      noteId,
      source: `${noteId}.md`,
      timestamp: 1,
      chunkIndex: 0,
      chunkId,
      headingPath: [],
      blockType: 'paragraph',
      tokenEstimate: 4,
      contentHash,
    },
  }
}

function makeMutableTable(initialRows = []) {
  const rows = initialRows.map((item) => ({ ...item }))
  return {
    rows,
    async add(records) {
      rows.push(...records.map((item) => ({ ...item })))
    },
    async toArray() {
      return rows.map((item) => ({ ...item }))
    },
    async countRows() {
      return rows.length
    },
    async delete(where) {
      const noteMatch = String(where).match(/noteid\s*=\s*['"]([^'"]+)['"]/)
      if (!noteMatch) return
      const noteId = noteMatch[1]
      const inMatch = String(where).match(/chunkid\s+IN\s*\(([^)]+)\)/i)
      if (inMatch) {
        const ids = [...inMatch[1].matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"))
        const idSet = new Set(ids)
        for (let index = rows.length - 1; index >= 0; index -= 1) {
          if (rows[index].noteid === noteId && idSet.has(rows[index].chunkid)) {
            rows.splice(index, 1)
          }
        }
        return
      }
      for (let index = rows.length - 1; index >= 0; index -= 1) {
        if (rows[index].noteid === noteId) rows.splice(index, 1)
      }
    },
    mergeInsert(on) {
      const keys = Array.isArray(on) ? on : [on]
      let deleteWhere = null
      const builder = {
        whenMatchedUpdateAll() { return builder },
        whenNotMatchedInsertAll() { return builder },
        whenNotMatchedBySourceDelete(options = {}) {
          deleteWhere = options.where || null
          return builder
        },
        async execute(records) {
          const source = records.map((item) => ({ ...item }))
          const sourceKeys = new Set(source.map((item) => keys.map((key) => item[key]).join('\u0000')))
          const noteMatch = String(deleteWhere || '').match(/noteid\s*=\s*['"]([^'"]+)['"]/)
          const deleteNoteId = noteMatch?.[1] || null
          const next = rows.filter((row) => {
            const key = keys.map((name) => row[name]).join('\u0000')
            if (sourceKeys.has(key)) return false
            if (deleteNoteId && row.noteid === deleteNoteId) return false
            return true
          })
          next.push(...source)
          rows.splice(0, rows.length, ...next)
        },
      }
      return builder
    },
    async update(_condition, updates) {
      for (const row of rows) Object.assign(row, updates)
    },
  }
}

function configureMutableRagVector(ragVector, table) {
  ragVector.table = table
  ragVector.db = { async openTable() { return table } }
  ragVector.embeddings = {
    config: { interfaceType: 'test', model: 'stub', baseUrl: 'memory' },
    async embedDocuments(texts) {
      return texts.map(() => [0.1, 0.2])
    },
  }
}

test('addDocuments refreshes the keyword index with newly added chunks', async () => {
  const ragVector = loadRagVectorWithStubs()
  const table = makeMutableTable()
  configureMutableRagVector(ragVector, table)

  await ragVector.addDocuments([makeDocument({ text: 'newly-indexed-literal marker' })])

  const results = await ragVector.performKeywordRAG('newly-indexed-literal', 5)
  assert.equal(results.length, 1)
  assert.equal(results[0][0].metadata.noteId, 'note-x')
  assert.equal(ragVector.keywordIndex.chunkCount, 1)
})

test('removeDocuments rebuilds BM25 documents and frequencies', async () => {
  const ragVector = loadRagVectorWithStubs()
  const table = makeMutableTable([
    row('remove-me', 0),
    { ...row('keep-me', 0), noteid: 'note-y', text: 'sharedterm remaining' },
  ])
  table.rows[0].text = 'sharedterm removed'
  configureMutableRagVector(ragVector, table)
  await ragVector.refreshKeywordIndex()

  await ragVector.removeDocuments('note-x')

  assert.equal(ragVector.keywordIndex.idToRow.has('remove-me'), false)
  assert.equal(ragVector.keywordIndex.bm25.documents.has('remove-me'), false)
  assert.equal(ragVector.keywordIndex.bm25.documents.has('keep-me'), true)
  assert.equal(ragVector.keywordIndex.bm25.docFrequency.get('sharedterm'), 1)
})
