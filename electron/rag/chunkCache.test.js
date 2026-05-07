const test = require('node:test')
const assert = require('node:assert/strict')

const { buildStaleChunkDeleteWhere, splitCachedDocuments } = require('./chunkCache')

function makeDoc(contentHash) {
  return { metadata: { contentHash } }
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
