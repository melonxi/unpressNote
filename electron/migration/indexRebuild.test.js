const { test } = require('node:test')
const assert = require('node:assert')

const { runIndexRebuild, needsRebuild } = require('./indexRebuild')

function fakeNewTable() {
  const rows = []
  return { rows, add: async (recs) => { rows.push(...recs) } }
}

function fakeStore({ name, oldRows, expectedField = 'text' }) {
  let backupDone = false
  let newTable = null
  let restored = false
  return {
    name,
    expectedField,
    async readOldRows() { return oldRows },
    async backupOldDir() { backupDone = true },
    async createNewTable() { newTable = fakeNewTable(); return newTable },
    async restoreFromBackup() { restored = true },
    async writeProfile() {},
    _newTable: () => newTable,
    _backupDone: () => backupDone,
    _restored: () => restored,
  }
}

test('needsRebuild：profile 字段不匹配 → true', () => {
  assert.ok(needsRebuild(
    { schemaVersion: 2, embeddingProvider: 'ollama' },
    { schemaVersion: 3, embeddingProvider: 'transformers.js' },
  ))
})

test('needsRebuild：完全一致 → false', () => {
  const p = {
    schemaVersion: 3,
    embeddingProvider: 'transformers.js',
    embeddingModel: 'bge-m3',
    embeddingDim: 1024,
    embeddingDtype: 'q8',
    embeddingRevision: 'abc',
  }
  assert.strictEqual(needsRebuild(p, p), false)
})

test('needsRebuild：stored null → true', () => {
  assert.ok(needsRebuild(null, { schemaVersion: 3 }))
})

test('runIndexRebuild：把旧 rows 重 embed 写入新表', async () => {
  const oldRows = [
    { text: 't1', noteid: 'n1', source: 'note', timestamp: 1, chunkindex: 0, chunkid: 'c1', headingpath: [], blocktype: 'p', tokenestimate: 5, contenthash: 'h1' },
  ]
  const store = fakeStore({ name: 'rag', oldRows })
  const embedClient = {
    embed: async (texts) => ({ vectors: texts.map(() => [0.1, 0.2, 0.3, 0.4]), dim: 4, ms: 1 }),
  }
  const progress = []

  await runIndexRebuild({
    stores: [store],
    embedClient,
    onProgress: (e) => progress.push(e),
  })

  const written = store._newTable().rows
  assert.strictEqual(written.length, 1)
  assert.strictEqual(written[0].text, 't1')
  assert.deepStrictEqual(written[0].vector, [0.1, 0.2, 0.3, 0.4])
  assert.ok(progress.some((e) => e.store === 'rag'))
  assert.ok(store._backupDone())
})

test('runIndexRebuild：vector 范数超出范围 → sanity 失败 + 回滚', async () => {
  const oldRows = [
    { text: 't1', noteid: 'n', chunkid: 'c1' },
  ]
  const store = fakeStore({ name: 'rag', oldRows })
  const embedClient = {
    embed: async (texts) => ({ vectors: texts.map(() => [10, 10, 10, 10]), dim: 4, ms: 0 }),
  }

  await assert.rejects(
    runIndexRebuild({ stores: [store], embedClient }),
    /sanity/i,
  )
  assert.strictEqual(store._restored(), true)
})

test('runIndexRebuild：空表（0 rows）应该通过 sanity', async () => {
  const store = fakeStore({ name: 'rag', oldRows: [] })
  const embedClient = { embed: async () => ({ vectors: [], dim: 0, ms: 0 }) }
  await runIndexRebuild({ stores: [store], embedClient })
  assert.strictEqual(store._newTable().rows.length, 0)
})
