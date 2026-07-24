import { randomUUID } from 'node:crypto'
import {
  evidenceKey,
  hashStable,
  normalizeEvidenceItem,
  normalizeScope,
  normalizeString,
  scopeAllowsNote,
} from './evidenceContracts'
import type {
  EvidenceItem,
  EvidenceItemInput,
  KnowledgeScopeInput,
  NormalizedKnowledgeScope,
} from '../../../src/types/evidence'

type RecordValue = Record<string, unknown>

export interface EvidenceBudgets {
  maxFollowUps: number
  maxRetrievalAttempts: number
  maxJudgeCalls: number
  maxContextReads: number
  deadlineMs: number | null
}

export interface EvidenceProvenance {
  sourceTool: string | null
  attemptId: string | null
}

export interface EvidenceProof {
  kind: string
  intentHash: string
  subjectHash: string | null
  filtersHash: string | null
  scopeHash: string
  corpusRevision: string
  offset: number
}

export interface EvidenceLedgerEvidence extends EvidenceItem {
  provenance: EvidenceProvenance[]
  localId?: number | null
  evidenceKey?: string
}

export interface EvidenceAttempt {
  attemptId: string
  toolName: string
  strategy: string | null
  queryHash: string
  filtersHash: string
  startedAt: number
  elapsedMs: number | null
  status: string
  returned: number
  total: number | null
  truncated: boolean | null
  exhaustive: boolean
  citationIds: number[]
  proof: EvidenceProof | null
  trace: unknown
  error: string | null
}

export interface EvidenceBudgetSnapshot {
  toolCallsRemaining: number
  retrievalAttemptsRemaining: number
  judgeCallsRemaining: number
  contextReadsRemaining: number
  deadlineRemainingMs: number | null
}

export interface EvidenceLedgerSnapshot {
  schemaVersion: 1
  sessionId: string
  sessionVersion: number
  question: string
  scope: NormalizedKnowledgeScope
  authorizedNoteIds: string[]
  evidence: EvidenceLedgerEvidence[]
  attempts: EvidenceAttempt[]
  budget: EvidenceBudgetSnapshot
  latestAssessment: RecordValue | null
}

export interface EvidenceLedger {
  beginAttempt(input?: AttemptInput): EvidenceAttempt
  commitAttempt(attemptId: string, input?: CommitAttemptInput): EvidenceAttempt
  consumeAccess(): AccessResult
  consumeJudge(): boolean
  failAttempt(attemptId: string, error: unknown, status?: string): EvidenceAttempt
  authorizeEvidence(evidence?: EvidenceItemInput[]): EvidenceItemInput[]
  authorizeNoteId(noteId: unknown): string
  getBudgetSnapshot(): EvidenceBudgetSnapshot
  getEvidence(): EvidenceLedgerEvidence[]
  getLatestAssessment(): RecordValue | null
  getSnapshot(): EvidenceLedgerSnapshot
  getAttempt(attemptId: string): EvidenceAttempt | null
  isAuthorized(noteId: unknown): boolean
  isInScope(noteId: unknown): boolean
  mapEvidence(evidence?: unknown, options?: MapEvidenceOptions): EvidenceLedgerEvidence[]
  setQuestion(question: unknown, options?: { overwrite?: boolean }): string
  setLatestAssessment(assessment: unknown): void
  readonly citationCount: number
  readonly followUpsUsed: number
  readonly initialAccessConsumed: boolean
  readonly authorizedNoteIds: Set<string>
  readonly sessionId: string
  readonly sessionVersion: number
  readonly question: string
  readonly scope: NormalizedKnowledgeScope
  readonly maxFollowUps: number
}

export interface EvidenceLedgerOptions {
  sessionId?: string
  noteIdHint?: string | null
  scope?: KnowledgeScopeInput | null
  budgets?: Partial<EvidenceBudgets>
  question?: unknown
  now?: () => number
}

interface AccessResult {
  ok: boolean
  initial: boolean
  followUpsUsed: number
  maxFollowUps: number
}

interface AttemptInput {
  toolName?: unknown
  strategy?: unknown
  query?: unknown
  filters?: unknown
  proof?: unknown
}

interface CommitAttemptInput {
  status?: string
  evidence?: EvidenceLedgerEvidence[]
  trace?: unknown
  total?: unknown
  returned?: unknown
  truncated?: unknown
  exhaustive?: unknown
}

interface MapEvidenceOptions {
  sourceTool?: unknown
  attemptId?: unknown
}

