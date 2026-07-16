const test = require('node:test')
const assert = require('node:assert/strict')

const {
  buildChangedChunkDeleteWhere,
  buildStaleChunkDeleteWhere,
  readRowsForNote,
  splitCachedDocuments,
} = require('./chunkCache')

function makeDoc(contentHash, metadata = {}) {
  return { metadata: { contentHash, ...metadata } }
}

test('splitCachedDocuments returns full cache hit', () => {
  const docs = [makeDoc('a'), makeDoc('b')]
  const result = splitCachedDocuments(docs, [{ contenthash: 'a' }, { contenthash: 'b' }])

  assert.equal(result.cachedDocs.length, 2)
  assert.equal(result.changedDocs.length, 0)
})

test('splitCachedDocuments returns partial cache hit', () => {
  const docs = [makeDoc('a'), makeDoc('b'), makeDoc('c')]
  const result = splitCachedDocuments(docs, [{ contenthash: 'b' }])

  assert.deepEqual(result.cachedDocs.map((doc) => doc.metadata.contentHash), ['b'])
  assert.deepEqual(result.changedDocs.map((doc) => doc.metadata.contentHash), ['a', 'c'])
})

test('splitCachedDocuments treats changed source metadata as changed even with same content hash', () => {
  const docs = [makeDoc('a', { source: 'Updated Note Title' })]
  const result = splitCachedDocuments(docs, [{ contenthash: 'a', source: 'note' }])

  assert.equal(result.cachedDocs.length, 0)
  assert.deepEqual(result.changedDocs, [])
  assert.deepEqual(result.metadataChangedDocs.map((entry) => entry.doc.metadata.contentHash), ['a'])
  assert.equal(result.metadataChangedDocs[0].existingRow.source, 'note')
})

test('splitCachedDocuments returns empty cache hit', () => {
  const docs = [makeDoc('a')]
  const result = splitCachedDocuments(docs, [])

  assert.equal(result.cachedDocs.length, 0)
  assert.equal(result.changedDocs.length, 1)
})

test('buildStaleChunkDeleteWhere targets note rows outside incoming hashes', () => {
  const where = buildStaleChunkDeleteWhere("note-'1", new Set(['a', "b'"]))
  assert.equal(where, "noteid = 'note-''1' AND contenthash NOT IN ('a', 'b''')")
})

test('buildChangedChunkDeleteWhere targets same-note rows with changed hashes', () => {
  const where = buildChangedChunkDeleteWhere("note-'1", new Set(['a', "b'"]))
  assert.equal(where, "noteid = 'note-''1' AND contenthash IN ('a', 'b''')")
})

test('readRowsForNote prefers DB-side note filter over full-table scan', async () => {
  const calls = []
  const rows = [{ noteid: 'note-1', chunkid: 'a' }]
  const chain = {
    where(expr) {
      calls.push(['where', expr])
      return chain
    },
    limit(value) {
      calls.push(['limit', value])
      return chain
    },
    async toArray() {
      calls.push(['toArray'])
      return rows
    },
  }
  const table = {
    query() {
      calls.push(['query'])
      return chain
    },
    async countRows() {
      calls.push(['countRows'])
      return 999
    },
  }

  const result = await readRowsForNote(table, 'note-1')

  assert.deepEqual(result, rows)
  assert.deepEqual(calls, [
    ['query'],
    ['where', 'noteid = "note-1"'],
    ['toArray'],
  ])
})

test('readRowsForNoteFiltered uses DB-side where and no full-table limit', async () => {
  const calls = []
  const rows = [
    { noteid: 'note-1', chunkid: 'a' },
    { noteid: 'note-1', chunkid: 'b' },
  ]
  const chain = {
    where(expr) {
      calls.push(['where', expr])
      return chain
    },
    limit(value) {
      calls.push(['limit', value])
      return chain
    },
    async toArray() {
      calls.push(['toArray'])
      return rows
    },
  }
  const table = {
    query() {
      calls.push(['query'])
      return chain
    },
    async countRows() {
      calls.push(['countRows'])
      return 999
    },
  }

  const { readRowsForNoteFiltered } = require('./chunkCache')
  const result = await readRowsForNoteFiltered(table, 'note-1')

  assert.deepEqual(result, rows)
  assert.deepEqual(calls, [
    ['query'],
    ['where', 'noteid = "note-1"'],
    ['toArray'],
  ])
})

test('readRowsForNoteFiltered rejects unsafe noteId before querying', async () => {
  const { readRowsForNoteFiltered } = require('./chunkCache')
  const table = {
    query() {
      throw new Error('query should not run')
    },
  }

  await assert.rejects(
    () => readRowsForNoteFiltered(table, 'bad"id'),
    /unsupported characters/,
  )
})
