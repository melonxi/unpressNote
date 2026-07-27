export const COMPLETENESS_CLAIM = /所有|全部|一共|总共|没有任何|没有一[个条篇项种]|不存在|未发现|未找到|找不到|零个|0\s*个|仅有这些|只有这些|(?:有|共|共有)\s*[零一二三四五六七八九十百千万两\d]+\s*[个条篇项种]|\b(?:all|every|total|none|zero|not\s+found|does\s+not\s+exist|only\s+these|there\s+(?:are|is)\s+\d+)\b/i

interface CompletenessState {
  required?: unknown
  proven?: unknown
  coverage?: unknown
}

interface EvidenceState {
  answerPolicy?: unknown
  completeness?: CompletenessState | null
  freshness?: {
    status?: unknown
    tracked?: unknown
    unverifiedEvidenceDocumentIds?: unknown
  } | null
  budget?: {
    exhausted?: unknown
    exhaustionReason?: unknown
    profile?: { id?: unknown } | null
  } | null
}

type FinalAnswerAction = 'safe_replace' | 'pass'
type FinalAnswerReason =
  | 'answer_policy_abstain'
  | 'invalid_citation'
  | 'missing_citation'
  | 'unproven_completeness'
  | 'budget_exhausted'
  | 'unacknowledged_stale_index'
  | 'unsupported_claim'
  | 'ok'

export const FRESHNESS_CAVEAT = /索引.{0,12}(?:同步|更新|新鲜|过期|陈旧|版本)|(?:stale|syncing|index.{0,12}(?:out.?of.?date|not.?synced))/i

export interface FinalAnswerValidation {
  action: FinalAnswerAction
  reason: FinalAnswerReason
  invalidCitationIds: number[]
  safeAnswer?: string
  unsupportedClaims?: ClaimSupportIssue[]
}

export interface ClaimSupportIssue {
  claim: string
  citationIds: number[]
  reason: 'missing_citation' | 'citation_does_not_support_claim'
}

function parseCitationIds(text: unknown): number[] {
  const ids: number[] = []
  const seen = new Set<number>()
  const pattern = /\[(\d+)\]/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(String(text || ''))) !== null) {
    const id = Number(match[1])
    if (Number.isInteger(id) && id > 0 && !seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
  }
  return ids
}

function evidenceText(value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  const item = value as Record<string, unknown>
  return [
    item.noteTitle,
    item.location,
    item.headingLabel,
    item.text,
    item.content,
    item.preview,
  ].map((part) => String(part || '')).join(' ')
}

function normalizeForSupport(value: unknown): string {
  return String(value || '')
    .replace(/\[\d+\]/g, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_.:/-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function supportTokens(value: unknown): Set<string> {
  const normalized = normalizeForSupport(value)
  const tokens = new Set<string>()
  for (const token of normalized.match(/[a-z][a-z0-9_.:/-]*|\d+(?:\.\d+)?/g) || []) {
    if (token.length >= 2) tokens.add(token)
  }
  for (const sequence of normalized.match(/[\u3400-\u9fff]{2,}/g) || []) {
    for (let index = 0; index < sequence.length - 1; index += 1) {
      tokens.add(sequence.slice(index, index + 2))
    }
  }
  return tokens
}

function explicitAnchors(value: unknown): string[] {
  return [...normalizeForSupport(value).matchAll(/[a-z][a-z0-9_.:/-]*|\d+(?:\.\d+)?/g)]
    .map((match) => match[0])
    .filter((token) => token.length >= 2)
}

function claimSegments(answer: unknown): string[] {
  const rawSegments = String(answer || '')
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[。！？!?])\s*/))
    .map((segment) => segment.trim())
    .filter(Boolean)
  const segments: string[] = []
  for (const segment of rawSegments) {
    if (/^(?:\[\d+\]\s*)+$/.test(segment) && segments.length) {
      segments[segments.length - 1] = `${segments[segments.length - 1]}${segment}`
    } else {
      segments.push(segment)
    }
  }
  return segments
}

