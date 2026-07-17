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
    { returnTrace: true, expandContext: false },
  )

  assert.equal(embedCalls.length, 2)
  assert.equal(result.stages.vector.length, 2)
  assert.equal(result.stages.hybrid.length, 2)
  assert.equal(result.stages.rerank.length, 1)
  assert.equal(result.stages.final.length, 1)
})

test('addDocumentsCached re-embeds metadata-changed chunks when existing rows do not expose vectors', async () => {
  const ragVector = loadRagVectorWithStubs()
  const calls = { embedDocuments: [], add: [], delete: [] }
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
    async delete(where) {
      calls.delete.push(where)
    },
    async add(records) {
      calls.add.push(records)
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
  assert.equal(calls.add.length, 1)
  assert.equal(calls.add[0][0].source, 'Updated Note Title')
  assert.equal(result.embeddedChunks, 1)
  assert.equal(result.metadataUpdatedChunks, 0)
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
      const match = String(where).match(/noteid\s*=\s*["']([^"']+)["']/)
      if (!match) return
      for (let index = rows.length - 1; index >= 0; index -= 1) {
        if (rows[index].noteid === match[1]) rows.splice(index, 1)
      }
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

test('updateDocuments refreshes keyword-searchable text', async () => {
  const ragVector = loadRagVectorWithStubs()
  const table = makeMutableTable([{ ...row('update-me', 0), text: 'oldliteral' }])
  configureMutableRagVector(ragVector, table)
  await ragVector.refreshKeywordIndex()

  await ragVector.updateDocuments('chunkid = "update-me"', { text: 'newliteral' })

  const newResults = await ragVector.performKeywordRAG('newliteral', 5)
  const oldResults = await ragVector.performKeywordRAG('oldliteral', 5)
  assert.equal(newResults.length, 1)
  assert.equal(oldResults.length, 0)
})
