const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { getRagIndexStatus } = require('./indexStatus')

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'rag-index-status-'))
}

function makeTable(rows) {
  return {
    async countRows() { return rows.length },
    query() {
      return {
        limit() {
          return {
            async toArray() { return rows },
          }
        },
      }
    },
  }
}

test('reports missing directory and missing table without throwing', async () => {
  const dir = path.join(os.tmpdir(), `missing-rag-index-${Date.now()}`)
  const db = { async tableNames() { return [] } }

  const status = await getRagIndexStatus({ db, vectorStoreDirectory: dir })

  assert.equal(status.exists, false)
  assert.equal(status.tableExists, false)
  assert.equal(status.profile, null)
  assert.equal(status.noteCount, 0)
  assert.equal(status.chunkCount, 0)
  assert.equal(status.lastError, null)
})

test('reports profile and table counts for populated table', async () => {
  const dir = makeTempDir()
  fs.writeFileSync(path.join(dir, 'index-profile.json'), JSON.stringify({
    schemaVersion: 3,
    embeddingProvider: 'transformers.js',
    embeddingModel: 'bge-m3',
    embeddingDim: 1024,
    embeddingDtype: 'q8',
    embeddingRevision: '4de13258303883538bd53b696b452bf8099f0858',
  }))

  const table = makeTable([
    { noteid: 'note-1' },
    { noteid: 'note-1' },
    { noteid: 'note-2' },
  ])
  const db = {
    async tableNames() { return ['rag_vectors'] },
    async openTable() { return table },
  }

  const status = await getRagIndexStatus({ db, vectorStoreDirectory: dir })

  assert.equal(status.exists, true)
  assert.equal(status.tableExists, true)
  assert.equal(status.profile.embeddingModel, 'bge-m3')
  assert.equal(status.noteCount, 2)
  assert.equal(status.chunkCount, 3)
  assert.equal(status.lastError, null)
})