function isNonClaim(segment: string): boolean {
  const normalized = segment
    .replace(/^[-*#>\s\d.)、]+/, '')
    .replace(/\[\d+\]/g, '')
    .trim()
  if (normalized.length < 6) return true
  if (/^(?:根据|依据).{0,8}(?:笔记|证据|检索结果)[：,:]?$/.test(normalized)) return true
  if (/^(?:以下|总结|结论|说明|注意|备注)[：:]?$/.test(normalized)) return true
  if (FRESHNESS_CAVEAT.test(normalized) && !/\[\d+\]/.test(segment)) return true
  return false
}

function citedEvidenceSupports(claim: string, citedEvidence: unknown[]): boolean {
  const combined = normalizeForSupport(citedEvidence.map(evidenceText).join(' '))
  const normalizedClaim = normalizeForSupport(claim)
  if (!normalizedClaim) return true
  if (combined.includes(normalizedClaim)) return true

  const anchors = explicitAnchors(claim)
  if (anchors.some((anchor) => !combined.includes(anchor))) return false

  const claimTokens = supportTokens(claim)
  if (!claimTokens.size) return true
  const evidenceTokens = supportTokens(combined)
  let overlap = 0
  for (const token of claimTokens) {
    if (evidenceTokens.has(token)) overlap += 1
  }
  return overlap / claimTokens.size >= 0.25
}

export function validateClaimCitationSupport({
  answer,
  evidence = [],
}: {
  answer?: unknown
  evidence?: unknown
} = {}): ClaimSupportIssue[] {
  const evidenceByCitationId = new Map<number, unknown>()
  for (const item of Array.isArray(evidence) ? evidence : []) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const citationId = Number((item as Record<string, unknown>).citationId)
    if (Number.isInteger(citationId) && citationId > 0) evidenceByCitationId.set(citationId, item)
  }
  if (!evidenceByCitationId.size) return []

  const issues: ClaimSupportIssue[] = []
  for (const claim of claimSegments(answer)) {
    if (isNonClaim(claim)) continue
    const citationIds = parseCitationIds(claim)
    if (!citationIds.length) {
      issues.push({ claim, citationIds: [], reason: 'missing_citation' })
      continue
    }
    const citedEvidence = citationIds
      .map((citationId) => evidenceByCitationId.get(citationId))
      .filter(Boolean)
    if (!citedEvidenceSupports(claim, citedEvidence)) {
      issues.push({ claim, citationIds, reason: 'citation_does_not_support_claim' })
    }
  }
  return issues
}

function removeUnsupportedClaims(answer: unknown, issues: ClaimSupportIssue[]): string {
  let rewritten = String(answer || '')
  for (const issue of issues) rewritten = rewritten.replace(issue.claim, '')
  return rewritten
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[ \t]*[-*]\s*$/gm, '')
    .trim()
}

function safeAnswerFor({
  answerPolicy,
  completeness,
  freshness,
  budget,
}: {
  answerPolicy: unknown
  completeness: CompletenessState
  freshness?: EvidenceState['freshness']
  budget?: EvidenceState['budget']
}): string {
  if (budget?.exhausted) {
    return '本次知识检索预算已经用完，当前结果可能只覆盖了部分范围；我不能把尚未完成的检索表述成“没有相关内容”或完整结论。'
  }
  if (freshness?.tracked && freshness?.status && freshness.status !== 'fresh') {
    return staleIndexSafeAnswer()
  }
  if (answerPolicy === 'abstain_no_evidence') {
    return '我没有在当前笔记检索结果中找到可用于回答这个问题的证据，因此不能据此给出结论。'
  }
  if (completeness?.required && !completeness?.proven) {
    return '当前检索结果不足以证明“全部”或“没有任何”这类完整结论；我只能确认现有证据覆盖的内容。'
  }
  return '当前回答的引用无法验证。为避免把未证实内容当作笔记事实，我暂不输出该结论。'
}

function staleIndexSafeAnswer(): string {
  return '当前引用来自尚未确认同步完成的知识索引，可能不是笔记的最新版本；请等待索引完成或重新同步知识库后再确认。'
}

/**
 * Pure, deterministic final answer guard. It validates citation identity and
 * completeness safety; semantic claim support remains an explicit future step.
 */
