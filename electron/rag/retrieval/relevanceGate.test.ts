const test = require('node:test')
const assert = require('node:assert/strict')

const {
  DEFAULT_CROSS_ENCODER_RELEVANCE_MIN_SCORE,
  applyRelevanceGate,
  resolveCrossEncoderRelevanceMinScore,
} = require('./relevanceGate')

function candidate(id, score, available = true) {
  return {
    pageContent: id,
    metadata: { noteId: 'n1', chunkId: id },
    rerank: {
      originalRank: 1,
      score,
      signals: { crossEncoderScore: score, crossEncoderScoreAvailable: available ? 1 : 0 },
    },
  }
}

test('cross-encoder relevance gate accepts only candidates at or above threshold', () => {
  const result = applyRelevanceGate({
    candidates: [candidate('high', 0.8), candidate('edge', 0), candidate('low', -0.1)],
    strategyName: 'cross-encoder',
    minScore: 0,
  })

  assert.deepEqual(result.accepted.map((item) => item.metadata.chunkId), ['high', 'edge'])
  assert.deepEqual(result.rejected.map((item) => item.candidate.metadata.chunkId), ['low'])
  assert.equal(result.rejected[0].reason, 'below_threshold')
  assert.deepEqual(result.trace, {
    enabled: true,
    strategy: 'cross-encoder',
    threshold: 0,
    inputCount: 3,
    acceptedCount: 2,
    rejectedCount: 1,
    reasonCounts: { below_threshold: 1 },
  })
})

test('relevance gate fails closed when semantic scores are unavailable', () => {
  const result = applyRelevanceGate({
    candidates: [candidate('missing', 0, false)],
    strategyName: 'cross-encoder',
  })
  assert.equal(result.accepted.length, 0)
  assert.equal(result.rejected[0].reason, 'score_unavailable')
})

test('relevance gate fails closed for a non semantic rerank strategy', () => {
  const result = applyRelevanceGate({
    candidates: [candidate('heuristic', 9)],
    strategyName: 'heuristic',
  })
  assert.equal(result.accepted.length, 0)
  assert.equal(result.rejected[0].reason, 'strategy_unsupported')
})

test('relevance threshold uses a finite override and rejects malformed configuration', () => {
  assert.equal(DEFAULT_CROSS_ENCODER_RELEVANCE_MIN_SCORE, 0)
  assert.equal(resolveCrossEncoderRelevanceMinScore('-1.25'), -1.25)
  assert.equal(resolveCrossEncoderRelevanceMinScore('bad'), 0)
})
