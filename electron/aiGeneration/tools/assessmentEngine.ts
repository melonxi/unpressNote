import {
  deriveAnswerPolicy,
  evaluateEvidenceReadiness,
  type ReadinessLabel,
  type RetrievalTrace,
} from './evidenceReadiness'
import {
  EVIDENCE_STATE_SCHEMA_VERSION,
  hashStable,
  normalizeAnswerPolicy,
  normalizeString,
} from './evidenceContracts'
import type { AnswerPolicy, NormalizedKnowledgeScope } from '../../../src/types/evidence'
import type {
  EvidenceAttempt,
  EvidenceLedger,
  EvidenceLedgerEvidence,
  RetrievalFreshness,
} from './evidenceLedger'

type RecordValue = Record<string, unknown>
type CompletenessKind = 'exact-literal' | 'node-enumeration' | 'document-enumeration' | null
type AssessmentStatus = 'sufficient' | 'partial' | 'no_evidence'

export interface CompletenessIntent {
  required: boolean
  kind: CompletenessKind
  coverage?: 'count' | 'items'
  intentHash?: string
  subjectHash?: string | null
}

export interface CompletenessState {
  required: boolean
  proven: boolean
  coverage?: 'count' | 'items'
  proofAttemptIds: string[]
  scopeHash: string | null
  proofKind?: CompletenessKind
  truncated: boolean
  suggestedTool?: string | null
  reason: string
}

export interface AssessmentSubgoal {
  id: string
  question: string
}

export interface KnownReadiness extends RecordValue {
  finalLabel?: unknown
  label?: unknown
  finalConfidence?: unknown
  confidence?: unknown
  reason?: unknown
  fastPathReason?: unknown
  missingAspects?: unknown
  answerPolicy?: unknown
  judgeCalls?: unknown
  judgeUsed?: unknown
  strategy?: unknown
  configFingerprint?: unknown
}

interface AssessmentReadiness extends RecordValue {
  label: ReadinessLabel | null
  confidence: number
  reason: string | null
  missingAspects: string[]
  answerPolicy: AnswerPolicy
  judgeUsed: boolean
  strategy: string | null
  configFingerprint: unknown
  judgeError?: string
}

export interface EvidenceState extends RecordValue {
  schemaVersion: number
  sessionId: string
  sessionVersion: number
  status: AssessmentStatus
  answerPolicy: AnswerPolicy
  confidence: number
  aspectCoverage: Array<{ aspectId: string; status: 'covered' | 'missing' | 'partial'; citationIds: number[] }>
  missingAspects: string[]
  completeness: CompletenessState
  freshness: RetrievalFreshness
  suggestedNextActions: Array<{ toolName: string; reason: string }>
  stopReason: 'sufficient' | 'exhaustive_complete' | 'budget_exhausted' | null
  budgetExhaustedReason: string | null
  cacheKey: string
  cacheHit: boolean
}

type Generate = (input: { messages: Array<{ role: 'user'; content: string }>; signal?: AbortSignal | null }) => Promise<{ text?: unknown }>