function isRecord(value: unknown): value is RecordValue {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export const DEFAULT_BUDGETS: EvidenceBudgets = {
  maxFollowUps: 2,
  maxRetrievalAttempts: 6,
  maxJudgeCalls: 2,
  maxContextReads: 2,
  deadlineMs: null,
}

function finiteNonNegative(value: unknown, fallback: number): number {
  const normalized = Number(value)
  return Number.isInteger(normalized) && normalized >= 0 ? normalized : fallback
}

export function normalizeBudgets(input: Partial<EvidenceBudgets> = {}): EvidenceBudgets {
  return {
    maxFollowUps: finiteNonNegative(input.maxFollowUps, DEFAULT_BUDGETS.maxFollowUps),
    maxRetrievalAttempts: finiteNonNegative(input.maxRetrievalAttempts, DEFAULT_BUDGETS.maxRetrievalAttempts),
    maxJudgeCalls: finiteNonNegative(input.maxJudgeCalls, DEFAULT_BUDGETS.maxJudgeCalls),
    maxContextReads: finiteNonNegative(input.maxContextReads, DEFAULT_BUDGETS.maxContextReads),
    deadlineMs: Number.isFinite(Number(input.deadlineMs)) && Number(input.deadlineMs) > 0 ? Number(input.deadlineMs) : null,
  }
}

function cloneEvidence(item: EvidenceLedgerEvidence): EvidenceLedgerEvidence {
  return {
    ...item,
    headingPath: Array.isArray(item.headingPath) ? [...item.headingPath] : [],
    provenance: Array.isArray(item.provenance) ? item.provenance.map((entry) => ({ ...entry })) : [],
  }
}

function normalizeProof(proof: unknown): EvidenceProof | null {
  if (!isRecord(proof)) return null
  const kind = normalizeString(proof.kind)
  const intentHash = normalizeString(proof.intentHash)
  const subjectHash = normalizeString(proof.subjectHash)
  const filtersHash = normalizeString(proof.filtersHash)
  const scopeHash = normalizeString(proof.scopeHash)
  const corpusRevision = normalizeString(proof.corpusRevision)
  const offset = Number(proof.offset)
  if (!kind || !intentHash || !scopeHash || !corpusRevision || !Number.isInteger(offset) || offset < 0) return null
  return {
    kind,
    intentHash,
    subjectHash: subjectHash || null,
    filtersHash: filtersHash || null,
    scopeHash,
    corpusRevision,
    offset,
  }
}

export function createEvidenceLedger({
  sessionId = randomUUID(),
  noteIdHint = null,
  scope = null,
  budgets = {},
  question = '',
  now = Date.now,
}: EvidenceLedgerOptions = {}): EvidenceLedger {
  // noteIdHint authorizes the currently selected note for follow-up reads, but
  // does not narrow the Agent's search scope. The renderer has historically
  // allowed searchNotes to return evidence from other notes in this case.
  const normalizedScope = normalizeScope({ scope })
  const limits = normalizeBudgets({ ...budgets, maxFollowUps: budgets.maxFollowUps })
  const authorizedNoteIds = new Set<string>()
  if (noteIdHint) authorizedNoteIds.add(String(noteIdHint))
  if (normalizedScope.noteId) authorizedNoteIds.add(normalizedScope.noteId)
  for (const id of normalizedScope.documentIds || []) authorizedNoteIds.add(id)

  let initialAccessConsumed = false
  let followUpsUsed = 0
  let citationCounter = 0
  let sessionVersion = 0
  let attemptCounter = 0
  let retrievalAttemptsUsed = 0
  let judgeCallsUsed = 0
  let contextReadsUsed = 0
  let latestAssessment: RecordValue | null = null
  let activeQuestion = normalizeString(question)
  const evidenceItems: EvidenceLedgerEvidence[] = []
  const evidenceByCitationId = new Map<number, EvidenceLedgerEvidence>()
  const evidenceByKey = new Map<string, EvidenceLedgerEvidence>()
  const attempts: EvidenceAttempt[] = []

  function touch() {
    sessionVersion += 1
  }

  function consumeAccess() {
    if (!initialAccessConsumed) {
      initialAccessConsumed = true
      return { ok: true, initial: true, followUpsUsed, maxFollowUps: limits.maxFollowUps }
    }
    if (followUpsUsed >= limits.maxFollowUps) {
      return { ok: false, initial: false, followUpsUsed, maxFollowUps: limits.maxFollowUps }
    }
    followUpsUsed += 1
    return { ok: true, initial: false, followUpsUsed, maxFollowUps: limits.maxFollowUps }
  }

  function authorizeNoteId(noteId: unknown): string {
    const normalized = normalizeString(noteId)
    if (normalized) authorizedNoteIds.add(normalized)
    return normalized
  }

  function authorizeEvidence(evidence: EvidenceItemInput[] = []): EvidenceItemInput[] {
    for (const item of evidence) authorizeNoteId(item?.noteId)
    return evidence
  }

  function mapEvidence(evidence: unknown = [], options: MapEvidenceOptions = {}): EvidenceLedgerEvidence[] {
    // Tool parameters and retrieval backends are not trusted to enlarge a
    // frozen document-set scope. Out-of-scope hits never obtain a citation or
    // read authorization in this session.
    const scopedEvidence = (Array.isArray(evidence) ? evidence : [])
      .filter((item) => scopeAllowsNote(normalizedScope, (item as EvidenceItemInput | null | undefined)?.noteId)) as EvidenceItemInput[]
    const mapped: EvidenceLedgerEvidence[] = []
    const mappedKeys = new Set()
    let addedEvidence = false
    for (const item of authorizeEvidence(scopedEvidence)) {
      const localId = item?.citationId ?? null
      const candidate = normalizeEvidenceItem(item, {
        citationId: 0,
        sourceTool: normalizeString(options.sourceTool) || null,
        attemptId: normalizeString(options.attemptId) || null,
        scopeHash: normalizedScope.scopeHash,
      })
      const key = evidenceKey(candidate)
      const provenance = {
        sourceTool: normalizeString(options.sourceTool) || null,
        attemptId: normalizeString(options.attemptId) || null,
      }
      const existing = evidenceByKey.get(key)
      if (existing) {
        const alreadyRecorded = existing.provenance.some((entry) => (
          entry.sourceTool === provenance.sourceTool && entry.attemptId === provenance.attemptId
        ))
        if (!alreadyRecorded) existing.provenance.push(provenance)
        if (!mappedKeys.has(key)) {
          mappedKeys.add(key)
          mapped.push(existing)
        }
        continue
      }
      const citationId = ++citationCounter
      const normalized = normalizeEvidenceItem(item, {
        citationId,
        sourceTool: normalizeString(options.sourceTool) || null,
        attemptId: normalizeString(options.attemptId) || null,
        scopeHash: normalizedScope.scopeHash,
      }) as EvidenceLedgerEvidence
      normalized.provenance = [provenance]
      Object.defineProperty(normalized, 'localId', {
        value: localId,
        enumerable: false,
        configurable: true,
      })
      Object.defineProperty(normalized, 'evidenceKey', {
        value: key,
        enumerable: false,
        configurable: true,
      })
      evidenceItems.push(normalized)
      evidenceByCitationId.set(citationId, normalized)
      evidenceByKey.set(key, normalized)
      mappedKeys.add(key)
      mapped.push(normalized)
      addedEvidence = true
    }
    if (addedEvidence) touch()
    return mapped
  }

  function beginAttempt({ toolName, strategy = null, query = '', filters = null, proof = null }: AttemptInput = {}): EvidenceAttempt {
    const normalizedToolName = normalizeString(toolName) || 'unknown'
    const attempt = {
      attemptId: `attempt-${++attemptCounter}`,
      toolName: normalizedToolName,
      strategy: normalizeString(strategy) || null,
      queryHash: hashStable(normalizeString(query)),
      filtersHash: hashStable(filters || {}),
      startedAt: now(),
      elapsedMs: null,
      status: 'running',
      returned: 0,
      total: null,
      truncated: null,
      exhaustive: false,
      citationIds: [],
      proof: normalizeProof(proof),
      trace: null,
      error: null,
    }
    attempts.push(attempt)
    touch()
    return attempt
  }

  function findAttempt(attemptId: string): EvidenceAttempt | null {
    return attempts.find((attempt) => attempt.attemptId === attemptId) || null
  }

  function commitAttempt(attemptId: string, {
    status = 'ok',
    evidence = [],
    trace = null,
    total = null,
    returned = null,
    truncated = null,
    exhaustive = false,
  }: CommitAttemptInput = {}): EvidenceAttempt {
    const attempt = findAttempt(attemptId)
    if (!attempt) throw new Error(`Unknown evidence attempt: ${String(attemptId)}`)
    attempt.status = status
    attempt.elapsedMs = Math.max(0, now() - attempt.startedAt)
    const normalizedReturned = Number(returned)
    const normalizedTotal = Number(total)
    attempt.returned = Number.isInteger(normalizedReturned) ? normalizedReturned : Array.isArray(evidence) ? evidence.length : 0
    attempt.total = Number.isInteger(normalizedTotal) && normalizedTotal >= 0 ? normalizedTotal : null
    attempt.truncated = typeof truncated === 'boolean' ? truncated : null
    attempt.exhaustive = Boolean(exhaustive)
    attempt.citationIds = (Array.isArray(evidence) ? evidence : [])
      .map((item) => Number(item?.citationId))
      .filter(Number.isInteger)
    attempt.trace = trace || null
    if (['groundedRetrieval', 'searchKnowledge', 'searchNotes', 'keywordSearchNotes', 'searchExact'].includes(attempt.toolName)) {
      retrievalAttemptsUsed += 1
    }
    if (['readNote', 'getContext'].includes(attempt.toolName)) contextReadsUsed += 1
    touch()
    return { ...attempt, citationIds: [...attempt.citationIds] }
  }

  function failAttempt(attemptId: string, error: unknown, status = 'error'): EvidenceAttempt {
    const attempt = findAttempt(attemptId)
    if (!attempt) throw new Error(`Unknown evidence attempt: ${String(attemptId)}`)
    attempt.status = status
    attempt.error = error instanceof Error ? error.message : String(error || status)
    attempt.elapsedMs = Math.max(0, now() - attempt.startedAt)
    touch()
    return { ...attempt, citationIds: [...attempt.citationIds] }
  }

  function consumeJudge() {
    if (judgeCallsUsed >= limits.maxJudgeCalls) return false
    judgeCallsUsed += 1
    touch()
    return true
  }

  function setLatestAssessment(assessment: unknown): void {
    latestAssessment = isRecord(assessment) ? { ...assessment } : null
  }

  function setQuestion(questionText: unknown, { overwrite = true }: { overwrite?: boolean } = {}): string {
    const normalized = normalizeString(questionText)
    if (!normalized || (!overwrite && activeQuestion)) return activeQuestion
    if (normalized !== activeQuestion) {
      activeQuestion = normalized
      latestAssessment = null
      touch()
    }
    return activeQuestion
  }

  function getBudgetSnapshot() {
    return {
      toolCallsRemaining: Math.max(0, limits.maxFollowUps - followUpsUsed),
      retrievalAttemptsRemaining: Math.max(0, limits.maxRetrievalAttempts - retrievalAttemptsUsed),
      judgeCallsRemaining: Math.max(0, limits.maxJudgeCalls - judgeCallsUsed),
      contextReadsRemaining: Math.max(0, limits.maxContextReads - contextReadsUsed),
      deadlineRemainingMs: limits.deadlineMs == null ? null : Math.max(0, limits.deadlineMs - (now() - attempts[0]?.startedAt || 0)),
    }
  }

  function snapshot() {
    return {
      schemaVersion: 1 as const,
      sessionId,
      sessionVersion,
      question: activeQuestion,
      scope: { ...normalizedScope, documentIds: normalizedScope.documentIds ? [...normalizedScope.documentIds] : undefined },
      authorizedNoteIds: [...authorizedNoteIds].sort(),
      evidence: evidenceItems.map(cloneEvidence),
      attempts: attempts.map((attempt) => ({
        ...attempt,
        citationIds: [...attempt.citationIds],
        proof: attempt.proof ? { ...attempt.proof } : null,
      })),
      budget: getBudgetSnapshot(),
      latestAssessment: latestAssessment ? { ...latestAssessment } : null,
    }
  }

  function isAuthorized(noteId: unknown): boolean {
    const normalized = normalizeString(noteId)
    if (!normalized) return false
    return authorizedNoteIds.has(normalized) && scopeAllowsNote(normalizedScope, normalized)
  }

  function isInScope(noteId: unknown): boolean {
    return scopeAllowsNote(normalizedScope, noteId)
  }

  return {
    beginAttempt,
    commitAttempt,
    consumeAccess,
    consumeJudge,
    failAttempt,
    authorizeEvidence,
    authorizeNoteId,
    getBudgetSnapshot,
    getEvidence: () => evidenceItems.map(cloneEvidence),
    getLatestAssessment: () => latestAssessment ? { ...latestAssessment } : null,
    getSnapshot: snapshot,
    getAttempt: (attemptId) => {
      const attempt = findAttempt(attemptId)
      return attempt ? {
        ...attempt,
        citationIds: [...attempt.citationIds],
        proof: attempt.proof ? { ...attempt.proof } : null,
      } : null
    },
    isAuthorized,
    isInScope,
    mapEvidence,
    setQuestion,
    setLatestAssessment,
    get citationCount() { return citationCounter },
    get followUpsUsed() { return followUpsUsed },
    get initialAccessConsumed() { return initialAccessConsumed },
    get authorizedNoteIds() { return new Set<string>(authorizedNoteIds) },
    get sessionId() { return sessionId },
    get sessionVersion() { return sessionVersion },
    get question() { return activeQuestion },
    get scope() {
      return {
        ...normalizedScope,
        documentIds: normalizedScope.documentIds ? [...normalizedScope.documentIds] : undefined,
      }
    },
    get maxFollowUps() { return limits.maxFollowUps },
  }
}
