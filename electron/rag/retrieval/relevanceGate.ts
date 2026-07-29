import type {
  RagCandidate,
  RelevanceGateResult,
  RelevanceRejectionReason,
} from './types'

export const DEFAULT_CROSS_ENCODER_RELEVANCE_MIN_SCORE = 0

function finiteNumber(value: unknown): number | null {
  const normalized = Number(value)
  return Number.isFinite(normalized) ? normalized : null
}

export function resolveCrossEncoderRelevanceMinScore(
  value: unknown = process.env.AIDOC_CROSS_ENCODER_RELEVANCE_MIN_SCORE,
): number {
  return finiteNumber(value) ?? DEFAULT_CROSS_ENCODER_RELEVANCE_MIN_SCORE
}

function rejectionReason(
  candidate: RagCandidate,
  strategyName: string,
  threshold: number,
): RelevanceRejectionReason | null {
  if (strategyName !== 'cross-encoder') return 'strategy_unsupported'
  if (candidate.rerank?.signals?.crossEncoderScoreAvailable === 0) return 'score_unavailable'
  const score = finiteNumber(candidate.rerank?.score)
  if (score == null) return 'score_unavailable'
  return score >= threshold ? null : 'below_threshold'
}

export function applyRelevanceGate({
  candidates,
  strategyName,
  minScore = resolveCrossEncoderRelevanceMinScore(),
}: {
  candidates: RagCandidate[]
  strategyName: string
  minScore?: number
}): RelevanceGateResult {
  const threshold = resolveCrossEncoderRelevanceMinScore(minScore)
  const accepted: RagCandidate[] = []
  const rejected: RelevanceGateResult['rejected'] = []
  const reasonCounts: RelevanceGateResult['trace']['reasonCounts'] = {}

  for (const candidate of candidates) {
    const reason = rejectionReason(candidate, strategyName, threshold)
    if (!reason) {
      accepted.push(candidate)
      continue
    }
    rejected.push({ candidate, reason })
    reasonCounts[reason] = (reasonCounts[reason] || 0) + 1
  }

  return {
    accepted,
    rejected,
    trace: {
      enabled: true,
      strategy: strategyName,
      threshold,
      inputCount: candidates.length,
      acceptedCount: accepted.length,
      rejectedCount: rejected.length,
      reasonCounts,
    },
  }
}
