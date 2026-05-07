const test = require('node:test')
const assert = require('node:assert/strict')

const {
  HYBRID_RRF_C,
  HYBRID_OVERFETCH,
  rrfFuse,
} = require('./hybridRetriever')

function cand(chunkId, distance = 0.5, extra = {}) {
  return {
    rank: 1,
    distance,
    displaySimilarity: distance == null ? null : 1 - distance,
    pageContent: chunkId,
    metadata: { chunkId, noteId: 'n', headingPath: [], blockType: 'paragraph', contentHash: chunkId },
    ...extra,
  }
}

test('exports HYBRID_RRF_C=60 and HYBRID_OVERFETCH=20', () => {
  assert.equal(HYBRID_RRF_C, 60)
  assert.equal(HYBRID_OVERFETCH, 20)
})

test('non-overlapping lists merge with rrf score = 1/(c+rank)', () => {
  const fused = rrfFuse(
    [[cand('a', 0.1), cand('b', 0.2)], [cand('c', null), cand('d', null)]],
    { c: 60, k: 4 },
  )
  assert.equal(fused.length, 4)
  assert.ok(fused[0].rrfScore > fused[3].rrfScore)
  assert.equal(fused[0].sourceRanks.vector === 1 || fused[0].sourceRanks.keyword === 1, true)
})

test('overlapping ids sum scores so the union candidate ranks first', () => {
  const fused = rrfFuse(
    [
      [cand('a', 0.1), cand('b', 0.2), cand('c', 0.3)],
      [cand('c', null), cand('a', null)],
    ],
    { c: 60, k: 3 },
  )
  // a is rank 1 in vector + rank 2 in keyword: 1/61 + 1/62 ≈ 0.0325
  // c is rank 3 in vector + rank 1 in keyword: 1/63 + 1/61 ≈ 0.0323
  // b is rank 2 in vector only: 1/62 ≈ 0.0161
  assert.equal(fused[0].metadata.chunkId, 'a')
  assert.equal(fused[1].metadata.chunkId, 'c')
  assert.equal(fused[2].metadata.chunkId, 'b')
  assert.equal(fused[0].sourceRanks.vector, 1)
  assert.equal(fused[0].sourceRanks.keyword, 2)
})

test('tie-break uses smaller known distance when scores match', () => {
  // Cross ranks so a is rank1 in vector + rank2 in keyword (1/61+1/62)
  // and b is rank2 in vector + rank1 in keyword (1/62+1/61) → equal scores
  const fused = rrfFuse(
    [[cand('a', 0.5), cand('b', 0.1)], [cand('b', null), cand('a', null)]],
    { c: 60, k: 2 },
  )
  // Tie-break: smaller distance wins → b(0.1) before a(0.5)
  assert.equal(fused[0].metadata.chunkId, 'b')
  assert.equal(fused[1].metadata.chunkId, 'a')
})

test('tie-break preserves insertion order when both candidates lack distance', () => {
  const fused = rrfFuse(
    [[], [cand('x', null), cand('y', null)]],
    { c: 60, k: 2 },
  )
  assert.equal(fused[0].metadata.chunkId, 'x')
  assert.equal(fused[1].metadata.chunkId, 'y')
})

test('slices to k', () => {
  const list = []
  for (let i = 0; i < 25; i++) list.push(cand(`x${i}`, i / 100))
  const fused = rrfFuse([list, []], { c: 60, k: 5 })
  assert.equal(fused.length, 5)
})

test('fused candidates carry rrfScore and sourceRanks', () => {
  const fused = rrfFuse([[cand('a', 0.1)], [cand('a', null)]], { c: 60, k: 1 })
  assert.equal(typeof fused[0].rrfScore, 'number')
  assert.deepEqual(fused[0].sourceRanks, { vector: 1, keyword: 1 })
  assert.equal(fused[0].rank, 1)
})
