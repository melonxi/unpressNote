const { test } = require('node:test')
const assert = require('node:assert')
const { processDocumentsInline, normalizeDocumentMetadata } = require('./vectorWorker')

function makeDoc(i, overrides = {}) {
  return {
    pageContent: `text-${i}`,
    metadata: {
      noteId: `n${i}`,
      source: 'note',
      timestamp: 1000 + i,
      chunkIndex: i,
      chunkId: `c${i}`,
      headingPath: [],
      blockType: 'p',
      tokenEstimate: 10,
      contentHash: `h${i}`,
      ...overrides,
    },
  }
}

function mockEmbeddings() {
  let calls = 0
  return {
    config: { interfaceType: 'transformers', model: 'bge-m3' },
    async embedDocuments(texts) { calls += 1; return texts.map(() => [1, 2, 3, 4]) },
    async embedQuery() { return [1, 2, 3, 4] },
    _calls: () => calls,
  }
}

function mockTable() {
  const rows = []
  return { rows, add: async (recs) => { rows.push(...recs) } }
}

test('normalizeDocumentMetadata 映射字段', () => {
  const n = normalizeDocumentMetadata(makeDoc(5), 0)
  assert.strictEqual(n.noteid, 'n5')
  assert.strictEqual(n.chunkindex, 5)
  assert.strictEqual(n.chunkid, 'c5')
  assert.deepStrictEqual(n.headingpath, [''])
})

test('processDocumentsInline: 写入 vectors + 元数据', async () => {
  const table = mockTable()
  const embeddings = mockEmbeddings()
  const docs = [makeDoc(0), makeDoc(1)]
  await processDocumentsInline({ docs, embeddingConfig: null, table, embeddings })
  assert.strictEqual(table.rows.length, 2)
  assert.deepStrictEqual(table.rows[0].vector, [1, 2, 3, 4])
  assert.strictEqual(table.rows[0].text, 'text-0')
  assert.strictEqual(table.rows[0].noteid, 'n0')
})

test('processDocumentsInline: 批次进度回调', async () => {
  const table = mockTable()
  const embeddings = mockEmbeddings()
  const docs = Array.from({ length: 65 }, (_, i) => makeDoc(i))
  const progressEvents = []
  await processDocumentsInline({ docs, embeddingConfig: null, table, embeddings, onProgress: (e) => progressEvents.push(e) })
  const embedding = progressEvents.filter((e) => e.stage === 'embedding')
  assert.strictEqual(embedding.length, 3)
  assert.strictEqual(embedding[embedding.length - 1].progress, 1)
  assert.ok(progressEvents.some((e) => e.stage === 'done'))
})

test('processDocumentsInline: 空 docs 抛错', async () => {
  await assert.rejects(
    processDocumentsInline({ docs: [], embeddingConfig: null, table: mockTable(), embeddings: mockEmbeddings() }),
    /No documents/,
  )
})
