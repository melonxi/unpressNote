import type {
  BudgetExhaustionReason,
  EvidenceBudgetSnapshot,
  EvidenceLedger,
  EvidenceLedgerEvidence,
  RetrievalFreshness,
} from './evidenceLedger'

type RecordValue = Record<string, unknown>

export type KnowledgeCoverage = 'top_k' | 'context_window' | 'exhaustive'
export type KnowledgeObservationStatus = 'success' | 'partial' | 'error'
export type KnowledgeErrorCode =
  | 'INVALID_ARGUMENT'
  | 'INVALID_CURSOR'
  | 'OUT_OF_SCOPE'
  | 'NOT_FOUND'
  | 'BUDGET_EXCEEDED'
  | 'DEADLINE_EXCEEDED'
  | 'RETRIEVAL_FAILED'

export interface ModelEvidenceItem {
  citationId: number
  noteId: string
  noteTitle: string
  location?: string
  text: string
  anchor?: {
    chunkId: string
  }
  freshness: 'fresh' | 'stale' | 'syncing' | 'unknown'
}

export interface KnowledgeObservation {
  schemaVersion: 3
  status: KnowledgeObservationStatus
  data: {
    coverage: KnowledgeCoverage
    items: ModelEvidenceItem[]
    total?: number
    nextCursor?: string
    complete?: boolean
    /** Present on a split context read: what is still unread, so the model can judge the gap without paging to find out. */
    unread?: { chunks: number; headings: string[] }
    matchStatus?: 'matches' | 'zero_matches' | 'no_relevant_candidates' | 'too_many_matches'
    citationPolicy?: 'cite_returned_items' | 'no_citation_for_zero_matches' | 'no_citation_for_no_relevant_candidates'
  }
  warnings: Array<{
    code: 'STALE_INDEX' | 'SYNCING_INDEX' | 'UNKNOWN_FRESHNESS' | 'BUDGET_LOW'
    message: string
  }>
  error?: {
    code: KnowledgeErrorCode
    message: string
    retryable: boolean
    correction?: string
  }
  limits: {
    /** Present only for legacy sessions that explicitly enforce tool quotas. */
    toolCallsRemaining?: number
    stopReason?: 'budget' | 'deadline' | 'no_progress'
  }
}

interface ModelObservationOptions {
  coverage: KnowledgeCoverage
  toolName: string
  session?: Pick<
    EvidenceLedger,
    'getBudgetSnapshot' | 'getSnapshot' | 'recordToolResult'
  > | null
}

