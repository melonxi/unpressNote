const crypto = require('node:crypto')

const { DEFAULT_RERANK_WEIGHTS } = require('../../rag/retrieval/reranker')
const { HYBRID_OVERFETCH, HYBRID_RRF_C } = require('../../rag/retrieval/hybridRetriever')

/**
 * Bundle version for readiness thresholds.
 * Bump when score semantics or default tables change; fingerprint changes with it.
 */
const THRESHOLD_BUNDLE_VERSION = 2

/** Shared scale-free / coverage gates. */
const SHARED_THRESHOLDS = {
  MIN_EVIDENCE_COUNT: 2,
  MIN_QUERY_TERM_COVERAGE: 0.65,
  TERM_SIGNAL_MARGIN_TOLERANCE: 0.35,
}

/**
 * Per rerank strategy absolute-score gates.
 * heuristic: rrf*100 + features, typically ~5–8 for strong hits (P10 of answer-ready ≈ 5.0).
 * cross-encoder: bge-reranker raw scores (can be negative); bootstrap until recalibrated.
 */
const STRATEGY_SCORE_THRESHOLDS = {
  heuristic: {
    CONFIDENT_TERM_SIGNAL_THRESHOLD: 0.1,
    CONFIDENT_SCORE_THRESHOLD: 5.0,
    CONFIDENT_MARGIN_THRESHOLD: 0.05,
    UNCERTAIN_MARGIN_THRESHOLD: 0.35,
    LOW_SCORE_THRESHOLD: 4,
  },
  'cross-encoder': {
    // Bootstrap for bge-reranker-base logits — NOT interchangeable with heuristic.
    // CE rerank only emits crossEncoderScore (no tokenOverlap/headingOverlap/exactPhrase),
    // so the lexical term gate is disabled (0). Score/margin still apply.
    // Recalibrate via scripts/rag-calibrate-readiness-thresholds.js with strategy=cross-encoder.
    CONFIDENT_TERM_SIGNAL_THRESHOLD: 0,
    CONFIDENT_SCORE_THRESHOLD: 0.0,
    CONFIDENT_MARGIN_THRESHOLD: 0.05,
    UNCERTAIN_MARGIN_THRESHOLD: 0.05,
    LOW_SCORE_THRESHOLD: -2,
  },
}

function normalizeStrategyName(name) {
  const text = String(name || '').toLowerCase()
  if (!text) return 'heuristic'
  if (text.includes('cross')) return 'cross-encoder'
  return 'heuristic'
}

function inferStrategyFromTrace(trace) {
  if (!trace || typeof trace !== 'object') return 'heuristic'
  return normalizeStrategyName(
    trace.retriever
    || trace.hybrid?.retriever
    || trace.rerank?.strategy
    || null,
  )
}

function getStrategyScoreThresholds(strategy) {
  const key = normalizeStrategyName(strategy)
  return STRATEGY_SCORE_THRESHOLDS[key] || STRATEGY_SCORE_THRESHOLDS.heuristic
}

/**
 * Resolve the full threshold object for a retrieval/rerank strategy.
 * Prefer passing `trace` so the strategy is inferred from the actual pipeline stage.
 */
function resolveReadinessThresholds({ strategy = null, trace = null } = {}) {
  const resolved = strategy
    ? normalizeStrategyName(strategy)
    : inferStrategyFromTrace(trace)
  return {
    strategy: resolved,
    ...SHARED_THRESHOLDS,
    ...getStrategyScoreThresholds(resolved),
  }
}

/**
 * Default export surface for callers that still expect a flat heuristic table
 * (tests, adaptiveTrace). Prefer resolveReadinessThresholds at decision time.
 */
const READINESS_THRESHOLDS = resolveReadinessThresholds({ strategy: 'heuristic' })

function loadModelIds() {
  try {
    const manifest = require('../../inference/modelManifest')
    return {
      embedModel: manifest?.embed?.repo || null,
      embedRevision: manifest?.embed?.revision || null,
      rerankModel: manifest?.rerank?.repo || null,
      rerankRevision: manifest?.rerank?.revision || null,
    }
  } catch {
    return {
      embedModel: null,
      embedRevision: null,
      rerankModel: null,
      rerankRevision: null,
    }
  }
}

