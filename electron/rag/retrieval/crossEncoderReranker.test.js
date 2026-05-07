const test = require('node:test')
const assert = require('node:assert/strict')

const { createCrossEncoderStrategy } = require('./crossEncoderReranker')

function candidate(chunkId, pageContent, rank = 1) {
  return {
    rank,
    pageContent,
    rrfScore: 0.02,
    distance: 0.3,
    displaySimilarity: 0.7,
    sourceRanks: { vector: rank, keyword: null },
    metadata: { noteId: 'note-1', chunkId, headingPath: [], blockType: 'paragraph' },
  }
}

test('createCrossEncoderStrategy returns a strategy with name "cross-encoder"', () => {
  const strategy = createCrossEncoderStrategy({ scoreFn: async () => 0 })
  assert.equal(strategy.name, 'cross-encoder')
  assert.equal(typeof strategy.rerank, 'function')
})

test('createCrossEncoderStrategy throws if scoreFn missing', () => {
  assert.throws(() => createCrossEncoderStrategy({}), /scoreFn/)
})

test('cross-encoder strategy reorders candidates by scoreFn descending', async () => {
  const scores = new Map([
    ['a', 0.1],
    ['b', 0.9],
    ['c', 0.5],
  ])
  const strategy = createCrossEncoderStrategy({
    async scoreFn({ query, passage }) {
      assert.equal(query, 'q')
      const id = passage.split(':')[0]
      return scores.get(id) ?? 0
    },
  })
  const out = await strategy.rerank({
    query: 'q',
    candidates: [
      candidate('a', 'a:alpha'),
      candidate('b', 'b:beta'),
      candidate('c', 'c:gamma'),
    ],
    k: 3,
  })
  assert.deepEqual(out.map((c) => c.metadata.chunkId), ['b', 'c', 'a'])
  assert.equal(out[0].rerank.score, 0.9)
  assert.equal(out[0].rerank.signals.crossEncoderScore, 0.9)
})

test('cross-encoder strategy preserves original rank in rerank.originalRank', async () => {
  const strategy = createCrossEncoderStrategy({ scoreFn: async () => 0.5 })
  const out = await strategy.rerank({
    query: 'q',
    candidates: [candidate('a', 'a', 7), candidate('b', 'b', 3)],
    k: 2,
  })
  assert.equal(out.find((c) => c.metadata.chunkId === 'a').rerank.originalRank, 7)
  assert.equal(out.find((c) => c.metadata.chunkId === 'b').rerank.originalRank, 3)
})

test('cross-encoder strategy slices to k', async () => {
  const strategy = createCrossEncoderStrategy({ scoreFn: async () => Math.random() })
  const out = await strategy.rerank({
    query: 'q',
    candidates: [candidate('a', 'a'), candidate('b', 'b'), candidate('c', 'c')],
    k: 2,
  })
  assert.equal(out.length, 2)
})

test('cross-encoder strategy coerces non-finite scores to 0', async () => {
  const strategy = createCrossEncoderStrategy({
    async scoreFn({ passage }) {
      if (passage.includes('a')) return Number.NaN
      if (passage.includes('b')) return 0.5
      return 0.1
    },
  })
  const out = await strategy.rerank({
    query: 'q',
    candidates: [candidate('a', 'a'), candidate('b', 'b'), candidate('c', 'c')],
    k: 3,
  })
  assert.equal(out[0].metadata.chunkId, 'b')
  assert.equal(out[2].metadata.chunkId, 'a')
  assert.equal(out[2].rerank.score, 0)
})