function asRecord(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as RecordValue
    : {}
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function integerValue(value: unknown): number | null {
  const normalized = Number(value)
  return Number.isInteger(normalized) && normalized >= 0 ? normalized : null
}

function freshnessStatus(value: unknown): ModelEvidenceItem['freshness'] {
  return value === 'fresh' || value === 'stale' || value === 'syncing'
    ? value
    : 'unknown'
}

function evidenceLocation(item: RecordValue): string {
  const direct = stringValue(item.location) || stringValue(item.headingLabel)
  if (direct) return direct
  const headingPath = asArray(item.headingPath).map(String).filter(Boolean)
  return headingPath.join(' / ')
}

function projectEvidence(
  value: unknown,
  fallbackFreshness: ModelEvidenceItem['freshness'],
): ModelEvidenceItem | null {
  const item = asRecord(value) as EvidenceLedgerEvidence & RecordValue
  const citationId = Number(item.citationId)
  const noteId = stringValue(item.noteId)
  if (!Number.isInteger(citationId) || citationId <= 0 || !noteId) return null
  const text = stringValue(item.content)
    || stringValue(item.text)
    || stringValue(item.preview)
    || stringValue(item.noteTitle)
  const noteTitle = stringValue(item.noteTitle) || stringValue(item.source) || noteId
  const location = evidenceLocation(item)
  const chunkId = stringValue(item.chunkId)
  return {
    citationId,
    noteId,
    noteTitle,
    ...(location ? { location } : {}),
    text,
    ...(chunkId ? { anchor: { chunkId } } : {}),
    freshness: freshnessStatus(item.freshnessStatus || fallbackFreshness),
  }
}

function rawStatus(result: RecordValue): string {
  const execution = asRecord(result.execution)
  return stringValue(execution.status) || stringValue(result.status)
}

function firstExecutionError(result: RecordValue): RecordValue {
  const errors = asArray(asRecord(result.execution).errors)
  return asRecord(errors[0])
}

function normalizeErrorCode(code: unknown, status: string, budget?: EvidenceBudgetSnapshot): KnowledgeErrorCode {
  const normalized = stringValue(code).toUpperCase()
  if (normalized === 'INVALID_ARGUMENT') return 'INVALID_ARGUMENT'
  if (normalized === 'INVALID_CURSOR' || status === 'invalid_cursor') return 'INVALID_CURSOR'
  if (
    normalized === 'OUT_OF_SCOPE'
    || normalized === 'NOTE_OUT_OF_SCOPE'
    || status === 'forbidden_note_id'
  ) return 'OUT_OF_SCOPE'
  if (normalized === 'NOT_FOUND' || status === 'not_found') return 'NOT_FOUND'
  if (normalized === 'DEADLINE_EXCEEDED' || normalized.includes('DEADLINE')) return 'DEADLINE_EXCEEDED'
  if (
    normalized === 'BUDGET_EXCEEDED'
    || normalized.startsWith('BUDGET_')
    || status === 'budget_exceeded'
  ) {
    return budget?.exhaustionReason === 'deadline' ? 'DEADLINE_EXCEEDED' : 'BUDGET_EXCEEDED'
  }
  return 'RETRIEVAL_FAILED'
}

function correctionFor(code: KnowledgeErrorCode, raw: RecordValue): string | undefined {
  const explicit = stringValue(asRecord(raw.error).correction)
    || stringValue(raw.correction)
    || stringValue(raw.instruction)
  if (explicit) return explicit
  if (code === 'INVALID_CURSOR') return 'Reuse an unchanged nextCursor from the preceding result, or restart the operation without a cursor.'
  if (code === 'OUT_OF_SCOPE') return 'Use a noteId from the current request scope or from evidence returned in this request.'
  if (code === 'INVALID_ARGUMENT') return 'Correct the arguments to match the tool schema and retry once.'
  return undefined
}

function retryableError(code: KnowledgeErrorCode): boolean {
  return code === 'INVALID_ARGUMENT'
    || code === 'INVALID_CURSOR'
    || code === 'RETRIEVAL_FAILED'
}

function stopReasonFrom(reason: BudgetExhaustionReason | null | undefined): 'budget' | 'deadline' | 'no_progress' | undefined {
  if (reason === 'deadline') return 'deadline'
  if (reason === 'no_progress') return 'no_progress'
  if (reason) return 'budget'
  return undefined
}

function resolveFreshness(
  result: RecordValue,
  sessionFreshness?: RetrievalFreshness | null,
): RetrievalFreshness | RecordValue | null {
  const resultFreshness = asRecord(result.freshness)
  if (Object.keys(resultFreshness).length) return resultFreshness
  const evidenceStateFreshness = asRecord(asRecord(result.evidenceState).freshness)
  if (Object.keys(evidenceStateFreshness).length) return evidenceStateFreshness
  return sessionFreshness || null
}

function warningsFor(
  freshness: RetrievalFreshness | RecordValue | null,
  budget: EvidenceBudgetSnapshot,
): KnowledgeObservation['warnings'] {
  const warnings: KnowledgeObservation['warnings'] = []
  const status = freshnessStatus(freshness?.status)
  if (status === 'stale') {
    warnings.push({
      code: 'STALE_INDEX',
      message: 'Some evidence may be older than the current source documents.',
    })
  } else if (status === 'syncing') {
    warnings.push({
      code: 'SYNCING_INDEX',
      message: 'The knowledge index is still synchronizing, so results may be incomplete.',
    })
  } else if (status === 'unknown') {
    warnings.push({
      code: 'UNKNOWN_FRESHNESS',
      message: 'Index freshness could not be verified.',
    })
  }
  if (
    budget.enforcement === 'enforce'
    && !budget.limitReached
    && !budget.exhausted
    && budget.toolCallsRemaining <= 1
  ) {
    warnings.push({
      code: 'BUDGET_LOW',
      message: 'At most one knowledge tool call remains.',
    })
  }
  return warnings
}

function emptyBudget(): EvidenceBudgetSnapshot {
  return {
    profile: { id: 'unknown', reason: '' },
    enforcement: 'enforce',
    toolCallsUsed: 0,
    maxToolCalls: 0,
    toolCallsRemaining: 0,
    retrievalAttemptsUsed: 0,
    maxRetrievalAttempts: 0,
    retrievalAttemptsRemaining: 0,
    judgeCallsUsed: 0,
    maxJudgeCalls: 0,
    judgeCallsRemaining: 0,
    contextReadsUsed: 0,
    maxContextReads: 0,
    contextReadsRemaining: 0,
    enumerationPagesUsed: 0,
    maxEnumerationPages: 0,
    enumerationPagesRemaining: 0,
    readTokensUsed: 0,
    maxReadTokens: 0,
    readTokensRemaining: 0,
    failedAttemptsUsed: 0,
    maxFailedAttempts: 0,
    failedAttemptsRemaining: 0,
    consecutiveNoProgress: 0,
    maxConsecutiveNoProgress: 0,
    deadlineRemainingMs: null,
    limitReached: false,
    limitReason: null,
    rejectionOccurred: false,
    noProgressThresholdReached: false,
    exhausted: false,
    exhaustionReason: null,
  }
}

function dataComplete(result: RecordValue, coverage: KnowledgeCoverage): boolean | undefined {
  if (coverage === 'top_k') return undefined
  const hasMore = Boolean(result.hasMore || result.truncated || result.nextCursor)
  if (coverage === 'context_window') return !hasMore
  return Boolean(result.exhaustive) && !hasMore
}

function observationStatus(
  status: string,
  result: RecordValue,
  coverage: KnowledgeCoverage,
): KnowledgeObservationStatus {
  const executionStatus = stringValue(asRecord(result.execution).status)
  if (
    executionStatus === 'error'
    || status === 'error'
    || status === 'invalid_cursor'
    || status === 'forbidden_note_id'
    || status === 'not_found'
    || status === 'budget_exceeded'
  ) return 'error'
  if (
    executionStatus === 'partial'
    || status === 'partial_index'
    || (coverage !== 'top_k' && dataComplete(result, coverage) === false)
  ) return 'partial'
  return 'success'
}

export function toModelObservation(
  rawResult: unknown,
  {
    coverage,
    toolName,
    session = null,
  }: ModelObservationOptions,
): KnowledgeObservation {
  const result = asRecord(rawResult)
  session?.recordToolResult(toolName, result)
  const snapshot = session?.getSnapshot()
  const budget = session?.getBudgetSnapshot() || emptyBudget()
  const freshness = resolveFreshness(result, snapshot?.freshness)
  const fallbackFreshness = freshnessStatus(freshness?.status)
  const items = asArray(result.evidence)
    .map((item) => projectEvidence(item, fallbackFreshness))
    .filter((item): item is ModelEvidenceItem => Boolean(item))
  const statusText = rawStatus(result)
  const status = observationStatus(statusText, result, coverage)
  const total = integerValue(result.total ?? result.totalHits)
  const nextCursor = stringValue(result.nextCursor)
  const retrievalMatchStatus = stringValue(asRecord(result.retrievalMeta).matchStatus)
  const unreadHeadings = asArray(result.unreadOutline)
    .map((entry) => stringValue(asRecord(entry).headingLabel))
    .filter(Boolean)
  const unreadChunks = integerValue(result.unreadChunks)
  // 字面扫描完整跑完，但命中多到列不下：计数结论仍然成立，能列全的只有收窄查询之后。
  const tooManyMatches = coverage === 'exhaustive'
    && Boolean(result.exhaustive)
    && Boolean(result.truncated)
  const data: KnowledgeObservation['data'] = {
    coverage,
    items,
    ...(total != null ? { total } : {}),
    ...(nextCursor ? { nextCursor } : {}),
    ...(dataComplete(result, coverage) == null ? {} : { complete: dataComplete(result, coverage) }),
    ...(coverage === 'context_window' && unreadChunks
      ? { unread: { chunks: unreadChunks, headings: unreadHeadings } }
      : {}),
    ...(coverage === 'top_k' && retrievalMatchStatus === 'no_relevant_candidates'
      ? {
        matchStatus: 'no_relevant_candidates' as const,
        citationPolicy: 'no_citation_for_no_relevant_candidates' as const,
      }
      : coverage === 'exhaustive' && dataComplete(result, coverage) === true && total === 0
      ? {
        matchStatus: 'zero_matches' as const,
        citationPolicy: 'no_citation_for_zero_matches' as const,
      }
      : tooManyMatches
        ? {
          matchStatus: 'too_many_matches' as const,
          citationPolicy: 'cite_returned_items' as const,
        }
        : coverage === 'exhaustive' && items.length > 0
          ? {
            matchStatus: 'matches' as const,
            citationPolicy: 'cite_returned_items' as const,
          }
          : {}),
  }
  const observation: KnowledgeObservation = {
    schemaVersion: 3,
    status,
    data,
    warnings: warningsFor(freshness, budget),
    limits: {
      ...(budget.enforcement === 'enforce' ? { toolCallsRemaining: budget.toolCallsRemaining } : {}),
      ...(stopReasonFrom(budget.exhaustionReason)
        ? { stopReason: stopReasonFrom(budget.exhaustionReason) }
        : {}),
    },
  }
  if (status === 'error') {
    const executionError = firstExecutionError(result)
    const errorRecord = Object.keys(executionError).length
      ? executionError
      : asRecord(result.error)
    const code = normalizeErrorCode(errorRecord.code, statusText, budget)
    observation.error = {
      code,
      message: stringValue(errorRecord.message)
        || stringValue(result.message)
        || stringValue(result.instruction)
        || 'The knowledge operation could not be completed.',
      retryable: retryableError(code),
      ...(correctionFor(code, result) ? { correction: correctionFor(code, result) } : {}),
    }
  }
  return observation
}
