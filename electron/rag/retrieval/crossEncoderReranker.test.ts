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
  const strategy = createCrossEncoderStrategy({ scoreFn: async () => [] })
  assert.equal(strategy.name, 'cross-encoder')
  assert.equal(typeof strategy.rerank, 'function')
})

test('createCrossEncoderStrategy throws if scoreFn missing', () => {
  assert.throws(() => createCrossEncoderStrategy({}), /scoreFn/)
})

test('cross-encoder strategy reorders candidates by scoreFn descending', async () => {
  const scoreMap = new Map([
    ['a', 0.1],
    ['b', 0.9],
    ['c', 0.5],
  ])
  // 调用一次，接收 passages 数组，返回 scores 数组
  let callCount = 0
  const strategy = createCrossEncoderStrategy({
    async scoreFn({ query, passages }) {
      assert.equal(query, 'q')
      callCount += 1
      return passages.map((p) => {
        const id = p.split(':')[0]
        return scoreMap.get(id) ?? 0
      })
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
  assert.equal(callCount, 1)
  assert.deepEqual(out.map((c) => c.metadata.chunkId), ['b', 'c', 'a'])
  assert.equal(out[0].rerank.score, 0.9)
  assert.equal(out[0].rerank.signals.crossEncoderScore, 0.9)
  assert.equal(out[0].rerank.signals.crossEncoderScoreAvailable, 1)
})

test('cross-encoder strategy preserves original rank in rerank.originalRank', async () => {
  const strategy = createCrossEncoderStrategy({
    async scoreFn({ passages }) {
      return passages.map(() => 0.5)
    },
  })
  const out = await strategy.rerank({
    query: 'q',
    candidates: [candidate('a', 'a', 7), candidate('b', 'b', 3)],
    k: 2,
  })
  assert.equal(out.find((c) => c.metadata.chunkId === 'a').rerank.originalRank, 7)
  assert.equal(out.find((c) => c.metadata.chunkId === 'b').rerank.originalRank, 3)
})

test('cross-encoder strategy slices to k', async () => {
  const strategy = createCrossEncoderStrategy({
    async scoreFn({ passages }) {
      return passages.map(() => Math.random())
    },
  })
  const out = await strategy.rerank({
    query: 'q',
    candidates: [candidate('a', 'a'), candidate('b', 'b'), candidate('c', 'c')],
    k: 2,
  })
  assert.equal(out.length, 2)
})

test('cross-encoder strategy coerces non-finite scores to 0', async () => {
  const strategy = createCrossEncoderStrategy({
    async scoreFn({ passages }) {
      return passages.map((p) => {
        if (p.includes('a')) return Number.NaN
        if (p.includes('b')) return 0.5
        return 0.1
      })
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
  assert.equal(out[2].rerank.signals.crossEncoderScoreAvailable, 0)
})

test('scoreFn 只被调用一次（批量调用验证）', async () => {
  let callCount = 0
  const strategy = createCrossEncoderStrategy({
    async scoreFn({ passages }) {
      callCount += 1
      return passages.map((_, i) => i * 0.1)
    },
  })
  await strategy.rerank({
    query: 'q',
    candidates: [candidate('a', 'a'), candidate('b', 'b'), candidate('c', 'c')],
    k: 3,
  })
  assert.equal(callCount, 1)
})

test('cross-encoder strategy skips scoreFn for empty candidates', async () => {
  let callCount = 0
  const strategy = createCrossEncoderStrategy({
    async scoreFn() {
      callCount += 1
      return []
    },
  })
  const out = await strategy.rerank({ query: 'q', candidates: [], k: 3 })
  assert.deepEqual(out, [])
  assert.equal(callCount, 0)
})
