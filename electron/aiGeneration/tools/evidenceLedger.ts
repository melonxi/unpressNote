import { randomUUID } from 'node:crypto'
import {
  evidenceKey,
  hashStable,
  normalizeEvidenceItem,
  normalizeScope,
  normalizeString,
  scopeAllowsNote,
} from './evidenceContracts'
import {
  normalizeCatalog,
  type CatalogDocument,
  type RetrievalFreshnessStatus,
} from './knowledgeCatalog'
import type {
  EvidenceItem,
  EvidenceItemInput,
  KnowledgeScopeInput,
  NormalizedKnowledgeScope,
} from '../../../src/types/evidence'

type RecordValue = Record<string, unknown>

export interface EvidenceBudgets {
  maxToolCalls: number
  maxFollowUps: number
  maxRetrievalAttempts: number
  maxJudgeCalls: number
  maxContextReads: number
  maxEnumerationPages: number
  maxReadTokens: number
  maxFailedAttempts: number
  maxConsecutiveNoProgress: number
  deadlineMs: number | null
}

/**
 * Agent requests should be bounded by their model-step limit and wall-clock
 * deadline, not by a hand-authored quota for each retrieval primitive. The
 * ledger still records every counter in deadline_only mode for observability.
 *
 * The legacy enforce mode remains available to low-level tests and callers
 * that explicitly need a finite scan budget.
 */
export type EvidenceBudgetEnforcement = 'enforce' | 'deadline_only'

export type BudgetExhaustionReason =
  | 'tool_calls'
  | 'retrieval_attempts'
  | 'context_reads'
  | 'enumeration_pages'
  | 'read_tokens'
  | 'failed_attempts'
  | 'no_progress'
  | 'deadline'

