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
  const ki = await buildKeywordIndex({ table, includeSourceMetadata: true })
  assert.equal(ki.chunkCount, 2)
  assert.equal(ki.idToRow.size, 2)
  assert.ok(ki.idToRow.has('a'))
  assert.ok(ki.idToRow.has('b'))
  assert.equal(typeof ki.builtAtMs, 'number')
  assert.equal(ki.index.inverted, true)
  assert.ok(ki.bm25.invertedIndex instanceof Map)
})

test('keyword index stores slim rows without vector payloads', async () => {
  const table = makeStubTable([
    makeRow({
      chunkid: 'a',
      text: 'Ollama bge-m3',
      vector: new Array(64).fill(0.5),
    }),
  ])
  const ki = await buildKeywordIndex({ table })
  const stored = ki.idToRow.get('a')
  assert.equal(stored.text, 'Ollama bge-m3')
  assert.equal(Object.prototype.hasOwnProperty.call(stored, 'vector'), false)
})

test('skips rows missing chunkid', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'a' }),
    makeRow({ chunkid: undefined }),
    makeRow({ chunkid: '' }),
  ])
  const ki = await buildKeywordIndex({ table, includeSourceMetadata: true })
  assert.equal(ki.chunkCount, 1)
  assert.equal(ki.idToRow.size, 1)
  assert.ok(ki.idToRow.has('a'))
})

test('keeps idToRow entry for empty-text rows but does not index them', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'with', text: '内容' }),
    makeRow({ chunkid: 'empty', text: '   ' }),
  ])
  const ki = await buildKeywordIndex({ table, includeSourceMetadata: true })
  assert.equal(ki.idToRow.size, 2)
})

test('propagates table errors', async () => {
  const table = { async toArray() { throw new Error('lancedb fail') } }
  await assert.rejects(() => buildKeywordIndex({ table }), /lancedb fail/)
})

const { retrieveKeywordCandidates } = require('./keywordRetriever')

function makeNow(start = 1000) {
  let t = start
  return () => { const v = t; t += 1; return v }
}

test('keyword retrieval uses inverted index and does not require full scan', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'hit', text: 'specialterm appears here once' }),
    makeRow({ chunkid: 'miss', text: 'unrelated body content about databases' }),
  ])
  const ki = await buildKeywordIndex({ table })
  const postings = ki.bm25.invertedIndex.get('specialterm')
  assert.ok(postings.has('hit'))
  assert.equal(postings.has('miss'), false)

  const { candidates } = await retrieveKeywordCandidates({
    query: 'specialterm',
    k: 5,
    keywordIndex: ki,
    now: makeNow(),
  })
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].metadata.chunkId, 'hit')
})

test('document-side BM25 keeps term frequency multiplicity (no unique before TF)', async () => {
  const table = makeStubTable([
    makeRow({
      chunkid: 'repeat',
      headingpath: [],
      text: 'cache cache cache embedding embedding',
    }),
    makeRow({
      chunkid: 'once',
      headingpath: [],
      noteid: 'note-2',
      text: 'cache embedding',
    }),
  ])
  const ki = await buildKeywordIndex({ table })
  const repeatDoc = ki.bm25.documents.get('repeat')
  const onceDoc = ki.bm25.documents.get('once')
  assert.ok(repeatDoc)
  assert.ok(onceDoc)
  assert.equal(repeatDoc.termFrequency.get('cache'), 3)
  assert.equal(repeatDoc.termFrequency.get('embedding'), 2)
  assert.equal(onceDoc.termFrequency.get('cache'), 1)
  assert.equal(onceDoc.termFrequency.get('embedding'), 1)
  // Raw token stream length, not unique-token count.
  assert.equal(repeatDoc.length, 5)
  assert.equal(onceDoc.length, 2)

  const { candidates } = await retrieveKeywordCandidates({
    query: 'cache embedding',
    k: 5,
    keywordIndex: ki,
    now: makeNow(),
  })
  assert.equal(candidates[0].metadata.chunkId, 'repeat')
  assert.ok(candidates[0].keywordScore > candidates[1].keywordScore)
})

test('retrieves keyword candidates with distance:null and trace retriever:keyword', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'a', text: 'Ollama bge-m3 接入' }),
    makeRow({ chunkid: 'b', text: '另一个 笔记 关于 LanceDB', noteid: 'note-2' }),
    makeRow({ chunkid: 'c', text: '随便 内容' }),
  ])
  const ki = await buildKeywordIndex({ table, includeSourceMetadata: true })
  const { candidates, trace } = await retrieveKeywordCandidates({
    query: 'Ollama 接入',
    k: 5,
    keywordIndex: ki,
    now: makeNow(),
  })

  assert.ok(candidates.length >= 1)
  assert.equal(candidates[0].metadata.chunkId, 'a')
  assert.equal(candidates[0].distance, null)
  assert.equal(candidates[0].displaySimilarity, null)
  assert.equal(candidates[0].rank, 1)
  assert.equal(typeof candidates[0].pageContent, 'string')
  assert.equal(trace.retriever, 'keyword')
  assert.equal(trace.k, 5)
  assert.equal(typeof trace.timings.tokenizeMs, 'number')
  assert.equal(typeof trace.timings.searchMs, 'number')
  assert.equal(typeof trace.timings.totalMs, 'number')
  assert.equal(trace.tokenCount > 0, true)
})

