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
type AssessmentStatus = 'sufficient' | 'partial' | 'no_evidence'

export interface CompletenessIntent {
  required: boolean
  coverage?: 'count' | 'items'
}

export interface CompletenessProofScan {
  toolName: string
  query: string
  total: number | null
}

export interface CompletenessState {
  required: boolean
  proven: boolean
  coverage?: 'count' | 'items'
  proofAttemptIds: string[]
  /** 支撑证明的穷尽扫描清单，守卫用它生成可核对的依据行。 */
  proofScans: CompletenessProofScan[]
  scopeHash: string | null
  proofKind?: string | null
  truncated: boolean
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

export const COMPLETENESS_INTENT = /所有|全部|一共|总共|多少[篇个条项种]|几个|哪些(?:笔记|文档|文章|任务|待办|表格|代码块|标题)|有没有|是否(?:写过|记录|提到|包含|存在)|没有任何|没有一[个条篇项种]|不存在|未发现|未找到|找不到|零个|0\s*个|\b(?:all|every|total|none|zero|not\s+found|does\s+not\s+exist|no\s+(?:notes?|documents?|tasks?|matches?)|did\s+(?:the\s+)?(?:notes?|documents?)\s+mention|is\s+there)\b/i

/*
 * 问题侧推断只回答一件事：这个问题是不是在问"存在性/全量"（required），
 * 以及要的是数量还是清单（coverage）。
 *
 * 它不再猜"用户想让哪种工具、扫哪个关键词"（旧 kind/subjectHash/intentHash）：
 * 那套推断要和工具侧 proof 哈希配对成功才算证明，而"有没有写过 X"这类常见问法
 * 推不出锚点（kind: null），从结构上就永远无法证明——模型明明做了全库穷尽扫描、
 * 结论正确，仍被判"没证明"整段替换。证明的裁判权移交给台账（deriveCompleteness
 * 只看确实完成了哪些穷尽扫描），扫描对象是否切题由守卫附上依据行交给读者核对。
 */
export function inferCompletenessIntent(question: unknown): CompletenessIntent {
  const text = normalizeString(question)
  if (!COMPLETENESS_INTENT.test(text)) return { required: false }
  const requestsItems = /列出|罗列|枚举|分别(?:是|为|有哪些|什么)|哪些|各自|具体(?:是|为|有哪些|什么)|\b(?:list|enumerate|which|what\s+are)\b/i.test(text)
  const coverage = !requestsItems && /多少[篇个条项种]|几个|几篇|数量|数目|\bhow\s+many\b|\bnumber\s+of\b|\btotal\s+count\b/i.test(text)
    ? 'count'
    : 'items'
  return { required: true, coverage }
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
      proofScans: [],
      scopeHash: scope?.scopeHash || null,
      truncated: false,
      reason: 'not_required',
    }
  }
  // 只认台账事实：当前 scope 内确实跑完的穷尽扫描。proof 里的哈希只用来把
  // 同一次扫描的多页分组、校验分页连续性，不再和问题侧推断配对。
  const matching = (Array.isArray(attempts) ? attempts : []).filter((attempt): attempt is EvidenceAttempt => {
    const proof = attempt?.proof
    return proof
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
      subjectHash: proof.subjectHash,
      filtersHash: proof.filtersHash,
      scopeHash: proof.scopeHash,
      corpusRevision: proof.corpusRevision,
    })
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)?.push(attempt)
  }
  const completedGroups: EvidenceAttempt[][] = []
  if (intent.coverage === 'count') {
    const countProof = matching.find((attempt) => attempt.proof?.offset === 0)
    if (countProof) completedGroups.push([countProof])
  }
  if (!completedGroups.length) {
    for (const group of groups.values()) {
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
        completedGroups.push(ordered)
      }
    }
  }
  const completed = completedGroups.length ? completedGroups.flat() : null
  const proofAttemptIds = completed ? completed.map((attempt) => attempt.attemptId) : []
  const proofScans: CompletenessProofScan[] = completedGroups.map((group) => ({
    toolName: String(group[0]?.toolName || ''),
    query: String(group[0]?.query || ''),
    total: Number.isInteger(group[0]?.total) ? Number(group[0]?.total) : null,
  }))
  // 目录枚举不读笔记正文，索引新旧不影响其结论；其余扫描要求索引已同步。
  const proofKind = completedGroups[0]?.[0]?.proof?.kind ?? null
  const freshnessVerified = (completedGroups.length > 0
    && completedGroups.every((group) => group[0]?.proof?.kind === 'document-enumeration'))
    || !freshness?.tracked
    || freshness.status === 'fresh'
  return {
    required: true,
    proven: Boolean(completed) && freshnessVerified,
    coverage: intent.coverage,
    proofAttemptIds: freshnessVerified ? proofAttemptIds : [],
    proofScans: freshnessVerified ? proofScans : [],
    scopeHash: scope?.scopeHash || null,
    proofKind,
    truncated: !completed && matching.some((attempt) => attempt.truncated === true),
    reason: completed && !freshnessVerified
      ? 'unverified_index_freshness'
      : completed && intent.coverage === 'count'
        ? 'exhaustive_count_proof'
        : completed
          ? 'bound_paginated_exhaustive_proof'
          : 'missing_bound_exhaustive_proof',
  }
}

function statusFromReadiness(readiness: Pick<AssessmentReadiness, 'label'> | null, evidenceCount: number): AssessmentStatus {
  const label = readiness?.label || null
  if (!evidenceCount || label === 'no_evidence') return 'no_evidence'
  if (label === 'enough') return 'sufficient'
  return 'partial'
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