/**
 * Config fingerprint: thresholds + retrieval/rerank knobs that change score scale.
 * Changing weights/RRF/models without recalibrating invalidates absolute gates.
 */
function buildReadinessConfigFingerprint({
  strategy = 'heuristic',
  thresholds = null,
  rerankWeights = DEFAULT_RERANK_WEIGHTS,
  rrfC = HYBRID_RRF_C,
  overfetch = HYBRID_OVERFETCH,
  env = process.env,
  models = null,
} = {}) {
  const resolvedStrategy = normalizeStrategyName(strategy)
  const resolvedThresholds = thresholds || resolveReadinessThresholds({ strategy: resolvedStrategy })
  const modelIds = models || loadModelIds()
  const payload = {
    bundleVersion: THRESHOLD_BUNDLE_VERSION,
    strategy: resolvedStrategy,
    thresholds: {
      MIN_EVIDENCE_COUNT: resolvedThresholds.MIN_EVIDENCE_COUNT,
      MIN_QUERY_TERM_COVERAGE: resolvedThresholds.MIN_QUERY_TERM_COVERAGE,
      CONFIDENT_TERM_SIGNAL_THRESHOLD: resolvedThresholds.CONFIDENT_TERM_SIGNAL_THRESHOLD,
      CONFIDENT_SCORE_THRESHOLD: resolvedThresholds.CONFIDENT_SCORE_THRESHOLD,
      CONFIDENT_MARGIN_THRESHOLD: resolvedThresholds.CONFIDENT_MARGIN_THRESHOLD,
      UNCERTAIN_MARGIN_THRESHOLD: resolvedThresholds.UNCERTAIN_MARGIN_THRESHOLD,
      LOW_SCORE_THRESHOLD: resolvedThresholds.LOW_SCORE_THRESHOLD,
    },
    retrieval: {
      rrfC,
      overfetch,
      rerankWeights: { ...rerankWeights },
    },
    models: modelIds,
    flags: {
      sourceMetadata: env.RAG_SOURCE_METADATA_RETRIEVAL_ENABLE === '1' ? 1 : 0,
      contextExpansionDisable: env.RAG_CONTEXT_EXPANSION_DISABLE === '1' ? 1 : 0,
    },
  }
  const canonical = JSON.stringify(payload)
  const hash = crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16)
  return { hash, payload }
}

function describeThresholdRecalibrationNeed(previousFingerprint, nextFingerprint) {
  if (!previousFingerprint?.hash) {
    return { needsRecalibration: true, reason: 'no previous fingerprint' }
  }
  if (previousFingerprint.hash === nextFingerprint.hash) {
    return { needsRecalibration: false, reason: null }
  }
  return {
    needsRecalibration: true,
    reason: `readiness config fingerprint changed: ${previousFingerprint.hash} -> ${nextFingerprint.hash}`,
  }
}

function calibrationFingerprintEnvKey(strategy) {
  const suffix = normalizeStrategyName(strategy).replace(/-/g, '_').toUpperCase()
  return `AIDOC_READINESS_CALIBRATION_FINGERPRINT_${suffix}`
}

function checkReadinessCalibration({ strategy, fingerprint, env = process.env } = {}) {
  const key = calibrationFingerprintEnvKey(strategy)
  const expectedHash = String(env?.[key] || '').trim() || null
  if (!expectedHash) {
    return { tracked: false, valid: null, envKey: key, expectedHash: null, actualHash: fingerprint?.hash || null }
  }
  const actualHash = fingerprint?.hash || null
  return {
    tracked: true,
    valid: actualHash === expectedHash,
    envKey: key,
    expectedHash,
    actualHash,
  }
}

module.exports = {
  THRESHOLD_BUNDLE_VERSION,
  SHARED_THRESHOLDS,
  STRATEGY_SCORE_THRESHOLDS,
  READINESS_THRESHOLDS,
  normalizeStrategyName,
  inferStrategyFromTrace,
  getStrategyScoreThresholds,
  resolveReadinessThresholds,
  buildReadinessConfigFingerprint,
  describeThresholdRecalibrationNeed,
  calibrationFingerprintEnvKey,
  checkReadinessCalibration,
}
