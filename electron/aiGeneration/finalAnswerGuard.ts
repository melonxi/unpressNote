export const COMPLETENESS_CLAIM = /所有|全部|一共|总共|没有任何|没有一[个条篇项种]|不存在|未发现|未找到|找不到|零个|0\s*个|仅有这些|只有这些|(?:有|共|共有)\s*[零一二三四五六七八九十百千万两\d]+\s*[个条篇项种]|\b(?:all|every|total|none|zero|not\s+found|does\s+not\s+exist|only\s+these|there\s+(?:are|is)\s+\d+)\b/i

export const FRESHNESS_CAVEAT = /索引.{0,12}(?:同步|更新|新鲜|过期|陈旧|版本)|(?:stale|syncing|index.{0,12}(?:out.?of.?date|not.?synced))/i

interface CompletenessState {
  required?: unknown
  proven?: unknown
  coverage?: unknown
  proofScans?: unknown
}

interface EvidenceState {
  answerPolicy?: unknown
  citationPolicy?: unknown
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

/*
 * 三种动作，代价从低到高：
 * - pass：原样放行。
 * - amend：回答内容保留，就地修补——剥掉无效或不该挂的引用标记、在结尾附上
 *   提示行。守卫的误判在这一档只会多出一行提示，不会吞掉回答。
 * - safe_replace：整段替换。只留给台账能百分百证明"回答的核心主张是假的"
 *   的两种情况：无证据硬答、完整性结论没有任何穷尽扫描背书。
 *
 * 判定输入只有引用编号和台账状态，不做任何针对模型措辞的正则猜测。此前的
 * NO_MATCH_DISCLOSURE（识别"笔记里没找到"这类合规弃权的语序正则）是照着
 * 特定模型某一天的输出写的，换模型就静默失效、把合规弃权整段没收；改成
 * amend 后不再需要猜措辞，误判代价降为一行提示，正则随之删除。
 *
 * 完整性证明由 deriveCompleteness 只看台账（本轮跑完的穷尽扫描）判定；扫描
 * 对象是否切题是语义问题，守卫不猜，改为在结尾附一行"依据：已对 X 穷尽扫描
 * （N 命中）"，交给读者核对。零命中却挂引用同理降为修补：剥掉引用标记即可，
 * 结论本身（"没找到"）是台账背书的，不必整段没收。
 */
type FinalAnswerAction = 'pass' | 'amend' | 'safe_replace'
type FinalAnswerReason =
  | 'answer_policy_abstain'
  | 'invalid_citation'
  | 'missing_citation'
  | 'unproven_completeness'
  | 'completeness_provenance'
  | 'budget_exhausted'
  | 'unacknowledged_stale_index'
  | 'zero_match_citation'
  | 'ok'

export type FinalAnswerGuardMode = 'full' | 'amend_only'

export interface FinalAnswerValidation {
  action: FinalAnswerAction
  reason: FinalAnswerReason
  /** 一次 amend 可能叠加多个修补项；safe_replace / pass 时为空。 */
  reasons?: FinalAnswerReason[]
  invalidCitationIds: number[]
  safeAnswer?: string
  /** 触发 amend / safe_replace 时的原始回答，供遥测与评测审计误杀率。 */
  originalAnswer?: string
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

/**
 * 逐句字词重合度检查。只作离线评测指标：改写、跨引用汇总会被误杀，用词重合
 * 但意思相反的句子又拦不住，误杀率没有标注题集背书之前不进运行链路。
 */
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

const EVIDENCE_ANSWER_POLICIES = new Set(['answer_from_evidence', 'answer_supported_parts_only'])

function citedNoteTitles(usedCitationIds: number[], evidence: unknown[]): string[] {
  const titles: string[] = []
  const seen = new Set<string>()
  const used = new Set(usedCitationIds)
  for (const item of evidence) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    if (!used.has(Number(record.citationId))) continue
    const title = String(record.noteTitle || record.location || '').trim()
    if (title && !seen.has(title)) {
      seen.add(title)
      titles.push(title)
    }
  }
  return titles
}

function staleIndexSafeAnswer(): string {
  return '当前引用来自尚未确认同步完成的知识索引，可能不是笔记的最新版本；请等待索引完成或重新同步知识库后再确认。'
}

function abstainSafeAnswer({
  freshness,
  budget,
}: {
  freshness?: EvidenceState['freshness']
  budget?: EvidenceState['budget']
}): string {
  if (budget?.exhausted) {
    return '本次知识检索预算已经用完，当前结果可能只覆盖了部分范围；我不能把尚未完成的检索表述成“没有相关内容”或完整结论。'
  }
  if (freshness?.tracked && freshness?.status && freshness.status !== 'fresh') {
    return staleIndexSafeAnswer()
  }
  return '我没有在你的笔记里找到能回答这个问题的内容。'
}

function unprovenCompletenessSafeAnswer({
  usedCitationIds,
  evidence,
  budget,
}: {
  usedCitationIds: number[]
  evidence: unknown[]
  budget?: EvidenceState['budget']
}): string {
  const lead = budget?.exhausted
    ? '本次知识检索预算已经用完，检索不足以证明「全部」或「没有任何」这类完整结论。'
    : '当前检索结果不足以证明「全部」或「没有任何」这类完整结论。'
  const titles = citedNoteTitles(usedCitationIds, evidence)
  if (titles.length) {
    return `${lead}目前已确认找到的相关笔记：${titles.map((title) => `《${title}》`).join('、')}。`
  }
  return `${lead}我只能确认现有证据覆盖的内容。`
}

interface AmendNoticeContext {
  invalidCitationIds: number[]
  strippedZeroMatchCount: number
  proofScans: Array<{ toolName?: unknown; query?: unknown; total?: unknown }>
}

function describeProofScans(proofScans: AmendNoticeContext['proofScans']): string {
  return proofScans
    .map((scan) => {
      const query = String(scan?.query || '').trim()
      const label = query ? `「${query}」` : '目录枚举'
      const total = Number.isInteger(Number(scan?.total)) ? `（${Number(scan.total)} 命中）` : ''
      return `${label}${total}`
    })
    .join('、')
}

const AMEND_NOTICES: Record<string, (context: AmendNoticeContext) => string> = {
  invalid_citation: ({ invalidCitationIds }) => (
    `回答中 ${invalidCitationIds.length} 处引用编号不在本次检索结果里，已移除。`
  ),
  zero_match_citation: ({ strippedZeroMatchCount }) => (
    `穷尽扫描零命中的结论不附引用，已移除 ${strippedZeroMatchCount} 处引用标记。`
  ),
  missing_citation: () => '本回答没有标注笔记引用，内容未经笔记证据逐条核对。',
  completeness_provenance: ({ proofScans }) => (
    `完整性结论依据：已完成全库穷尽扫描 ${describeProofScans(proofScans)}。扫描对象是否覆盖你要问的主题，请以此为准核对。`
  ),
  unacknowledged_stale_index: () => '部分引用来自尚未确认同步完成的知识索引，可能不是笔记的最新版本。',
  budget_exhausted: () => '本次知识检索预算已用完，检索覆盖可能不完整。',
}

function stripCitationMarkers(answer: string, citationIds: number[]): string {
  let stripped = answer
  for (const id of citationIds) {
    stripped = stripped.split(`[${id}]`).join('')
  }
  return stripped.replace(/[ \t]+([。，！？；：、])/g, '$1')
}

function validateFinalAnswer({
  answer,
  evidenceState = null,
  citationIds = [],
  evidence = [],
  mode = 'full',
}: {
  answer?: unknown
  evidenceState?: EvidenceState | null
  citationIds?: unknown
  evidence?: unknown
  mode?: FinalAnswerGuardMode
} = {}): FinalAnswerValidation {
  const answerText = String(answer || '')
  const allowed = new Set((Array.isArray(citationIds) ? citationIds : []).map(Number).filter(Number.isInteger))
  const used = parseCitationIds(answerText)
  const invalidCitationIds = used.filter((id) => !allowed.has(id))
  const validUsed = used.filter((id) => allowed.has(id))
  const evidenceItems = Array.isArray(evidence) ? evidence : []
  const answerPolicy = evidenceState?.answerPolicy || null
  const citationPolicy = evidenceState?.citationPolicy || null
  const completeness = evidenceState?.completeness || { required: false, proven: false }
  const freshness = evidenceState?.freshness || null
  const budget = evidenceState?.budget || null
  const unverifiedEvidenceDocumentIds = Array.isArray(evidenceState?.freshness?.unverifiedEvidenceDocumentIds)
    ? evidenceState.freshness.unverifiedEvidenceDocumentIds
    : []

  const proofScans = Array.isArray(completeness.proofScans) ? completeness.proofScans : []

  if (mode !== 'amend_only') {
    if (answerPolicy === 'abstain_no_evidence') {
      return {
        action: 'safe_replace',
        reason: budget?.exhausted ? 'budget_exhausted' : 'answer_policy_abstain',
        invalidCitationIds,
        safeAnswer: abstainSafeAnswer({ freshness, budget }),
        originalAnswer: answerText,
      }
    }
    if (completeness.required && !completeness.proven && COMPLETENESS_CLAIM.test(answerText)) {
      return {
        action: 'safe_replace',
        reason: budget?.exhausted ? 'budget_exhausted' : 'unproven_completeness',
        invalidCitationIds,
        safeAnswer: unprovenCompletenessSafeAnswer({ usedCitationIds: validUsed, evidence: evidenceItems, budget }),
        originalAnswer: answerText,
      }
    }
  }

  const amendReasons: FinalAnswerReason[] = []
  let amended = answerText
  if (citationPolicy === 'forbidden_for_zero_match' && used.length) {
    // 零命中结论本身有台账背书，只是不该挂引用：剥掉全部标记（含无效编号），
    // 不再整段没收。
    amended = stripCitationMarkers(amended, used)
    amendReasons.push('zero_match_citation')
  } else if (invalidCitationIds.length) {
    amended = stripCitationMarkers(amended, invalidCitationIds)
    amendReasons.push('invalid_citation')
  }
  if (
    allowed.size > 0
    && used.length === 0
    && EVIDENCE_ANSWER_POLICIES.has(String(answerPolicy))
    && citationPolicy !== 'forbidden_for_zero_match'
    && !(completeness.proven && completeness.coverage === 'count')
  ) {
    amendReasons.push('missing_citation')
  }
  if (
    completeness.required
    && completeness.proven
    && proofScans.length
    && COMPLETENESS_CLAIM.test(answerText)
  ) {
    amendReasons.push('completeness_provenance')
  }
  if (validUsed.length && unverifiedEvidenceDocumentIds.length && !FRESHNESS_CAVEAT.test(answerText)) {
    amendReasons.push('unacknowledged_stale_index')
  }
  if (budget?.exhausted && EVIDENCE_ANSWER_POLICIES.has(String(answerPolicy))) {
    amendReasons.push('budget_exhausted')
  }

  if (amendReasons.length) {
    const noticeContext: AmendNoticeContext = {
      invalidCitationIds,
      strippedZeroMatchCount: used.length,
      proofScans,
    }
    const notices = amendReasons
      .map((reason) => AMEND_NOTICES[reason]?.(noticeContext))
      .filter(Boolean)
      .map((notice) => `（${notice}）`)
    return {
      action: 'amend',
      reason: amendReasons[0],
      reasons: amendReasons,
      invalidCitationIds,
      safeAnswer: `${amended.trimEnd()}\n\n${notices.join('\n')}`,
      originalAnswer: answerText,
    }
  }

  return { action: 'pass', reason: 'ok', invalidCitationIds: [] }
}

export { parseCitationIds, validateFinalAnswer }
