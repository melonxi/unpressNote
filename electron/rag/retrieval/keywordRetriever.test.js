const test = require('node:test')
const assert = require('node:assert/strict')

const { buildKeywordIndex } = require('./keywordRetriever')

function makeRow(overrides = {}) {
  return {
    text: '当前项目用 Ollama bge-m3 接入',
    noteid: 'note-1',
    source: 'note',
    timestamp: 0,
    chunkindex: 0,
    chunkid: 'note-1:0001:abcd',
    headingpath: ['Project', 'RAG'],
    blocktype: 'paragraph',
    tokenestimate: 10,
    contenthash: 'abcd',
    ...overrides,
  }
}

function makeStubTable(rows) {
  return {
    async toArray() { return rows },
  }
}

test('builds an index with one entry per chunk', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'a', text: 'Ollama bge-m3' }),
    makeRow({ chunkid: 'b', text: '另一个 笔记 关于 LanceDB' }),
  ])
  const ki = await buildKeywordIndex({ table })
  assert.equal(ki.chunkCount, 2)
  assert.equal(ki.idToRow.size, 2)
  assert.ok(ki.idToRow.has('a'))
  assert.ok(ki.idToRow.has('b'))
  assert.equal(typeof ki.builtAtMs, 'number')
})

test('skips rows missing chunkid', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'a' }),
    makeRow({ chunkid: undefined }),
    makeRow({ chunkid: '' }),
  ])
  const ki = await buildKeywordIndex({ table })
  assert.equal(ki.chunkCount, 1)
  assert.equal(ki.idToRow.size, 1)
  assert.ok(ki.idToRow.has('a'))
})

test('keeps idToRow entry for empty-text rows but does not index them', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'with', text: '内容' }),
    makeRow({ chunkid: 'empty', text: '   ' }),
  ])
  const ki = await buildKeywordIndex({ table })
  assert.equal(ki.idToRow.size, 2)
})

test('propagates table errors', async () => {
  const table = { async toArray() { throw new Error('lancedb fail') } }
  await assert.rejects(() => buildKeywordIndex({ table }), /lancedb fail/)
})