test('retrieves partial BM25 matches for long natural-language queries', async () => {
  const table = makeStubTable([
    makeRow({
      chunkid: 'embedding',
      text: '# RAG embedding bge-m3\n\n当前项目的 RAG embedding 默认模型是 bge-m3，通过 Ollama /api/embed 接口接入。',
    }),
    makeRow({
      chunkid: 'noise',
      text: '# 其他内容\n\ncache-ui 主要解决重复计算和索引可见性问题。',
      noteid: 'note-2',
    }),
  ])
  const ki = await buildKeywordIndex({ table })
  const { candidates, trace } = await retrieveKeywordCandidates({
    query: '当前项目的 RAG embedding 用的是什么模型和接口？',
    k: 5,
    keywordIndex: ki,
    now: makeNow(),
  })

  assert.equal(candidates.length >= 1, true)
  assert.equal(candidates[0].metadata.chunkId, 'embedding')
  assert.equal(trace.tokenCount > 0, true)
})

test('retrieves keyword candidates from source title metadata when body misses the query', async () => {
  const table = makeStubTable([
    makeRow({
      chunkid: 'source-title',
      source: '02_Agent学习/LangChain/翻译器项目/09_意图分类.md',
      headingpath: ['Fallback'],
      text: '异常回退、超时回退和默认结果可以保证服务不中断。',
    }),
    makeRow({
      chunkid: 'noise',
      source: '02_Agent学习/LangChain/翻译器项目/01_python_basics.md',
      text: 'Python async await 基础语法。',
    }),
  ])
  const ki = await buildKeywordIndex({ table, includeSourceMetadata: true })
  const { candidates } = await retrieveKeywordCandidates({
    query: '意图分类怎么设计',
    k: 5,
    keywordIndex: ki,
    now: makeNow(),
  })

  assert.equal(candidates.length >= 1, true)
  assert.equal(candidates[0].metadata.chunkId, 'source-title')
})

test('returns empty candidates for empty query tokens', async () => {
  const table = makeStubTable([makeRow({ chunkid: 'a' })])
  const ki = await buildKeywordIndex({ table })
  const { candidates, trace } = await retrieveKeywordCandidates({
    query: '   ，。',
    k: 5,
    keywordIndex: ki,
    now: makeNow(),
  })
  assert.deepEqual(candidates, [])
  assert.equal(trace.tokenCount, 0)
})

test('post-filters by noteId when supplied', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'a', text: 'Ollama 接入', noteid: 'note-1' }),
    makeRow({ chunkid: 'b', text: 'Ollama 接入', noteid: 'note-2' }),
  ])
  const ki = await buildKeywordIndex({ table })
  const { candidates } = await retrieveKeywordCandidates({
    query: 'Ollama',
    k: 5,
    noteId: 'note-2',
    keywordIndex: ki,
    now: makeNow(),
  })
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].metadata.noteId, 'note-2')
})

test('filters by pathPrefix and applies maxPerNote before k truncation', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'a1', noteid: 'note-1', source: '[ObBase Eval] 01_项目/旅行Agent/a.md', text: 'Phase 3 brief candidate skeleton lock' }),
    makeRow({ chunkid: 'a2', noteid: 'note-1', source: '[ObBase Eval] 01_项目/旅行Agent/a.md', text: 'Phase 3 brief candidate skeleton lock' }),
    makeRow({ chunkid: 'b1', noteid: 'note-2', source: '[ObBase Eval] 01_项目/旅行Agent/b.md', text: 'Phase 3 brief candidate skeleton lock' }),
    makeRow({ chunkid: 'c1', noteid: 'note-3', source: '02_其他/c.md', text: 'Phase 3 brief candidate skeleton lock' }),
  ])
  const ki = await buildKeywordIndex({ table, includeSourceMetadata: true })
  const { candidates, trace } = await retrieveKeywordCandidates({
    query: 'Phase 3 brief candidate skeleton lock',
    k: 3,
    pathPrefix: '01_项目/旅行Agent/',
    maxPerNote: 1,
    keywordIndex: ki,
  })
  assert.deepEqual(candidates.map((item) => item.metadata.chunkId), ['a1', 'b1'])
  assert.equal(trace.pathPrefix, '01_项目/旅行Agent/')
  assert.equal(trace.maxPerNote, 1)
})

test('skips ids missing from idToRow and lists them in trace.staleIds', async () => {
  const table = makeStubTable([makeRow({ chunkid: 'a' }), makeRow({ chunkid: 'b' })])
  const ki = await buildKeywordIndex({ table })
  ki.idToRow.delete('a')
  const { candidates, trace } = await retrieveKeywordCandidates({
    query: 'Ollama',
    k: 5,
    keywordIndex: ki,
    now: makeNow(),
  })
  for (const c of candidates) {
    assert.notEqual(c.metadata.chunkId, 'a')
  }
  assert.ok(trace.staleIds.includes('a'))
})