export interface EvidenceBudgetProfile {
  id: string
  reason: string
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

export interface RetrievalFreshness {
  corpusRevision: string | null
  status: RetrievalFreshnessStatus
  tracked: boolean
  sourceRevision?: string | null
  indexRevision?: string | null
  staleDocumentIds: string[]
  syncingDocumentIds: string[]
  unknownDocumentIds: string[]
  evidenceDocumentIds: string[]
  unverifiedEvidenceDocumentIds: string[]
  documents: Array<{
    noteId: string
    sourceRevision: string | null
    indexRevision: string | null
    status: RetrievalFreshnessStatus
    syncStatus: string | null
  }>
}

export interface EvidenceAttempt {
  attemptId: string
  toolName: string
  strategy: string | null
  /** 扫描原文。完整性证明的"依据行"要把扫过的关键词展示给用户核对，哈希不够用。 */
  query: string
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
  profile: EvidenceBudgetProfile
  enforcement: EvidenceBudgetEnforcement
  toolCallsUsed: number
  maxToolCalls: number
  toolCallsRemaining: number
  retrievalAttemptsUsed: number
  maxRetrievalAttempts: number
  retrievalAttemptsRemaining: number
  judgeCallsUsed: number
  maxJudgeCalls: number
  judgeCallsRemaining: number
  contextReadsUsed: number
  maxContextReads: number
  contextReadsRemaining: number
  enumerationPagesUsed: number
  maxEnumerationPages: number
  enumerationPagesRemaining: number
  readTokensUsed: number
  maxReadTokens: number
  readTokensRemaining: number
  failedAttemptsUsed: number
  maxFailedAttempts: number
  failedAttemptsRemaining: number
  consecutiveNoProgress: number
  maxConsecutiveNoProgress: number
  deadlineRemainingMs: number | null
  /** Capacity has reached a hard stop, so prepareStep should stop offering tools. */
  limitReached: boolean
  limitReason: BudgetExhaustionReason | null
  /** A tool actually tried to run after a hard limit and was rejected. */
  rejectionOccurred: boolean
  /** Diagnostic only. Empty results do not consume or terminate the whole run. */
  noProgressThresholdReached: boolean
  exhausted: boolean
  exhaustionReason: BudgetExhaustionReason | null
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
  freshness: RetrievalFreshness
  latestAssessment: RecordValue | null
  toolResults: EvidenceToolResultTrace[]
}

export interface EvidenceToolResultTrace {
  toolName: string
  recordedAt: number
  result: RecordValue
}

export interface EvidenceRuntimeState {
  hasKnowledgeAttempt: boolean
  hasEvidence: boolean
  budgetExhausted: boolean
  noProgress: boolean
  deadlineExceeded: boolean
  stopReason: 'budget' | 'deadline' | 'no_progress' | null
  authorizedNoteIds: string[]
}

export interface EvidenceLedger {
  beginAttempt(input?: AttemptInput): EvidenceAttempt
  commitAttempt(attemptId: string, input?: CommitAttemptInput): EvidenceAttempt
  consumeAccess(request?: AccessRequest): AccessResult
  consumeJudge(): boolean
  failAttempt(attemptId: string, error: unknown, status?: string): EvidenceAttempt
  authorizeEvidence(evidence?: EvidenceItemInput[]): EvidenceItemInput[]
  authorizeNoteId(noteId: unknown): string
  getBudgetSnapshot(): EvidenceBudgetSnapshot
  getEvidence(): EvidenceLedgerEvidence[]
  getLatestAssessment(): RecordValue | null
  getRuntimeState(): EvidenceRuntimeState
  getSnapshot(): EvidenceLedgerSnapshot
  getAttempt(attemptId: string): EvidenceAttempt | null
  isAuthorized(noteId: unknown): boolean
  isInScope(noteId: unknown): boolean
  mapEvidence(evidence?: unknown, options?: MapEvidenceOptions): EvidenceLedgerEvidence[]
  recordReadTokens(content: unknown): number
  recordToolResult(toolName: unknown, result: unknown): void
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
  budgetEnforcement?: EvidenceBudgetEnforcement
  budgetProfile?: Partial<EvidenceBudgetProfile> | null
  question?: unknown
  catalog?: unknown
  now?: () => number
}

export interface AccessRequest {
  toolName?: unknown
  retrievalAttempts?: unknown
  contextReads?: unknown
  enumerationPages?: unknown
}

export interface AccessResult {
  ok: boolean
  initial: boolean
  followUpsUsed: number
  maxFollowUps: number
  reason: BudgetExhaustionReason | null
  budget: EvidenceBudgetSnapshot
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
  maxToolCalls: 3,
  maxFollowUps: 2,
  maxRetrievalAttempts: 6,
  maxJudgeCalls: 2,
  maxContextReads: 2,
  maxEnumerationPages: 2,
  maxReadTokens: 12_000,
  maxFailedAttempts: 2,
  maxConsecutiveNoProgress: 2,
  deadlineMs: null,
}

function isRetrievalTool(toolName: string): boolean {
  return ['groundedRetrieval', 'searchKnowledge', 'searchNotes', 'keywordSearchNotes', 'searchExact'].includes(toolName)
}

function isKnowledgeTool(toolName: string): boolean {
  return isRetrievalTool(toolName) || ['getContext', 'listDocuments', 'queryNodes'].includes(toolName)
}

function finiteNonNegative(value: unknown, fallback: number): number {
  const normalized = Number(value)
  return Number.isInteger(normalized) && normalized >= 0 ? normalized : fallback
}

export function normalizeBudgets(input: Partial<EvidenceBudgets> = {}): EvidenceBudgets {
  const explicitToolCalls = finiteNonNegative(input.maxToolCalls, -1)
  const explicitFollowUps = finiteNonNegative(input.maxFollowUps, -1)
  const maxToolCalls = explicitToolCalls >= 0
    ? explicitToolCalls
    : explicitFollowUps >= 0
      ? explicitFollowUps + 1
      : DEFAULT_BUDGETS.maxToolCalls
  return {
    maxToolCalls,
    maxFollowUps: Math.max(0, maxToolCalls - 1),
    maxRetrievalAttempts: finiteNonNegative(input.maxRetrievalAttempts, DEFAULT_BUDGETS.maxRetrievalAttempts),
    maxJudgeCalls: finiteNonNegative(input.maxJudgeCalls, DEFAULT_BUDGETS.maxJudgeCalls),
    maxContextReads: finiteNonNegative(input.maxContextReads, DEFAULT_BUDGETS.maxContextReads),
    maxEnumerationPages: finiteNonNegative(input.maxEnumerationPages, DEFAULT_BUDGETS.maxEnumerationPages),
    maxReadTokens: finiteNonNegative(input.maxReadTokens, DEFAULT_BUDGETS.maxReadTokens),
    maxFailedAttempts: finiteNonNegative(input.maxFailedAttempts, DEFAULT_BUDGETS.maxFailedAttempts),
    maxConsecutiveNoProgress: finiteNonNegative(input.maxConsecutiveNoProgress, DEFAULT_BUDGETS.maxConsecutiveNoProgress),
    deadlineMs: Number.isFinite(Number(input.deadlineMs)) && Number(input.deadlineMs) > 0 ? Number(input.deadlineMs) : null,
  }
}

export function estimateReadTokens(content: unknown): number {
  const text = String(content || '')
  const cjkCount = (text.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length
  const withoutCjk = text.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, ' ')
  const wordLike = withoutCjk.match(/[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/g) || []
  const nonCjkTokens = wordLike.reduce((total, token) => (
    total + (/^[A-Za-z0-9_]+$/.test(token) ? Math.max(1, Math.ceil(token.length / 4)) : 1)
  ), 0)
  return cjkCount + nonCjkTokens
}

function cloneEvidence(item: EvidenceLedgerEvidence): EvidenceLedgerEvidence {
  return {
    ...item,
    headingPath: Array.isArray(item.headingPath) ? [...item.headingPath] : [],
    retrievalMatches: Array.isArray(item.retrievalMatches)
      ? item.retrievalMatches.map((match) => ({ ...match as RecordValue }))
      : item.retrievalMatches,
    provenance: Array.isArray(item.provenance) ? item.provenance.map((entry) => ({ ...entry })) : [],
  }
}

function mergeRetrievalMatches(current: unknown, incoming: unknown): RecordValue[] {
  const merged = new Map<string, RecordValue>()
  for (const rawMatch of [
    ...(Array.isArray(current) ? current : []),
    ...(Array.isArray(incoming) ? incoming : []),
  ]) {
    if (!isRecord(rawMatch)) continue
    const queryId = normalizeString(rawMatch.queryId)
    if (!queryId) continue
    const subgoalId = normalizeString(rawMatch.subgoalId)
    const rank = Number(rawMatch.rank)
    const key = `${queryId}\u0000${subgoalId}`
    const previous = merged.get(key)
    if (!previous || (Number.isInteger(rank) && rank > 0 && rank < Number(previous.rank))) {
      merged.set(key, {
        ...rawMatch,
        queryId,
        ...(subgoalId ? { subgoalId } : {}),
      })
    }
  }
  return [...merged.values()]
}

function aggregateFreshness(
  documents: CatalogDocument[],
  corpusRevision: string | null,
  tracked: boolean,
): RetrievalFreshness {
  const normalized = documents.map((document) => ({
    noteId: document.id,
    sourceRevision: document.sourceRevision,
    indexRevision: document.indexRevision,
    status: document.freshnessStatus,
    syncStatus: document.syncStatus,
  }))
  const staleDocumentIds = normalized.filter((item) => item.status === 'stale').map((item) => item.noteId)
  const syncingDocumentIds = normalized.filter((item) => item.status === 'syncing').map((item) => item.noteId)
  const unknownDocumentIds = normalized.filter((item) => item.status === 'unknown').map((item) => item.noteId)
  const status: RetrievalFreshnessStatus = staleDocumentIds.length
    ? 'stale'
    : syncingDocumentIds.length
      ? 'syncing'
      : unknownDocumentIds.length || !tracked
        ? 'unknown'
        : 'fresh'
  return {
    corpusRevision,
    status,
    tracked,
    staleDocumentIds,
    syncingDocumentIds,
    unknownDocumentIds,
    evidenceDocumentIds: [],
    unverifiedEvidenceDocumentIds: [],
    documents: normalized,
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
  budgetEnforcement = 'enforce',
  budgetProfile = null,
  question = '',
  catalog = undefined,
  now = Date.now,
}: EvidenceLedgerOptions = {}): EvidenceLedger {
  // noteIdHint authorizes the currently selected note for follow-up reads, but
  // does not narrow the Agent's search scope. The renderer has historically
  // allowed searchNotes to return evidence from other notes in this case.
  const normalizedScope = normalizeScope({ scope })
  const limits = normalizeBudgets(budgets)
  const enforcement: EvidenceBudgetEnforcement = budgetEnforcement === 'deadline_only'
    ? 'deadline_only'
    : 'enforce'
  const normalizedBudgetProfile: EvidenceBudgetProfile = {
    id: normalizeString(budgetProfile?.id) || 'fixed',
    reason: normalizeString(budgetProfile?.reason) || '使用调用方提供的固定预算',
  }
  const sessionStartedAt = now()
  const normalizedCatalog = normalizeCatalog(catalog)
  const freshnessTracked = Array.isArray(catalog)
  const scopedCatalogDocuments: CatalogDocument[] = normalizedCatalog.documents.filter((document) => (
    scopeAllowsNote(normalizedScope, document.id)
  ))
  const expectedDocumentIds = normalizedScope.documentIds
    || (normalizedScope.noteId ? [normalizedScope.noteId] : [])
  const catalogDocumentIds = new Set(scopedCatalogDocuments.map((document) => document.id))
  for (const noteId of expectedDocumentIds) {
    if (catalogDocumentIds.has(noteId)) continue
    scopedCatalogDocuments.push({
      id: noteId,
      title: noteId,
      parentId: null,
      updatedAt: null,
      path: null,
      sourceRevision: null,
      indexRevision: null,
      freshnessStatus: 'unknown',
      syncStatus: null,
    })
  }
  const documentFreshness = new Map(scopedCatalogDocuments.map((document) => [document.id, document]))
  const freshness = aggregateFreshness(
    scopedCatalogDocuments,
    normalizedScope.corpusRevision || normalizedCatalog.corpusRevision || null,
    freshnessTracked,
  )
  const authorizedNoteIds = new Set<string>()
  if (noteIdHint) authorizedNoteIds.add(String(noteIdHint))
  if (normalizedScope.noteId) authorizedNoteIds.add(normalizedScope.noteId)
  for (const id of normalizedScope.documentIds || []) authorizedNoteIds.add(id)

  let toolCallsUsed = 0
  let citationCounter = 0
  let sessionVersion = 0
  let attemptCounter = 0
  let retrievalAttemptsUsed = 0
  let pendingRetrievalReservations = 0
  let judgeCallsUsed = 0
  let contextReadsUsed = 0
  let pendingContextReservations = 0
  let enumerationPagesUsed = 0
  let readTokensUsed = 0
  let failedAttemptsUsed = 0
  let consecutiveNoProgress = 0
  let currentAccessEvidenceCount: number | null = null
  let lastExhaustionReason: BudgetExhaustionReason | null = null
  let latestAssessment: RecordValue | null = null
  let activeQuestion = normalizeString(question)
  const evidenceItems: EvidenceLedgerEvidence[] = []
  const evidenceByCitationId = new Map<number, EvidenceLedgerEvidence>()
  const evidenceByKey = new Map<string, EvidenceLedgerEvidence>()
  const attempts: EvidenceAttempt[] = []
  const precountedAttempts = new WeakSet<EvidenceAttempt>()
  const toolResults: EvidenceToolResultTrace[] = []

  function touch() {
    sessionVersion += 1
  }

  function finalizePreviousAccess() {
    if (currentAccessEvidenceCount == null) return
    // Multiple tool calls from one model step may enter execute() in parallel.
    // Do not score an earlier access as "no progress" while its attempt is
    // still running; treat the parallel batch as one progress interval.
    if (attempts.some((attempt) => attempt.status === 'running')) return
    consecutiveNoProgress = evidenceItems.length > currentAccessEvidenceCount
      ? 0
      : consecutiveNoProgress + 1
    currentAccessEvidenceCount = null
  }

  function deadlineRemainingMs(): number | null {
    return limits.deadlineMs == null
      ? null
      : Math.max(0, limits.deadlineMs - Math.max(0, now() - sessionStartedAt))
  }

  function projectedNoProgress(): number {
    if (currentAccessEvidenceCount == null) return consecutiveNoProgress
    if (attempts.some((attempt) => attempt.status === 'running')) return consecutiveNoProgress
    return evidenceItems.length > currentAccessEvidenceCount
      ? 0
      : consecutiveNoProgress + 1
  }

  function deriveGlobalLimitReason(): BudgetExhaustionReason | null {
    if (deadlineRemainingMs() === 0) return 'deadline'
    if (enforcement === 'deadline_only') return null
    if (toolCallsUsed >= limits.maxToolCalls) return 'tool_calls'
    if (failedAttemptsUsed >= limits.maxFailedAttempts) return 'failed_attempts'
    return null
  }

  function getBudgetSnapshot(): EvidenceBudgetSnapshot {
    const limitReason = deriveGlobalLimitReason()
    const exhaustionReason = lastExhaustionReason || (limitReason === 'deadline' ? 'deadline' : null)
    const noProgressThresholdReached = enforcement === 'enforce'
      && limits.maxConsecutiveNoProgress > 0
      && projectedNoProgress() >= limits.maxConsecutiveNoProgress
    return {
      profile: { ...normalizedBudgetProfile },
      enforcement,
      toolCallsUsed,
      maxToolCalls: limits.maxToolCalls,
      toolCallsRemaining: Math.max(0, limits.maxToolCalls - toolCallsUsed),
      retrievalAttemptsUsed,
      maxRetrievalAttempts: limits.maxRetrievalAttempts,
      retrievalAttemptsRemaining: Math.max(0, limits.maxRetrievalAttempts - retrievalAttemptsUsed),
      judgeCallsUsed,
      maxJudgeCalls: limits.maxJudgeCalls,
      judgeCallsRemaining: Math.max(0, limits.maxJudgeCalls - judgeCallsUsed),
      contextReadsUsed,
      maxContextReads: limits.maxContextReads,
      contextReadsRemaining: Math.max(0, limits.maxContextReads - contextReadsUsed),
      enumerationPagesUsed,
      maxEnumerationPages: limits.maxEnumerationPages,
      enumerationPagesRemaining: Math.max(0, limits.maxEnumerationPages - enumerationPagesUsed),
      readTokensUsed,
      maxReadTokens: limits.maxReadTokens,
      readTokensRemaining: Math.max(0, limits.maxReadTokens - readTokensUsed),
      failedAttemptsUsed,
      maxFailedAttempts: limits.maxFailedAttempts,
      failedAttemptsRemaining: Math.max(0, limits.maxFailedAttempts - failedAttemptsUsed),
      consecutiveNoProgress: projectedNoProgress(),
      maxConsecutiveNoProgress: limits.maxConsecutiveNoProgress,
      deadlineRemainingMs: deadlineRemainingMs(),
      limitReached: Boolean(limitReason),
      limitReason,
      rejectionOccurred: lastExhaustionReason != null,
      noProgressThresholdReached,
      exhausted: Boolean(exhaustionReason),
      exhaustionReason,
    }
  }

  function consumeAccess(request: AccessRequest = {}): AccessResult {
    finalizePreviousAccess()
    const toolName = normalizeString(request.toolName)
    const requestedRetrievalAttempts = finiteNonNegative(
      request.retrievalAttempts,
      ['searchKnowledge', 'searchNotes', 'keywordSearchNotes', 'searchExact'].includes(toolName) ? 1 : 0,
    )
    const requestedContextReads = finiteNonNegative(
      request.contextReads,
      toolName === 'getContext' ? 1 : 0,
    )
    const requestedEnumerationPages = finiteNonNegative(
      request.enumerationPages,
      ['searchExact', 'listDocuments', 'queryNodes'].includes(toolName) ? 1 : 0,
    )
    const reason = deriveGlobalLimitReason()
      || (enforcement === 'enforce' && retrievalAttemptsUsed + requestedRetrievalAttempts > limits.maxRetrievalAttempts ? 'retrieval_attempts' : null)
      || (enforcement === 'enforce' && contextReadsUsed + requestedContextReads > limits.maxContextReads ? 'context_reads' : null)
      || (enforcement === 'enforce' && enumerationPagesUsed + requestedEnumerationPages > limits.maxEnumerationPages ? 'enumeration_pages' : null)
      || (enforcement === 'enforce' && requestedContextReads > 0 && readTokensUsed >= limits.maxReadTokens ? 'read_tokens' : null)
    if (reason) {
      lastExhaustionReason = reason
      return {
        ok: false,
        initial: toolCallsUsed === 0,
        followUpsUsed: Math.max(0, toolCallsUsed - 1),
        maxFollowUps: limits.maxFollowUps,
        reason,
        budget: getBudgetSnapshot(),
      }
    }
    lastExhaustionReason = null
    const initial = toolCallsUsed === 0
    toolCallsUsed += 1
    retrievalAttemptsUsed += requestedRetrievalAttempts
    pendingRetrievalReservations += requestedRetrievalAttempts
    contextReadsUsed += requestedContextReads
    pendingContextReservations += requestedContextReads
    enumerationPagesUsed += requestedEnumerationPages
    currentAccessEvidenceCount = toolName ? evidenceItems.length : null
    touch()
    return {
      ok: true,
      initial,
      followUpsUsed: Math.max(0, toolCallsUsed - 1),
      maxFollowUps: limits.maxFollowUps,
      reason: null,
      budget: getBudgetSnapshot(),
    }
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
        const mergedMatches = mergeRetrievalMatches(existing.retrievalMatches, item.retrievalMatches)
        if (mergedMatches.length) existing.retrievalMatches = mergedMatches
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
      const catalogDocument = documentFreshness.get(normalized.noteId)
      normalized.corpusRevision = freshness.corpusRevision
      normalized.sourceRevision = catalogDocument?.sourceRevision || null
      normalized.indexRevision = catalogDocument?.indexRevision || null
      normalized.freshnessStatus = catalogDocument?.freshnessStatus || 'unknown'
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
      query: normalizeString(query),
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
    if (isRetrievalTool(normalizedToolName) && pendingRetrievalReservations > 0) {
      pendingRetrievalReservations -= 1
      precountedAttempts.add(attempt)
    } else if (normalizedToolName === 'getContext' && pendingContextReservations > 0) {
      pendingContextReservations -= 1
      precountedAttempts.add(attempt)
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
    const wasRunning = attempt.status === 'running'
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
    if (wasRunning && !precountedAttempts.has(attempt) && isRetrievalTool(attempt.toolName)) retrievalAttemptsUsed += 1
    if (wasRunning && !precountedAttempts.has(attempt) && attempt.toolName === 'getContext') contextReadsUsed += 1
    touch()
    return { ...attempt, citationIds: [...attempt.citationIds] }
  }

  function failAttempt(attemptId: string, error: unknown, status = 'error'): EvidenceAttempt {
    const attempt = findAttempt(attemptId)
    if (!attempt) throw new Error(`Unknown evidence attempt: ${String(attemptId)}`)
    const wasRunning = attempt.status === 'running'
    attempt.status = status
    attempt.error = error instanceof Error ? error.message : String(error || status)
    attempt.elapsedMs = Math.max(0, now() - attempt.startedAt)
    if (wasRunning && !precountedAttempts.has(attempt) && isRetrievalTool(attempt.toolName)) retrievalAttemptsUsed += 1
    if (wasRunning && !precountedAttempts.has(attempt) && attempt.toolName === 'getContext') contextReadsUsed += 1
    if (wasRunning) failedAttemptsUsed += 1
    touch()
    return { ...attempt, citationIds: [...attempt.citationIds] }
  }

  function consumeJudge() {
    if (
      deadlineRemainingMs() === 0
      || (enforcement === 'enforce' && judgeCallsUsed >= limits.maxJudgeCalls)
    ) return false
    judgeCallsUsed += 1
    touch()
    return true
  }

  function recordReadTokens(content: unknown): number {
    const tokens = estimateReadTokens(content)
    readTokensUsed += tokens
    touch()
    return tokens
  }

  function setLatestAssessment(assessment: unknown): void {
    latestAssessment = isRecord(assessment) ? { ...assessment } : null
  }

  function recordToolResult(toolName: unknown, result: unknown): void {
    const normalizedToolName = normalizeString(toolName) || 'unknown'
    const normalizedResult = isRecord(result) ? result : {}
    toolResults.push({
      toolName: normalizedToolName,
      recordedAt: now(),
      result: { ...normalizedResult },
    })
    touch()
  }

  function getRuntimeState(): EvidenceRuntimeState {
    const budget = getBudgetSnapshot()
    const stopReason = budget.limitReason === 'deadline'
      ? 'deadline'
      : budget.limitReached || budget.exhausted
          ? 'budget'
          : null
    return {
      hasKnowledgeAttempt: attempts.some((attempt) => isKnowledgeTool(attempt.toolName)),
      hasEvidence: evidenceItems.length > 0,
      budgetExhausted: budget.limitReached || budget.exhausted,
      noProgress: budget.noProgressThresholdReached,
      deadlineExceeded: budget.limitReason === 'deadline',
      stopReason,
      authorizedNoteIds: [...authorizedNoteIds].sort(),
    }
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

  function snapshot() {
    const evidenceDocumentIds = [...new Set(evidenceItems.map((item) => item.noteId).filter(Boolean))]
    const unverifiedEvidenceDocumentIds = [...new Set(evidenceItems
      .filter((item) => item.freshnessStatus !== 'fresh')
      .map((item) => item.noteId)
      .filter(Boolean))]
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
      freshness: {
        ...freshness,
        staleDocumentIds: [...freshness.staleDocumentIds],
        syncingDocumentIds: [...freshness.syncingDocumentIds],
        unknownDocumentIds: [...freshness.unknownDocumentIds],
        evidenceDocumentIds,
        unverifiedEvidenceDocumentIds,
        documents: freshness.documents.map((document) => ({ ...document })),
      },
      latestAssessment: latestAssessment ? { ...latestAssessment } : null,
      toolResults: toolResults.map((entry) => ({
        toolName: entry.toolName,
        recordedAt: entry.recordedAt,
        result: { ...entry.result },
      })),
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
    getRuntimeState,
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
    recordReadTokens,
    recordToolResult,
    setQuestion,
    setLatestAssessment,
    get citationCount() { return citationCounter },
    get followUpsUsed() { return Math.max(0, toolCallsUsed - 1) },
    get initialAccessConsumed() { return toolCallsUsed > 0 },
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
