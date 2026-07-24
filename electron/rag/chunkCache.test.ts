const test = require('node:test')
const assert = require('node:assert/strict')

const {
  buildChangedChunkDeleteWhere,
  buildStaleChunkDeleteWhere,
  buildChunkIdsInWhere,
  readRowsForNote,
  splitCachedDocuments,
} = require('./chunkCache')

function makeDoc(contentHash, metadata = {}) {
  const chunkIndex = metadata.chunkIndex ?? 0
  const noteId = metadata.noteId ?? 'note-1'
  const chunkId = metadata.chunkId ?? `${noteId}:${String(chunkIndex).padStart(4, '0')}:${contentHash}`
  return {
    pageContent: metadata.pageContent ?? `body-${contentHash}`,
    metadata: {
      noteId,
      source: metadata.source ?? 'note',
      headingPath: metadata.headingPath ?? [],
      blockType: metadata.blockType ?? 'paragraph',
      tokenEstimate: 1,
      timestamp: 1,
      ...metadata,
      contentHash,
      chunkId,
      chunkIndex,
    },
  }
}

function makeRow({
  chunkid,
  contenthash,
  source = 'note',
  chunkindex = 0,
  headingpath = [],
  blocktype = 'paragraph',
  vector = [0.1, 0.2],
  noteid = 'note-1',
} = {}) {
  return {
    chunkid,
    contenthash,
    source,
    chunkindex,
    headingpath,
    blocktype,
    vector,
    noteid,
    text: `body-${contenthash}`,
  }
}

test('splitCachedDocuments returns full cache hit when chunkId and metadata match', () => {
  const docs = [makeDoc('a', { chunkIndex: 0 }), makeDoc('b', { chunkIndex: 1 })]
  const result = splitCachedDocuments(docs, [
    makeRow({ chunkid: docs[0].metadata.chunkId, contenthash: 'a', chunkindex: 0 }),
    makeRow({ chunkid: docs[1].metadata.chunkId, contenthash: 'b', chunkindex: 1 }),
  ])

  assert.equal(result.cachedDocs.length, 2)
  assert.equal(result.changedDocs.length, 0)
  assert.equal(result.metadataChangedDocs.length, 0)
  assert.deepEqual(result.staleChunkIds, [])
})

test('splitCachedDocuments returns partial cache hit by chunkId', () => {
  const docs = [
    makeDoc('a', { chunkIndex: 0 }),
    makeDoc('b', { chunkIndex: 1 }),
    makeDoc('c', { chunkIndex: 2 }),
  ]
  const result = splitCachedDocuments(docs, [
    makeRow({ chunkid: docs[1].metadata.chunkId, contenthash: 'b', chunkindex: 1 }),
  ])

  assert.deepEqual(result.cachedDocs.map((doc) => doc.metadata.contentHash), ['b'])
  assert.deepEqual(result.changedDocs.map((doc) => doc.metadata.contentHash), ['a', 'c'])
})

test('splitCachedDocuments treats changed source metadata as reuse-with-vector when hash matches', () => {
  const docs = [makeDoc('a', { source: 'Updated Note Title', chunkIndex: 0 })]
  const existing = makeRow({
    chunkid: docs[0].metadata.chunkId,
    contenthash: 'a',
    source: 'note',
    chunkindex: 0,
  })
  const result = splitCachedDocuments(docs, [existing])

  assert.equal(result.cachedDocs.length, 0)
  assert.deepEqual(result.changedDocs, [])
  assert.equal(result.metadataChangedDocs.length, 1)
  assert.equal(result.metadataChangedDocs[0].existingRow.source, 'note')
  assert.deepEqual(result.replaceChunkIds, [docs[0].metadata.chunkId])
})

test('splitCachedDocuments reuses vector by content hash when chunk moves (chunkIndex shift)', () => {
  // Insert at head: old body hash-a was index 0, now index 1 with new chunkId.
  const moved = makeDoc('a', { chunkIndex: 1, noteId: 'note-1' })
  const inserted = makeDoc('new', { chunkIndex: 0, noteId: 'note-1' })
  const oldRow = makeRow({
    chunkid: 'note-1:0000:a',
    contenthash: 'a',
    chunkindex: 0,
    vector: [9, 9],
  })

  const result = splitCachedDocuments([inserted, moved], [oldRow])

  assert.equal(result.changedDocs.map((d) => d.metadata.contentHash).join(','), 'new')
  assert.equal(result.metadataChangedDocs.length, 1)
  assert.equal(result.metadataChangedDocs[0].doc.metadata.chunkId, moved.metadata.chunkId)
  assert.equal(result.metadataChangedDocs[0].existingRow.vector[0], 9)
  assert.deepEqual(result.staleChunkIds, ['note-1:0000:a'])
  assert.equal(result.cachedDocs.length, 0)
})

test('splitCachedDocuments keeps two identical-body chunks as separate rows', () => {
  const docs = [
    makeDoc('same', { chunkIndex: 0, pageContent: 'dup body' }),
    makeDoc('same', { chunkIndex: 1, pageContent: 'dup body' }),
  ]
  const existing = [
    makeRow({ chunkid: docs[0].metadata.chunkId, contenthash: 'same', chunkindex: 0, vector: [1, 0] }),
    makeRow({ chunkid: docs[1].metadata.chunkId, contenthash: 'same', chunkindex: 1, vector: [0, 1] }),
  ]
  const result = splitCachedDocuments(docs, existing)
  assert.equal(result.cachedDocs.length, 2)
  assert.equal(result.changedDocs.length, 0)
  assert.equal(result.metadataChangedDocs.length, 0)
})

test('splitCachedDocuments does not collapse two new identical-body chunks into one embed skip', () => {
  // No existing rows: both need embedding (cannot share a single nonexistent vector).
  const docs = [
    makeDoc('same', { chunkIndex: 0 }),
    makeDoc('same', { chunkIndex: 1 }),
  ]
  const result = splitCachedDocuments(docs, [])
  assert.equal(result.changedDocs.length, 2)
  assert.equal(result.metadataChangedDocs.length, 0)
})

test('splitCachedDocuments returns empty cache hit', () => {
  const docs = [makeDoc('a')]
  const result = splitCachedDocuments(docs, [])

  assert.equal(result.cachedDocs.length, 0)
  assert.equal(result.changedDocs.length, 1)
})

test('buildStaleChunkDeleteWhere / buildChunkIdsInWhere target note rows by chunkId', () => {
  const { escapeSqlString } = require('./chunkCache')
  assert.equal(escapeSqlString("b'"), "b''")
  assert.equal(
    buildStaleChunkDeleteWhere('note-1', new Set(['a', "b'"])),
    "noteid = 'note-1' AND chunkid IN ('a', 'b''')",
  )
  assert.equal(
    buildChunkIdsInWhere('note-1', ['c1', 'c2']),
    "noteid = 'note-1' AND chunkid IN ('c1', 'c2')",
  )
  assert.throws(() => buildChunkIdsInWhere("note-'1", ['a']), /unsupported characters/)
})

test('buildChangedChunkDeleteWhere targets same-note rows by chunkId list', () => {
  const where = buildChangedChunkDeleteWhere('note-1', new Set(['a', "b'"]))
  assert.equal(where, "noteid = 'note-1' AND chunkid IN ('a', 'b''')")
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
    ['where', "noteid = 'note-1'"],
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
    ['where', "noteid = 'note-1'"],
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