function validateFinalAnswerCore({
  answer,
  evidenceState = null,
  citationIds = [],
}: {
  answer?: unknown
  evidenceState?: EvidenceState | null
  citationIds?: unknown
} = {}): FinalAnswerValidation {
  const allowed = new Set((Array.isArray(citationIds) ? citationIds : []).map(Number).filter(Number.isInteger))
  const used = parseCitationIds(answer)
  const invalidCitationIds = used.filter((id) => !allowed.has(id))
  const answerPolicy = evidenceState?.answerPolicy || null
  const completeness = evidenceState?.completeness || { required: false, proven: false }
  const freshness = evidenceState?.freshness || null
  const budget = evidenceState?.budget || null
  const unverifiedEvidenceDocumentIds = Array.isArray(evidenceState?.freshness?.unverifiedEvidenceDocumentIds)
    ? evidenceState.freshness.unverifiedEvidenceDocumentIds
    : []

  if (answerPolicy === 'abstain_no_evidence') {
    return {
      action: 'safe_replace',
      reason: budget?.exhausted ? 'budget_exhausted' : 'answer_policy_abstain',
      invalidCitationIds,
      safeAnswer: safeAnswerFor({ answerPolicy, completeness, freshness, budget }),
    }
  }
  if (invalidCitationIds.length) {
    return { action: 'safe_replace', reason: 'invalid_citation', invalidCitationIds, safeAnswer: safeAnswerFor({ answerPolicy, completeness, freshness, budget }) }
  }
  if (completeness.required && !completeness.proven && COMPLETENESS_CLAIM.test(String(answer || ''))) {
    return {
      action: 'safe_replace',
      reason: budget?.exhausted ? 'budget_exhausted' : 'unproven_completeness',
      invalidCitationIds: [],
      safeAnswer: safeAnswerFor({ answerPolicy, completeness, freshness, budget }),
    }
  }
  if (
    allowed.size > 0
    && used.length === 0
    && (answerPolicy === 'answer_from_evidence' || answerPolicy === 'answer_supported_parts_only')
    && !(completeness.proven && completeness.coverage === 'count')
  ) {
    return {
      action: 'safe_replace',
      reason: 'missing_citation',
      invalidCitationIds: [],
      safeAnswer: safeAnswerFor({ answerPolicy, completeness, freshness, budget }),
    }
  }
  if (used.length && unverifiedEvidenceDocumentIds.length && !FRESHNESS_CAVEAT.test(String(answer || ''))) {
    return {
      action: 'safe_replace',
      reason: 'unacknowledged_stale_index',
      invalidCitationIds: [],
      safeAnswer: staleIndexSafeAnswer(),
    }
  }
  return { action: 'pass', reason: 'ok', invalidCitationIds: [] }
}

function validateFinalAnswer({
  answer,
  evidenceState = null,
  citationIds = [],
  evidence = [],
}: {
  answer?: unknown
  evidenceState?: EvidenceState | null
  citationIds?: unknown
  evidence?: unknown
} = {}): FinalAnswerValidation {
  const core = validateFinalAnswerCore({ answer, evidenceState, citationIds })
  if (core.action !== 'pass') return core
  const completeness = evidenceState?.completeness || { required: false, proven: false }
  const answerPolicy = evidenceState?.answerPolicy || null
  if (
    (answerPolicy === 'answer_from_evidence' || answerPolicy === 'answer_supported_parts_only')
    && !(completeness.proven && completeness.coverage === 'count')
  ) {
    const unsupportedClaims = validateClaimCitationSupport({ answer, evidence })
    if (unsupportedClaims.length) {
      const restrictedRewrite = removeUnsupportedClaims(answer, unsupportedClaims)
      return {
        action: 'safe_replace',
        reason: 'unsupported_claim',
        invalidCitationIds: [],
        unsupportedClaims,
        safeAnswer: restrictedRewrite && parseCitationIds(restrictedRewrite).length
          ? restrictedRewrite
          : '当前回答中的关键事实没有得到所附引用的直接支持，因此我不能输出这些结论。',
      }
    }
  }
  return { action: 'pass', reason: 'ok', invalidCitationIds: [] }
}

export { parseCitationIds, validateFinalAnswer, validateFinalAnswerCore }
