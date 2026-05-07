const test = require('node:test')
const assert = require('node:assert/strict')

const { retrieveVectorCandidates } = require('./vectorRetriever')

function makeRow(overrides = {}) {
  return {
    text: '# RAG\n\nThe project uses Ollama /api/embed for local embeddings.',
    noteid: 'note-1',
    source: 'note',
    timestamp: 1778064000000,
    chunkindex: 3,
    chunkid: 'note-1:0003:9d5d1f83',
    headingpath: ['Project', 'RAG'],
    blocktype: 'paragraph',
    tokenestimate: 86,
    contenthash: '9d5d1f83',
    _distance: 0.1234,
    ...overrides,
  }
}

function makeStubTable(rows, capture = {}) {
  const chain = {
    distanceType(value) { capture.distanceType = value; return chain },
    limit(value)        { capture.limit = value;        return chain },
    where(value)        { capture.where = value;        return chain },
    async toArray()     { return rows },
  }
  return {
    search(vector) { capture.searchVector = vector; return chain },
  }
}

function makeStubEmbeddings({ vector = [0.1, 0.2, 0.3], capture = {}, throwError = null } = {}) {
  return {
    config: { interfaceType: 'ollama', model: 'bge-m3', baseUrl: 'http://localhost:11434' },
    async embedQuery(text) {
      capture.lastQuery = text
      if (throwError) throw throwError
      return vector
    },
  }
}

function makeNow(start = 1000) {
  let t = start
  return () => { const v = t; t += 1; return v }
}

test('embeds the query and runs cosine search with k limit', async () => {
  const tableCapture = {}
  const embeddingCapture = {}
  const table = makeStubTable([makeRow()], tableCapture)
  const embeddings = makeStubEmbeddings({ vector: [0.5, 0.5], capture: embeddingCapture })

  await retrieveVectorCandidates({
    query: 'how does rag embed?',
    k: 3,
    table,
    embeddings,
    now: makeNow(),
  })

  assert.equal(embeddingCapture.lastQuery, 'how does rag embed?')
  assert.deepEqual(tableCapture.searchVector, [0.5, 0.5])
  assert.equal(tableCapture.distanceType, 'cosine')
  assert.equal(tableCapture.limit, 3)
  assert.equal(tableCapture.where, undefined)
})

test('applies where filter only when noteId is supplied', async () => {
  const capture = {}
  const table = makeStubTable([makeRow()], capture)
  const embeddings = makeStubEmbeddings()

  await retrieveVectorCandidates({
    query: 'q', k: 1, noteId: 'note-1', table, embeddings, now: makeNow(),
  })
  assert.equal(capture.where, 'noteid = "note-1"')
})

test('maps lancedb rows to standard candidates with rank, distance, displaySimilarity, pageContent and metadata', async () => {
  const rows = [
    makeRow({ _distance: 0.10, chunkid: 'a' }),
    makeRow({ _distance: 0.25, chunkid: 'b', noteid: 'note-2' }),
  ]
  const { candidates } = await retrieveVectorCandidates({
    query: 'q', k: 5,
    table: makeStubTable(rows),
    embeddings: makeStubEmbeddings(),
    now: makeNow(),
  })

  assert.equal(candidates.length, 2)
  assert.equal(candidates[0].rank, 1)
  assert.equal(candidates[1].rank, 2)
  assert.equal(candidates[0].distance, 0.10)
  assert.ok(Math.abs(candidates[0].displaySimilarity - 0.90) < 1e-9)
  assert.equal(candidates[0].metadata.chunkId, 'a')
  assert.equal(candidates[1].metadata.noteId, 'note-2')
  assert.equal(typeof candidates[0].pageContent, 'string')
  assert.deepEqual(candidates[0].metadata.headingPath, ['Project', 'RAG'])
})