function isRecord(value: unknown): value is RecordValue {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asKnownReadiness(value: unknown): KnownReadiness | null {
  return isRecord(value) ? value as KnownReadiness : null
}

function isLedger(value: unknown): value is EvidenceLedger {
  return Boolean(value) && typeof (value as EvidenceLedger).getSnapshot === 'function'
}

export const COMPLETENESS_INTENT = /所有|全部|一共|总共|多少[篇个条项种]|几个|哪些(?:笔记|文档|文章|任务|待办|表格|代码块|标题)|没有任何|没有一[个条篇项种]|不存在|未发现|未找到|找不到|零个|0\s*个|\b(?:all|every|total|none|zero|not\s+found|does\s+not\s+exist|no\s+(?:notes?|documents?|tasks?|matches?))\b/i

function exactAnchorFromQuestion(question: unknown): string {
  const text = String(question || '')
  const hasLiteralIntent = /(?:包含|含有|出现|匹配|不存在|未发现|未找到|找不到|containing|contains?|matching|not\s+found|does\s+not\s+exist)/i.test(text)
  if (!hasLiteralIntent) return ''
  const quoted = text.match(/[`"'“”]([^`"'“”]{1,200})[`"'“”]/)
  if (quoted?.[1]) return normalizeString(quoted[1])
  const explicitAfter = text.match(/(?:包含|含有|出现|匹配|不存在|未发现|未找到|找不到|containing|contains?|matching|not\s+found)\s*[:：]?\s*([A-Za-z_][A-Za-z0-9_.:/-]{1,199})/i)
  if (explicitAfter?.[1]) return normalizeString(explicitAfter[1])
  const explicitBefore = text.match(/([A-Za-z_][A-Za-z0-9_.:/-]{1,199})\s*(?:是否)?(?:不存在|未发现|未找到|找不到|does\s+not\s+exist|was\s+not\s+found)/i)
  return normalizeString(explicitBefore?.[1])
}

export function inferCompletenessIntent(question: unknown): CompletenessIntent {
  const text = normalizeString(question)
  if (!COMPLETENESS_INTENT.test(text)) return { required: false, kind: null }
  const intentHash = hashStable(text)
  const coverage = /多少[篇个条项种]|几个|几篇|数量|数目|\bhow\s+many\b|\bnumber\s+of\b|\btotal\s+count\b/i.test(text)
    ? 'count'
    : 'items'
  const exactAnchor = exactAnchorFromQuestion(text)
  if (exactAnchor) {
    return {
      required: true,
      kind: 'exact-literal',
      coverage,
      intentHash,
      subjectHash: hashStable(exactAnchor.toLowerCase()),
    }
  }
  if (/(?:笔记|文档|文章|notes?|documents?|articles?).*(?:标题|titles?)/i.test(text)) {
    return {
      required: true,
      kind: 'document-enumeration',
      coverage,
      intentHash,
      subjectHash: hashStable({ titleContains: '', parentId: '' }),
    }
  }

  const typePatterns: Array<[string, RegExp]> = [
    ['taskItem', /任务|待办|tasks?|todos?/i],
    ['table', /表格|tables?/i],
    ['codeBlock', /代码块|code\s*blocks?/i],
    ['heading', /标题|headings?/i],
    ['blockquote', /引用块|blockquotes?/i],
    ['image', /图片|images?/i],
  ]
  const matchedTypes = typePatterns.filter(([, pattern]) => pattern.test(text)).map(([type]) => type)
  if (matchedTypes.length) {
    const checked = /未完成|未勾选|unchecked|incomplete/i.test(text)
      ? false
      : /已完成|已勾选|checked|completed/i.test(text)
        ? true
        : undefined
    const filters = {
      types: [...new Set(matchedTypes)].sort(),
      checked,
      noteId: null,
      textContains: null,
    }
    return {
      required: true,
      kind: 'node-enumeration',
      coverage,
      intentHash,
      subjectHash: hashStable(filters),
    }
  }
  if (/笔记|文档|文章|notes?|documents?|articles?/i.test(text)) {
    return {
      required: true,
      kind: 'document-enumeration',
      coverage,
      intentHash,
      subjectHash: hashStable({ titleContains: '', parentId: '' }),
    }
  }
  return { required: true, kind: null, intentHash, subjectHash: null }
}

export function normalizeSubgoals(question: unknown, subgoals: unknown = []): AssessmentSubgoal[] {
  const normalized = Array.isArray(subgoals)
    ? subgoals
      .map((goal, index) => {
        const record = isRecord(goal) ? goal : {}
        return {
          id: String(record.id || `goal-${index + 1}`),
          question: String(record.question || record.text || '').trim(),
        }
      })
      .filter((goal) => goal.question)
    : []
  return normalized.length ? normalized : [{ id: 'main', question: String(question || '').trim() }]
}

export function deriveCompleteness({
  question,
  attempts,
  scope,
  freshness,
}: {
  question?: unknown
  attempts?: unknown
  scope?: Pick<NormalizedKnowledgeScope, 'scopeHash'> | null
  freshness?: Pick<RetrievalFreshness, 'tracked' | 'status'> | null
} = {}): CompletenessState {
  const intent = inferCompletenessIntent(question)
  if (!intent.required) {
    return {
      required: false,
      proven: false,
      coverage: intent.coverage,
      proofAttemptIds: [],
      scopeHash: scope?.scopeHash || null,
      truncated: false,
      reason: 'not_required',
    }
  }
  const matching = (Array.isArray(attempts) ? attempts : []).filter((attempt): attempt is EvidenceAttempt => {
    const proof = attempt?.proof
    return proof
      && intent.kind
      && proof.kind === intent.kind
      && proof.intentHash === intent.intentHash
      && (!intent.subjectHash || proof.subjectHash === intent.subjectHash)
      && proof.scopeHash === (scope?.scopeHash || null)
      && attempt.exhaustive === true
      && ['ok', 'no_evidence'].includes(attempt.status)
      && Number.isInteger(attempt.total)
      && attempt.total >= 0
      && Number.isInteger(attempt.returned)
      && attempt.returned >= 0
  })
  const groups = new Map<string, EvidenceAttempt[]>()
  for (const attempt of matching) {
    const proof = attempt.proof
    if (!proof) continue
    const key = hashStable({
      kind: proof.kind,
      intentHash: proof.intentHash,
      subjectHash: proof.subjectHash,
      filtersHash: proof.filtersHash,
      scopeHash: proof.scopeHash,
      corpusRevision: proof.corpusRevision,
    })
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)?.push(attempt)
  }
  let completed: EvidenceAttempt[] | null = null
  let partial: { attempts: EvidenceAttempt[]; covered: number } | null = null
  if (intent.coverage === 'count') {
    const countProof = matching.find((attempt) => attempt.proof?.offset === 0)
    if (countProof) completed = [countProof]
  }
  for (const group of completed ? [] : groups.values()) {
    const ordered = [...group].sort((a, b) => a.proof!.offset - b.proof!.offset)
    const total = ordered[0]?.total ?? null
    let covered = 0
    let valid = ordered.length > 0
    for (const attempt of ordered) {
      if (!attempt.proof || attempt.total !== total || attempt.proof.offset !== covered || total == null || covered + attempt.returned > total) {
        valid = false
        break
      }
      covered += attempt.returned
    }
    const last = ordered.at(-1)
    if (valid && covered === total && last?.truncated === false) {
      completed = ordered
      break
    }
    if (!partial || covered > partial.covered) partial = { attempts: ordered, covered }
  }
  const proofAttemptIds = completed ? completed.map((attempt) => attempt.attemptId) : []
  const freshnessVerified = intent.kind === 'document-enumeration'
    || !freshness?.tracked
    || freshness.status === 'fresh'
  return {
    required: true,
    proven: Boolean(completed) && freshnessVerified,
    coverage: intent.coverage,
    proofAttemptIds: freshnessVerified ? proofAttemptIds : [],
    scopeHash: scope?.scopeHash || null,
    proofKind: intent.kind,
    truncated: !completed && matching.some((attempt) => attempt.truncated === true),
    suggestedTool: !completed && partial?.attempts?.length
      ? partial.attempts.at(-1)?.toolName ?? null
      : null,
    reason: completed && !freshnessVerified
      ? 'unverified_index_freshness'
      : completed && intent.coverage === 'count'
        ? 'exhaustive_count_proof'
      : completed
      ? 'bound_paginated_exhaustive_proof'
      : intent.kind
        ? 'missing_bound_exhaustive_proof'
        : 'unsupported_completeness_intent',
  }
}

function statusFromReadiness(readiness: Pick<AssessmentReadiness, 'label'> | null, evidenceCount: number): AssessmentStatus {
  const label = readiness?.label || null
  if (!evidenceCount || label === 'no_evidence') return 'no_evidence'
  if (label === 'enough') return 'sufficient'
  return 'partial'
}

function makeSuggestedActions({
  status,
  readiness,
  evidence,
  completeness,
}: {
  status: AssessmentStatus
  readiness: AssessmentReadiness & { query?: unknown }
  evidence: EvidenceLedgerEvidence[]
  completeness: CompletenessState
}): Array<{ toolName: string; reason: string }> {
  if (status === 'sufficient' && !completeness.required) return []
  if (completeness.required && !completeness.proven) {
    return completeness.suggestedTool
      ? [{ toolName: completeness.suggestedTool, reason: '当前穷举仍有分页未完成，请沿用相同条件继续查询' }]
      : []
  }
  if (status === 'no_evidence') {
    const exactAnchor = /[`"'“”][^`"'“”]{2,80}[`"'“”]|\b[A-Za-z_][A-Za-z0-9_.-]{2,}\b/.test(String(readiness?.query || ''))
    return [{
      toolName: exactAnchor ? 'searchExact' : 'searchKnowledge',
      reason: exactAnchor ? '未命中明确字面锚点，可尝试精确检索' : '当前语义检索未找到证据',
    }]
  }
  if (evidence.some((item) => item?.noteId)) {
    return [{ toolName: 'getContext', reason: '已有片段证据，但可能需要章节或全文上下文' }]
  }
  return [{ toolName: 'searchKnowledge', reason: '当前证据不足，可换一种表达重新检索' }]
}

function buildAspectCoverage(
  subgoals: AssessmentSubgoal[],
  evidence: EvidenceLedgerEvidence[],
  status: AssessmentStatus,
): EvidenceState['aspectCoverage'] {
  const citationIds = evidence.map((item) => Number(item?.citationId)).filter(Number.isInteger)
  return subgoals.map((subgoal) => ({
    aspectId: subgoal.id,
    status: status === 'sufficient' ? 'covered' : status === 'no_evidence' ? 'missing' : 'partial',
    citationIds,
  }))
}

function fromKnownReadiness(knownReadiness: KnownReadiness, evidenceCount: number): AssessmentReadiness {
  const rawFinalLabel = knownReadiness?.finalLabel || knownReadiness?.label || null
  const finalLabel: ReadinessLabel | null = rawFinalLabel === 'enough'
    || rawFinalLabel === 'query_mismatch'
    || rawFinalLabel === 'ranking_uncertain'
    || rawFinalLabel === 'no_evidence'
    ? rawFinalLabel
    : null
  return {
    label: finalLabel,
    confidence: Number(knownReadiness?.finalConfidence ?? knownReadiness?.confidence ?? 0) || 0,
    reason: String(knownReadiness?.reason || knownReadiness?.fastPathReason || '') || null,
    missingAspects: Array.isArray(knownReadiness?.missingAspects) ? knownReadiness.missingAspects.map(String) : [],
    answerPolicy: normalizeAnswerPolicy(
      knownReadiness?.answerPolicy,
      deriveAnswerPolicy({ finalLabel, evidenceCount }),
    ),
    judgeUsed: Boolean(knownReadiness?.judgeCalls || knownReadiness?.judgeUsed),
    strategy: String(knownReadiness?.strategy || '') || null,
    configFingerprint: knownReadiness?.configFingerprint || null,
  }
}

export async function assessEvidenceState({
  question,
  session,
  subgoals = [],
  trace = null,
  knownReadiness = null,
  generate = null,
  strategy = null,
  signal = null,
}: {
  question?: unknown
  session?: unknown
  subgoals?: unknown
  trace?: RetrievalTrace | null
  knownReadiness?: unknown
  generate?: Generate | null
  strategy?: unknown
  signal?: AbortSignal | null
} = {}): Promise<EvidenceState> {
  if (!isLedger(session)) {
    throw new Error('assessEvidenceState requires an Evidence Ledger session')
  }
  const snapshot = session.getSnapshot()
  const known = asKnownReadiness(knownReadiness)
  const normalizedGoals = normalizeSubgoals(question, subgoals)
  const cacheKey = hashStable({
    sessionVersion: snapshot.sessionVersion,
    question: String(question || '').trim(),
    subgoals: normalizedGoals,
    knownReadiness: known
      ? {
        label: known.finalLabel || known.label || null,
        answerPolicy: known.answerPolicy || null,
        strategy: known.strategy || null,
      }
      : null,
  })
  const cached = session.getLatestAssessment()
  if (cached?.cacheKey === cacheKey) return { ...cached, cacheHit: true } as EvidenceState

  const evidence = snapshot.evidence || []
  let readiness: AssessmentReadiness
  if (known) {
    readiness = fromKnownReadiness(known, evidence.length)
  } else {
    const guardedGenerate: Generate | null = typeof generate === 'function'
      ? async (args) => {
        if (!session.consumeJudge()) throw new Error('evidence judge budget exceeded')
        return generate(args)
      }
      : null
    const evaluated = await evaluateEvidenceReadiness({
      question,
      rewrittenQuery: question,
      evidence,
      trace,
      generate: guardedGenerate,
      strategy,
      signal,
    })
    readiness = {
      ...evaluated,
      reason: evaluated.reason,
      missingAspects: evaluated.missingAspects,
      answerPolicy: deriveAnswerPolicy({
      finalLabel: evaluated.label,
      evidenceCount: evidence.length,
      }),
      judgeUsed: evaluated.judgeUsed,
      strategy: evaluated.strategy,
      configFingerprint: evaluated.configFingerprint,
    }
  }

  const evidenceUsesUnverifiedIndex = snapshot.freshness.tracked && evidence.some((item) => (
    item.freshnessStatus !== 'fresh'
    && !item.provenance?.some((entry) => entry.sourceTool === 'listDocuments')
  ))
  const evidenceDocumentIds = [...new Set(evidence.map((item) => item.noteId).filter(Boolean))]
  const unverifiedEvidenceDocumentIds = [...new Set(evidence
    .filter((item) => item.freshnessStatus !== 'fresh')
    .map((item) => item.noteId)
    .filter(Boolean))]
  const assessedFreshness: RetrievalFreshness = {
    ...snapshot.freshness,
    evidenceDocumentIds,
    unverifiedEvidenceDocumentIds,
  }
  const status = evidenceUsesUnverifiedIndex
    ? 'partial'
    : statusFromReadiness(readiness, evidence.length)
  const completeness = deriveCompleteness({
    question,
    attempts: snapshot.attempts,
    scope: snapshot.scope,
    freshness: assessedFreshness,
  })
  const answerPolicy = completeness.proven
    ? 'answer_from_evidence'
    : evidenceUsesUnverifiedIndex
      ? 'answer_supported_parts_only'
      : readiness.answerPolicy
  const freshnessWarning = evidenceUsesUnverifiedIndex
    ? ['引用证据来自尚未确认同步完成的索引，回答必须明确标注这一限制']
    : []
  const budgetStopped = snapshot.budget.exhausted === true || snapshot.budget.limitReached === true
  const budgetStopReason = snapshot.budget.exhaustionReason || snapshot.budget.limitReason
  const budgetWarning = budgetStopped
    ? [`任务预算已到停止上限（${budgetStopReason || 'unknown'}）；未覆盖部分不能解释为知识库中不存在相关内容`]
    : []
  const result: EvidenceState = {
    schemaVersion: EVIDENCE_STATE_SCHEMA_VERSION,
    sessionId: snapshot.sessionId,
    sessionVersion: snapshot.sessionVersion,
    status,
    answerPolicy,
    confidence: Math.min(
      evidenceUsesUnverifiedIndex ? 0.5 : 1,
      Math.max(0, Number(readiness.confidence) || 0),
    ),
    aspectCoverage: buildAspectCoverage(normalizedGoals, evidence, status),
    missingAspects: [
      ...(readiness.missingAspects || (status === 'partial' ? ['当前证据不足以完整回答'] : [])),
      ...freshnessWarning,
      ...budgetWarning,
    ],
    completeness,
    freshness: assessedFreshness,
    suggestedNextActions: budgetStopped
      ? []
      : makeSuggestedActions({
          status,
          readiness: { ...readiness, query: question },
          evidence,
          completeness,
        }),
    stopReason: status === 'sufficient' && !completeness.required && !evidenceUsesUnverifiedIndex
      ? 'sufficient'
      : completeness.proven
        ? 'exhaustive_complete'
        : budgetStopped
          ? 'budget_exhausted'
          : null,
    budgetExhaustedReason: budgetStopped
      ? budgetStopReason
      : null,
    budget: snapshot.budget,
    assessmentTrace: {
      judgeUsed: Boolean(readiness.judgeUsed),
      strategy: readiness.strategy || strategy || null,
      configFingerprint: readiness.configFingerprint || null,
      warnings: readiness.judgeError ? [readiness.judgeError] : [],
    },
    cacheKey,
    cacheHit: false,
  }
  if (typeof session.setLatestAssessment === 'function') session.setLatestAssessment(result)
  return result
}

export async function attachEvidenceState(result: RecordValue, {
  session,
  question,
  toolName,
  trace = null,
  readiness = null,
  generate = null,
  strategy = null,
  signal = null,
  attempt = null,
  total = null,
  truncated = null,
  exhaustive = false,
}: {
  session?: unknown
  question?: unknown
  toolName?: unknown
  trace?: unknown
  readiness?: unknown
  generate?: Generate | null
  strategy?: unknown
  signal?: AbortSignal | null
  attempt?: EvidenceAttempt | null
  total?: unknown
  truncated?: unknown
  exhaustive?: unknown
} = {}) {
  if (!isLedger(session)) return result
  const activeAttempt = attempt || session.beginAttempt({
    toolName,
    strategy,
    query: question,
  })
  const committed = session.commitAttempt(activeAttempt.attemptId, {
    status: result?.status === 'error' ? 'error' : result?.status === 'no_evidence' ? 'no_evidence' : 'ok',
    evidence: Array.isArray(result.evidence) ? result.evidence as EvidenceLedgerEvidence[] : [],
    trace,
    total,
    returned: Array.isArray(result.evidence) ? result.evidence.length : 0,
    truncated,
    exhaustive,
  })
  const assessmentTrace = isRecord(trace) ? trace as RetrievalTrace : null
  const evidenceState = await assessEvidenceState({
    question,
    session,
    trace: assessmentTrace,
    knownReadiness: readiness,
    generate,
    strategy,
    signal,
  })
  return {
    ...result,
    attempt: committed,
    freshness: evidenceState.freshness,
    evidenceState,
  }
}
