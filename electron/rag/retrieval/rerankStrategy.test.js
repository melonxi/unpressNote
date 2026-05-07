const test = require('node:test')
const assert = require('node:assert/strict')

const {
  createHeuristicStrategy,
  applyRerankStrategy,
} = require('./rerankStrategy')

function candidate(chunkId, { rank = 1, pageContent = '', rrfScore = 0.02 } = {}) {
  return {
    rank,
    pageContent,
    rrfScore,
    distance: 0.3,
    displaySimilarity: 0.7,
    sourceRanks: { vector: rank, keyword: null },
    metadata: { noteId: 'note-1', chunkId, headingPath: [], blockType: 'paragraph' },
  }
}

test('createHeuristicStrategy returns a strategy object with name and rerank()', () => {
  const strategy = createHeuristicStrategy()
  assert.equal(strategy.name, 'heuristic')
  assert.equal(typeof strategy.rerank, 'function')
})

test('applyRerankStrategy delegates to the strategy and forwards k', async () => {
  const calls = []
  const strategy = {
    name: 'mock',
    async rerank({ query, candidates, k }) {
      calls.push({ query, count: candidates.length, k })
      return candidates.slice(0, k).map((c, i) => ({ ...c, rank: i + 1, rerank: { score: 1, signals: {} } }))
    },
  }
  const out = await applyRerankStrategy({
    strategy,
    query: 'q',
    candidates: [candidate('a'), candidate('b'), candidate('c')],
    k: 2,
  })
  assert.equal(calls[0].count, 3)
  assert.equal(calls[0].k, 2)
  assert.equal(out.length, 2)
  assert.equal(out[0].metadata.chunkId, 'a')
})

test('heuristic strategy keeps current reranker behaviour byte-identical', async () => {
  const strategy = createHeuristicStrategy()
  const out = await applyRerankStrategy({
    strategy,
    query: 'citation 减少幻觉',
    candidates: [
      candidate('generic', { rank: 1, rrfScore: 0.04, pageContent: 'cache 重建' }),
      candidate('citation', { rank: 2, rrfScore: 0.02, pageContent: 'citation 减少幻觉' }),
    ],
    k: 2,
  })
  assert.equal(out[0].metadata.chunkId, 'citation')
  assert.equal(out[0].rerank.originalRank, 2)
})

test('applyRerankStrategy throws when strategy is missing rerank()', async () => {
  await assert.rejects(
    () => applyRerankStrategy({ strategy: { name: 'broken' }, query: 'q', candidates: [], k: 1 }),
    /missing a rerank/,
  )
})
