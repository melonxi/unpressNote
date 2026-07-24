const test = require('node:test')
const assert = require('node:assert/strict')

const {
  THRESHOLD_BUNDLE_VERSION,
  READINESS_THRESHOLDS,
  STRATEGY_SCORE_THRESHOLDS,
  normalizeStrategyName,
  inferStrategyFromTrace,
  resolveReadinessThresholds,
  buildReadinessConfigFingerprint,
  describeThresholdRecalibrationNeed,
  calibrationFingerprintEnvKey,
  checkReadinessCalibration,
} = require('./readinessThresholds')

test('normalizeStrategyName maps cross-encoder retriever names', () => {
  assert.equal(normalizeStrategyName('heuristic'), 'heuristic')
  assert.equal(normalizeStrategyName('multi-query'), 'heuristic')
  assert.equal(normalizeStrategyName('hybrid-cross-encoder'), 'cross-encoder')
  assert.equal(normalizeStrategyName('multi-query-cross-encoder'), 'cross-encoder')
})

test('checkReadinessCalibration invalidates a changed adopted fingerprint', () => {
  const fingerprint = { hash: 'actual-hash' }
  const key = calibrationFingerprintEnvKey('cross-encoder')
  const status = checkReadinessCalibration({
    strategy: 'cross-encoder',
    fingerprint,
    env: { [key]: 'adopted-hash' },
  })
  assert.equal(status.tracked, true)
  assert.equal(status.valid, false)
  assert.equal(status.actualHash, 'actual-hash')
})

test('inferStrategyFromTrace uses retriever field', () => {
  assert.equal(inferStrategyFromTrace({ retriever: 'hybrid-rerank' }), 'heuristic')
  assert.equal(inferStrategyFromTrace({ retriever: 'hybrid-cross-encoder' }), 'cross-encoder')
  assert.equal(inferStrategyFromTrace(null), 'heuristic')
})

test('resolveReadinessThresholds returns distinct score gates per strategy', () => {
  const heuristic = resolveReadinessThresholds({ strategy: 'heuristic' })
  const cross = resolveReadinessThresholds({ strategy: 'cross-encoder' })
  assert.equal(heuristic.CONFIDENT_SCORE_THRESHOLD, STRATEGY_SCORE_THRESHOLDS.heuristic.CONFIDENT_SCORE_THRESHOLD)
  assert.equal(cross.CONFIDENT_SCORE_THRESHOLD, STRATEGY_SCORE_THRESHOLDS['cross-encoder'].CONFIDENT_SCORE_THRESHOLD)
  assert.notEqual(heuristic.CONFIDENT_SCORE_THRESHOLD, cross.CONFIDENT_SCORE_THRESHOLD)
  assert.equal(heuristic.MIN_EVIDENCE_COUNT, cross.MIN_EVIDENCE_COUNT)
  assert.equal(READINESS_THRESHOLDS.CONFIDENT_SCORE_THRESHOLD, heuristic.CONFIDENT_SCORE_THRESHOLD)
})

test('cross-encoder confident gate does not reuse heuristic score scale', () => {
  const cross = resolveReadinessThresholds({ strategy: 'cross-encoder' })
  // A typical CE logit near 0 should be eligible for confident path on score alone.
  assert.ok(cross.CONFIDENT_SCORE_THRESHOLD <= 0)
  assert.ok(cross.LOW_SCORE_THRESHOLD < cross.CONFIDENT_SCORE_THRESHOLD)
  // CE has no heuristic lexical signals — term gate must not block (threshold 0).
  assert.equal(cross.CONFIDENT_TERM_SIGNAL_THRESHOLD, 0)
})

test('buildReadinessConfigFingerprint is stable for same inputs and changes with weights', () => {
  const a = buildReadinessConfigFingerprint({
    strategy: 'heuristic',
    models: { embedModel: 'm', embedRevision: 'r', rerankModel: 'rr', rerankRevision: 'rrv' },
    env: {},
  })
  const b = buildReadinessConfigFingerprint({
    strategy: 'heuristic',
    models: { embedModel: 'm', embedRevision: 'r', rerankModel: 'rr', rerankRevision: 'rrv' },
    env: {},
  })
  assert.equal(a.hash, b.hash)
  assert.equal(a.payload.bundleVersion, THRESHOLD_BUNDLE_VERSION)

  const c = buildReadinessConfigFingerprint({
    strategy: 'heuristic',
    rerankWeights: { rrf: 999, vectorSimilarity: 1, tokenOverlap: 4, headingOverlap: 3, sourceOverlap: 5, exactPhrase: 3 },
    models: { embedModel: 'm', embedRevision: 'r', rerankModel: 'rr', rerankRevision: 'rrv' },
    env: {},
  })
  assert.notEqual(a.hash, c.hash)

  const check = describeThresholdRecalibrationNeed(a, c)
  assert.equal(check.needsRecalibration, true)
  assert.match(check.reason, /fingerprint changed/)
})
