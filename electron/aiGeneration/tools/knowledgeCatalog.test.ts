const test = require('node:test')
const assert = require('node:assert/strict')

const { normalizeCatalog } = require('./knowledgeCatalog')

test('catalog derives freshness from revisions and keeps corpus revision source-based', () => {
  const stale = normalizeCatalog([{
    id: 'n1',
    title: 'One',
    sourceRevision: '4',
    indexRevision: '3',
    freshnessStatus: 'fresh',
  }])
  const fresh = normalizeCatalog([{
    id: 'n1',
    title: 'One',
    sourceRevision: '4',
    indexRevision: '4',
    freshnessStatus: 'stale',
  }])

  assert.equal(stale.documents[0].freshnessStatus, 'stale')
  assert.equal(fresh.documents[0].freshnessStatus, 'fresh')
  assert.equal(stale.corpusRevision, fresh.corpusRevision)
})

test('catalog reports active synchronization before comparing revisions', () => {
  const catalog = normalizeCatalog([{
    id: 'n1',
    sourceRevision: '4',
    indexRevision: '4',
    syncStatus: 'indexing',
  }])

  assert.equal(catalog.documents[0].freshnessStatus, 'syncing')
})
