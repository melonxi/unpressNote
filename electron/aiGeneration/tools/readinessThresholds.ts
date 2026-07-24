import crypto from 'node:crypto'

import { DEFAULT_RERANK_WEIGHTS, type RerankWeights } from '../../rag/retrieval/reranker'
import { HYBRID_OVERFETCH, HYBRID_RRF_C } from '../../rag/retrieval/hybridRetriever'

export type ReadinessStrategy = 'heuristic' | 'cross-encoder'

export interface ReadinessThresholds {
  strategy: ReadinessStrategy
  MIN_EVIDENCE_COUNT: number
  MIN_QUERY_TERM_COVERAGE: number
  TERM_SIGNAL_MARGIN_TOLERANCE: number
  CONFIDENT_TERM_SIGNAL_THRESHOLD: number
  CONFIDENT_SCORE_THRESHOLD: number
  CONFIDENT_MARGIN_THRESHOLD: number
  UNCERTAIN_MARGIN_THRESHOLD: number
  LOW_SCORE_THRESHOLD: number
}

export interface ReadinessTrace {
  retriever?: unknown
  hybrid?: { retriever?: unknown } | null
  rerank?: { strategy?: unknown } | null
}

export interface ModelIds {
  embedModel: string | null
  embedRevision: string | null
  rerankModel: string | null
  rerankRevision: string | null
}

export interface ReadinessConfigFingerprint {
  hash: string
  payload: Record<string, unknown>
}

type Environment = Record<string, string | undefined>

/**
 * Bundle version for readiness thresholds.
 * Bump when score semantics or default tables change; fingerprint changes with it.
 */
export const THRESHOLD_BUNDLE_VERSION = 2

/** Shared scale-free / coverage gates. */
export const SHARED_THRESHOLDS = {
  MIN_EVIDENCE_COUNT: 2,
  MIN_QUERY_TERM_COVERAGE: 0.65,
  TERM_SIGNAL_MARGIN_TOLERANCE: 0.35,
}

/**
 * Per rerank strategy absolute-score gates.
 * heuristic: rrf*100 + features, typically ~5–8 for strong hits (P10 of answer-ready ≈ 5.0).
 * cross-encoder: bge-reranker raw scores (can be negative); bootstrap until recalibrated.
 */
export const STRATEGY_SCORE_THRESHOLDS = {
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

export function normalizeStrategyName(name: unknown): ReadinessStrategy {
  const text = String(name || '').toLowerCase()
  if (!text) return 'heuristic'
  if (text.includes('cross')) return 'cross-encoder'
  return 'heuristic'
}

export function inferStrategyFromTrace(trace: ReadinessTrace | null | undefined): ReadinessStrategy {
  if (!trace || typeof trace !== 'object') return 'heuristic'
  return normalizeStrategyName(
    trace.retriever
    || trace.hybrid?.retriever
    || trace.rerank?.strategy
    || null,
  )
}

export function getStrategyScoreThresholds(strategy: unknown) {
  const key = normalizeStrategyName(strategy)
  return STRATEGY_SCORE_THRESHOLDS[key] || STRATEGY_SCORE_THRESHOLDS.heuristic
}

/**
 * Resolve the full threshold object for a retrieval/rerank strategy.
 * Prefer passing `trace` so the strategy is inferred from the actual pipeline stage.
 */
export function resolveReadinessThresholds({
  strategy = null,
  trace = null,
}: { strategy?: unknown; trace?: ReadinessTrace | null } = {}): ReadinessThresholds {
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
export const READINESS_THRESHOLDS = resolveReadinessThresholds({ strategy: 'heuristic' })

function loadModelIds(): ModelIds {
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
export function buildReadinessConfigFingerprint({
  strategy = 'heuristic',
  thresholds = null,
  rerankWeights = DEFAULT_RERANK_WEIGHTS,
  rrfC = HYBRID_RRF_C,
  overfetch = HYBRID_OVERFETCH,
  env = process.env,
  models = null,
}: {
  strategy?: unknown
  thresholds?: ReadinessThresholds | null
  rerankWeights?: RerankWeights
  rrfC?: number
  overfetch?: number
  env?: Environment
  models?: ModelIds | null
} = {}): ReadinessConfigFingerprint {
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

export function describeThresholdRecalibrationNeed(
  previousFingerprint: Pick<ReadinessConfigFingerprint, 'hash'> | null | undefined,
  nextFingerprint: Pick<ReadinessConfigFingerprint, 'hash'>,
): { needsRecalibration: boolean; reason: string | null } {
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

export function calibrationFingerprintEnvKey(strategy: unknown): string {
  const suffix = normalizeStrategyName(strategy).replace(/-/g, '_').toUpperCase()
  return `AIDOC_READINESS_CALIBRATION_FINGERPRINT_${suffix}`
}

export function checkReadinessCalibration({
  strategy,
  fingerprint,
  env = process.env,
}: {
  strategy?: unknown
  fingerprint?: Pick<ReadinessConfigFingerprint, 'hash'> | null
  env?: Environment
} = {}) {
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
