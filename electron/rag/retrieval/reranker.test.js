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
} = {}) {
  return {
    rank,
    pageContent,
    rrfScore,
    displaySimilarity,
    distance: displaySimilarity == null ? null : 1 - displaySimilarity,
    sourceRanks: { vector: rank, keyword: null },
    metadata: {
      noteId: 'note-1',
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
