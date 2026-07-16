const test = require('node:test')
const assert = require('node:assert/strict')

const {
  rerankCandidates,
  composeRerankTrace,
} = require('./reranker')

function candidate(chunkId, {
  rank,
  pageContent,
  headingPath = [],
  rrfScore = 0.02,
  displaySimilarity = 0.7,
  noteId = 'note-1',
  source = 'note',
} = {}) {
  return {
    rank,
    pageContent,
    rrfScore,
    displaySimilarity,
    distance: displaySimilarity == null ? null : 1 - displaySimilarity,
    sourceRanks: { vector: rank, keyword: null },
    metadata: {
      noteId,
      source,
      chunkId,
      headingPath,
      blockType: 'paragraph',
      contentHash: chunkId,
    },
  }
}

test('rerankCandidates promotes exact content and heading matches over weaker RRF order', () => {
  const results = rerankCandidates({
    query: 'citation 为什么能减少幻觉',
    candidates: [
      candidate('generic', {
        rank: 1,
        rrfScore: 0.04,
        pageContent: 'cache 与重建 UI 能改善日常可用性。',
        headingPath: ['cache'],
      }),
      candidate('citation', {
        rank: 2,
        rrfScore: 0.02,
        pageContent: 'citation 的目标是让关键结论回指到具体 chunk，这样可以减少幻觉，也能让用户核验。',
        headingPath: ['citation 方案'],
      }),
    ],
    k: 2,
  })

  assert.equal(results[0].metadata.chunkId, 'citation')
  assert.equal(results[0].rerank.originalRank, 2)
  assert.equal(results[0].rank, 1)
  assert.ok(results[0].rerank.score > results[1].rerank.score)
  assert.ok(results[0].rerank.signals.headingOverlap > 0)
  assert.ok(results[0].rerank.signals.tokenOverlap > 0)
})

test('rerankCandidates promotes source title matches over weaker RRF order', () => {
  const results = rerankCandidates({
    query: '意图分类怎么设计',
    candidates: [
      candidate('generic', {
        rank: 1,
        rrfScore: 0.04,
        pageContent: 'Python async await 基础语法。',
        headingPath: ['Python Basics'],
      }),
      candidate('source-title', {
        rank: 2,
        rrfScore: 0.02,
        pageContent: '异常回退、超时回退和默认结果可以保证服务不中断。',
        headingPath: ['Fallback'],
        source: '02_Agent学习/LangChain/翻译器项目/09_意图分类.md',
      }),
    ],
    k: 2,
    useSourceOverlap: true,
  })

  assert.equal(results[0].metadata.chunkId, 'source-title')
  assert.equal(results[0].rerank.originalRank, 2)
  assert.ok(results[0].rerank.signals.sourceOverlap > 0)
})

test('rerankCandidates is stable when rerank scores tie', () => {
  const results = rerankCandidates({
    query: 'unrelated query',
    candidates: [
      candidate('a', { rank: 1, pageContent: 'alpha', rrfScore: 0.01, displaySimilarity: 0.1 }),
      candidate('b', { rank: 2, pageContent: 'beta', rrfScore: 0.01, displaySimilarity: 0.1 }),
    ],
    k: 2,
  })

  assert.deepEqual(results.map((c) => c.metadata.chunkId), ['a', 'b'])
})

test('rerankCandidates diversifies top results by note when alternatives exist', () => {
  const results = rerankCandidates({
    query: 'same query',
    candidates: [
      candidate('a1', { rank: 1, noteId: 'note-a', pageContent: 'same query exact', rrfScore: 0.05 }),
      candidate('a2', { rank: 2, noteId: 'note-a', pageContent: 'same query exact', rrfScore: 0.049 }),
      candidate('a3', { rank: 3, noteId: 'note-a', pageContent: 'same query exact', rrfScore: 0.048 }),
      candidate('b1', { rank: 4, noteId: 'note-b', pageContent: 'same query exact', rrfScore: 0.02 }),
      candidate('c1', { rank: 5, noteId: 'note-c', pageContent: 'same query exact', rrfScore: 0.019 }),
    ],
    k: 3,
    diversifyByNote: true,
  })

  assert.deepEqual(results.map((c) => c.metadata.chunkId), ['a1', 'b1', 'c1'])
  assert.deepEqual(results.map((c) => c.rank), [1, 2, 3])
})

test('rerankCandidates keeps rerank order by default', () => {
  const results = rerankCandidates({
    query: 'same query',
    candidates: [
      candidate('a1', { rank: 1, noteId: 'note-a', pageContent: 'same query exact', rrfScore: 0.05 }),
      candidate('a2', { rank: 2, noteId: 'note-a', pageContent: 'same query exact', rrfScore: 0.049 }),
      candidate('a3', { rank: 3, noteId: 'note-a', pageContent: 'same query exact', rrfScore: 0.048 }),
      candidate('b1', { rank: 4, noteId: 'note-b', pageContent: 'same query exact', rrfScore: 0.02 }),
    ],
    k: 3,
  })

  assert.deepEqual(results.map((c) => c.metadata.chunkId), ['a1', 'a2', 'a3'])
})

test('rerankCandidates can enable note diversity with an env flag for eval comparisons', () => {
  const oldValue = process.env.RAG_RERANK_DIVERSITY_ENABLE
  process.env.RAG_RERANK_DIVERSITY_ENABLE = '1'
  try {
    const results = rerankCandidates({
      query: 'same query',
      candidates: [
        candidate('a1', { rank: 1, noteId: 'note-a', pageContent: 'same query exact', rrfScore: 0.05 }),
        candidate('a2', { rank: 2, noteId: 'note-a', pageContent: 'same query exact', rrfScore: 0.049 }),
        candidate('a3', { rank: 3, noteId: 'note-a', pageContent: 'same query exact', rrfScore: 0.048 }),
        candidate('b1', { rank: 4, noteId: 'note-b', pageContent: 'same query exact', rrfScore: 0.02 }),
      ],
      k: 3,
    })

    assert.deepEqual(results.map((c) => c.metadata.chunkId), ['a1', 'b1', 'a2'])
  } finally {
    if (oldValue == null) delete process.env.RAG_RERANK_DIVERSITY_ENABLE
    else process.env.RAG_RERANK_DIVERSITY_ENABLE = oldValue
  }
})

test('composeRerankTrace records before and after ranks with scoring signals', () => {
  const candidates = rerankCandidates({
    query: 'citation 幻觉',
    candidates: [
      candidate('generic', { rank: 1, pageContent: 'cache 重建', rrfScore: 0.04 }),
      candidate('citation', {
        rank: 2,
        pageContent: 'citation 可以减少幻觉',
        headingPath: ['citation'],
        rrfScore: 0.02,
      }),
    ],
    k: 2,
  })
  const trace = composeRerankTrace({
    query: 'citation 幻觉',
    k: 2,
    inputCount: 2,
    rerankedCandidates: candidates,
    rerankMs: 3,
  })

  assert.equal(trace.retriever, 'hybrid-rerank')
  assert.equal(trace.rerank.inputCount, 2)
  assert.equal(trace.rerank.outputCount, 2)
  assert.equal(trace.timings.rerankMs, 3)
  assert.equal(trace.candidates[0].rank, 1)
  assert.equal(trace.candidates[0].originalRank, 2)
  assert.equal(trace.candidates[0].chunkId, 'citation')
  assert.equal(typeof trace.candidates[0].rerankScore, 'number')
  assert.equal(typeof trace.candidates[0].rerankSignals.tokenOverlap, 'number')
})
