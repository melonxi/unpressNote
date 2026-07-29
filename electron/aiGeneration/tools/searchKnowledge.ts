import { evidenceKey, normalizeString } from './evidenceContracts'
import type {
  EvidenceAttempt,
  EvidenceBudgetSnapshot,
  EvidenceLedger,
  EvidenceLedgerEvidence,
  RetrievalFreshness,
} from './evidenceLedger'
import { toModelObservation } from './knowledgeObservation'

type RecordValue = Record<string, unknown>
type FreshnessStatus = 'fresh' | 'stale' | 'syncing' | 'unknown'

interface SearchQueryInput {
  queryId?: unknown
  subgoalId?: unknown
  text?: unknown
}

interface SearchKnowledgeArgs {
  queries?: unknown
  kPerQuery?: unknown
  noteId?: unknown
  query?: unknown
  k?: unknown
  limit?: unknown
}

interface NormalizedQuery {
  queryId: string
  subgoalId?: string
  text: string
}

interface RetrievalMatch {
  queryId: string
  subgoalId?: string
  rank: number
  score: number | null
}

interface QueryExecution {
  queryId: string
  subgoalId?: string
  inputQuery: string
  executedQuery: string
  returned: number
  candidateCount: number | null
  acceptedCount: number
  relevanceGateApplied: boolean
  truncation: 'yes' | 'no' | 'unknown'
  durationMs: number
}

interface QuerySuccess {
  ok: true
  query: NormalizedQuery
  execution: QueryExecution
  evidence: RecordValue[]
  trace: unknown
  attempt: EvidenceAttempt | null
}

interface QueryFailure {
  ok: false
  query: NormalizedQuery
  execution: QueryExecution
  error: Error
  attempt: EvidenceAttempt | null
}

type QueryOutcome = QuerySuccess | QueryFailure

interface ZodStringSchema {
  min(value: number): ZodStringSchema
  optional(): ZodStringSchema
  describe(value: string): ZodStringSchema
}

interface ZodNumberSchema {
  int(): ZodNumberSchema
  min(value: number): ZodNumberSchema
  max(value: number): ZodNumberSchema
  optional(): ZodNumberSchema
  describe(value: string): ZodNumberSchema
}

interface ZodObjectSchema {
  optional(): ZodObjectSchema
  strict(): ZodObjectSchema
}

interface ZodArraySchema {
  min(value: number): ZodArraySchema
  max(value: number): ZodArraySchema
  optional(): ZodArraySchema
  describe(value: string): ZodArraySchema
}

interface ZodLike {
  object(value: Record<string, unknown>): ZodObjectSchema
  array(value: unknown): ZodArraySchema
  string(): ZodStringSchema
  number(): ZodNumberSchema
}

interface AgenticRagVector {
  performRAG(
    queries: string[],
    k: number,
    noteId: string | null,
    options?: RecordValue,
  ): Promise<unknown>
}

interface SearchKnowledgeToolDefinition {
  description: string
  inputSchema: unknown
  execute(args: SearchKnowledgeArgs): Promise<RecordValue>
}

type ToolFactory = (definition: SearchKnowledgeToolDefinition) => SearchKnowledgeToolDefinition

export const SEARCH_KNOWLEDGE_SCHEMA_VERSION = 2
export const DEFAULT_K_PER_QUERY = 5
export const MAX_K_PER_QUERY = 10
export const MAX_QUERIES = 4

export const TOOL_DESCRIPTION = [
  '按照 Agent 已规划的查询检索用户的个人笔记。',
  '请在 `queries` 中传入聚焦查询；每条 `text` 都会保持原样执行混合检索、cross-encoder 重排和相关性门控。',
  '工具返回证据、客观检索元数据、引用编号以及可选的 `contextTargets`。',
  '`no_relevant_candidates` 表示本次候选均未通过相关性门槛，不证明整个知识库不存在相关内容。',
  '工具不会改写查询、判断证据是否充分、建议下一步动作或调用其他工具。',
  '一次最多传入四条不同查询；复合问题应使用 `subgoalId` 标明查询所属的子目标。',
].join(' ')

export const V3_TOOL_DESCRIPTION = [
  "Search the user's authorized knowledge base by meaning.",
  'Use one focused query to discover candidate notes and evidence through hybrid retrieval, cross-encoder reranking, and a relevance gate.',
  'Use this again when an uncovered sub-question needs a new concept, another note, or a non-adjacent section of a long note; the new query must target that specific gap rather than merely paraphrase the previous query.',
  'The optional noteId is a semantic-search scope filter. Copy an opaque machine note ID unchanged from the current scope or prior evidence when searching a non-adjacent part of that note; never pass a note title, path, filename, or constructed value.',
  'Returned items passed the semantic relevance gate; no_relevant_candidates means none of this search\'s candidates passed, not that an exhaustive scan found no match.',
  'The query is executed as provided and is not rewritten.',
  'Returned snippets are candidate evidence, not automatically complete coverage.',
  'If a missing detail is likely adjacent to one returned item, use getContext with noteId and anchor.chunkId copied together from that same data.items entry.',
  'If the missing detail is non-adjacent or a distinct sub-question, another focused searchKnowledge call may be more appropriate.',
  'For a negative note-existence question, do not search again merely to accumulate related candidates or reinforce the same no-record conclusion. Continue only to test a concrete, distinct untested alias, sub-concept, scope, or separate user point.',
  'Do not call another knowledge tool when the returned evidence already directly supports every requested point.',
  'When answering from a returned item, cite its citationId in [N] form immediately after the supported claim.',
  'Do not cite related or irrelevant returned items to support a negative or no-evidence conclusion.',
  'Use searchExact for literal or exhaustive matching and listDocuments for document counts.',
].join(' ')

function asRecord(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {}
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function withDeadlineSignal(
  parentSignal: AbortSignal | null,
  timeoutMs: number | null,
): { signal: AbortSignal | undefined; cleanup(): void } {
  if (timeoutMs == null) {
    return { signal: parentSignal || undefined, cleanup() {} }
  }
  const controller = new AbortController()
  const abortFromParent = () => controller.abort(parentSignal?.reason)
  if (parentSignal?.aborted) abortFromParent()
  else parentSignal?.addEventListener('abort', abortFromParent, { once: true })
  const timer = setTimeout(() => controller.abort(new Error('TASK_BUDGET_DEADLINE_EXCEEDED')), Math.max(1, timeoutMs))
  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timer)
      parentSignal?.removeEventListener('abort', abortFromParent)
    },
  }
}

function numericOrNull(value: unknown): number | null {
  const normalized = Number(value)
  return Number.isFinite(normalized) ? normalized : null
}

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  const normalized = Number(value)
  if (!Number.isInteger(normalized)) return fallback
  return Math.max(min, Math.min(max, normalized))
}

function normalizeQueries(args: SearchKnowledgeArgs): { queries: NormalizedQuery[]; error?: string } {
  const rawQueries: SearchQueryInput[] = Array.isArray(args?.queries)
    ? args.queries.map((item) => asRecord(item) as SearchQueryInput)
    : typeof args?.query === 'string'
      ? [{ text: args.query }]
      : []

  if (!rawQueries.length) return { queries: [], error: 'queries must contain at least one query' }
  if (rawQueries.length > MAX_QUERIES) {
    return { queries: [], error: `queries cannot contain more than ${MAX_QUERIES} items` }
  }

  const seenIds = new Set<string>()
  const queries: NormalizedQuery[] = []
  for (const [index, item] of rawQueries.entries()) {
    const text = typeof item.text === 'string' ? item.text : ''
    if (!text.trim()) return { queries: [], error: `queries[${index}].text must not be blank` }
    const queryId = normalizeString(item.queryId) || `q${index + 1}`
    if (seenIds.has(queryId)) return { queries: [], error: `duplicate queryId: ${queryId}` }
    seenIds.add(queryId)
    const subgoalId = normalizeString(item.subgoalId)
    queries.push({
      queryId,
      ...(subgoalId ? { subgoalId } : {}),
      // Preserve the Agent's exact string. Trimming is used only for validation.
      text,
    })
  }
  return { queries }
}

function extractRetrievalOutput(output: unknown): {
  results: unknown
  trace: unknown
  stages: RecordValue
} {
  if (Array.isArray(output)) return { results: output, trace: null, stages: {} }
  const record = asRecord(output)
  return {
    results: Array.isArray(record.results) ? record.results : [],
    trace: record.trace ?? null,
    stages: asRecord(record.stages),
  }
}

function candidateCountFrom(stages: RecordValue): number | null {
  const lengths = Object.values(stages)
    .filter(Array.isArray)
    .map((items) => items.length)
  return lengths.length ? Math.max(...lengths) : null
}

function relevanceGateFrom(trace: unknown): RecordValue | null {
  const gate = asRecord(asRecord(trace).relevanceGate)
  return gate.enabled === true ? gate : null
}

function evidenceWithMatch(rawItem: unknown, query: NormalizedQuery, rank: number): RecordValue {
  const item = asRecord(rawItem)
  const match: RetrievalMatch = {
    queryId: query.queryId,
    ...(query.subgoalId ? { subgoalId: query.subgoalId } : {}),
    rank,
    score: numericOrNull(item.score),
  }
  return { ...item, retrievalMatches: [match] }
}

function mergeRetrievalMatches(items: unknown): RetrievalMatch[] {
  const matches = (Array.isArray(items) ? items : [])
    .map(asRecord)
    .map((item) => ({
      queryId: normalizeString(item.queryId),
      ...(normalizeString(item.subgoalId) ? { subgoalId: normalizeString(item.subgoalId) } : {}),
      rank: Number(item.rank),
      score: numericOrNull(item.score),
    }))
    .filter((item) => item.queryId && Number.isInteger(item.rank) && item.rank > 0)
  const unique = new Map<string, RetrievalMatch>()
  for (const match of matches) {
    const key = `${match.queryId}\u0000${match.subgoalId || ''}`
    const current = unique.get(key)
    if (!current || match.rank < current.rank) unique.set(key, match)
  }
  return [...unique.values()].sort((a, b) => (
    a.rank - b.rank
    || a.queryId.localeCompare(b.queryId)
    || String(a.subgoalId || '').localeCompare(String(b.subgoalId || ''))
  ))
}

function publicEvidence(item: EvidenceLedgerEvidence | RecordValue): RecordValue {
  const value = asRecord(item)
  const headingPath = Array.isArray(value.headingPath) ? value.headingPath.map(String) : []
  const content = String(value.content ?? value.preview ?? '')
  return {
    citationId: Number(value.citationId),
    noteId: String(value.noteId || ''),
    noteTitle: String(value.noteTitle || value.source || 'Unknown Note'),
    chunkId: String(value.chunkId || ''),
    chunkIndex: Number.isFinite(Number(value.chunkIndex)) ? Number(value.chunkIndex) : 0,
    headingPath,
    headingLabel: String(value.headingLabel || headingPath.join(' / ')),
    blockType: String(value.blockType || ''),
    contentHash: String(value.contentHash || ''),
    content,
    preview: String(value.preview || content.replace(/\s+/g, ' ').trim().slice(0, 120)),
    retrievalMatches: mergeRetrievalMatches(value.retrievalMatches),
    corpusRevision: value.corpusRevision == null ? null : String(value.corpusRevision),
    sourceRevision: value.sourceRevision == null ? null : String(value.sourceRevision),
    indexRevision: value.indexRevision == null ? null : String(value.indexRevision),
    freshnessStatus: normalizeFreshness(value.freshnessStatus),
  }
}

function rankFusionScore(item: RecordValue): number {
  return mergeRetrievalMatches(item.retrievalMatches)
    .reduce((score, match) => score + (1 / (60 + match.rank)), 0)
}

function mergeMappedEvidence(items: Array<EvidenceLedgerEvidence | RecordValue>): RecordValue[] {
  const byCitation = new Map<number, RecordValue>()
  for (const item of items) {
    const mapped = publicEvidence(item)
    const citationId = Number(mapped.citationId)
    if (!Number.isInteger(citationId) || citationId <= 0) continue
    const existing = byCitation.get(citationId)
    if (!existing) {
      byCitation.set(citationId, mapped)
      continue
    }
    existing.retrievalMatches = mergeRetrievalMatches([
      ...(Array.isArray(existing.retrievalMatches) ? existing.retrievalMatches : []),
      ...(Array.isArray(mapped.retrievalMatches) ? mapped.retrievalMatches : []),
    ])
  }
  return [...byCitation.values()].sort((a, b) => (
    rankFusionScore(b) - rankFusionScore(a)
    || Number(a.citationId) - Number(b.citationId)
  ))
}

function mapWithoutLedger(
  queryEvidence: RecordValue[][],
): RecordValue[][] {
  let citationCounter = 0
  const byKey = new Map<string, RecordValue>()
  return queryEvidence.map((items) => items.map((item) => {
    const key = evidenceKey(item)
    const existing = byKey.get(key)
    if (existing) {
      existing.retrievalMatches = mergeRetrievalMatches([
        ...(Array.isArray(existing.retrievalMatches) ? existing.retrievalMatches : []),
        ...(Array.isArray(item.retrievalMatches) ? item.retrievalMatches : []),
      ])
      return existing
    }
    const mapped = { ...item, citationId: ++citationCounter }
    byKey.set(key, mapped)
    return mapped
  }))
}

function normalizeFreshness(value: unknown): FreshnessStatus {
  return value === 'fresh' || value === 'stale' || value === 'syncing' ? value : 'unknown'
}

function aggregateEvidenceFreshness(evidence: RecordValue[]): FreshnessStatus {
  if (!evidence.length) return 'unknown'
  const statuses = evidence.map((item) => normalizeFreshness(item.freshnessStatus))
  if (statuses.includes('stale')) return 'stale'
  if (statuses.includes('syncing')) return 'syncing'
  if (statuses.includes('unknown')) return 'unknown'
  return 'fresh'
}

function buildRetrievalMeta(
  evidence: RecordValue[],
  freshness: RetrievalFreshness | null,
  matchStatus: 'no_relevant_candidates' | null = null,
): RecordValue {
  const evidenceNoteIds = new Set(evidence.map((item) => String(item.noteId || '')).filter(Boolean))
  return {
    returned: evidence.length,
    corpusRevision: freshness?.corpusRevision ?? null,
    scopeFreshness: normalizeFreshness(freshness?.status),
    evidenceFreshness: aggregateEvidenceFreshness(evidence),
    ...(matchStatus ? { matchStatus } : {}),
    documents: (freshness?.documents || [])
      .filter((document) => evidenceNoteIds.has(document.noteId))
      .map((document) => ({ ...document })),
  }
}

export function projectContextTargets(evidence: RecordValue[]): RecordValue[] {
  const groups = new Map<string, {
    noteId: string
    anchorChunkId: string
    headingPath: string[]
    citationIds: number[]
    bestRank: number
    matchCount: number
  }>()
  for (const item of evidence) {
    const noteId = String(item.noteId || '')
    const anchorChunkId = String(item.chunkId || '')
    if (!noteId || !anchorChunkId) continue
    const headingPath = Array.isArray(item.headingPath) ? item.headingPath.map(String) : []
    const key = `${noteId}\u0000${JSON.stringify(headingPath)}`
    const matches = mergeRetrievalMatches(item.retrievalMatches)
    const bestRank = matches.length ? Math.min(...matches.map((match) => match.rank)) : Number.MAX_SAFE_INTEGER
    const citationId = Number(item.citationId)
    const current = groups.get(key)
    if (!current) {
      groups.set(key, {
        noteId,
        anchorChunkId,
        headingPath,
        citationIds: Number.isInteger(citationId) && citationId > 0 ? [citationId] : [],
        bestRank,
        matchCount: matches.length,
      })
      continue
    }
    if (bestRank < current.bestRank) {
      current.bestRank = bestRank
      current.anchorChunkId = anchorChunkId
    }
    if (Number.isInteger(citationId) && citationId > 0 && !current.citationIds.includes(citationId)) {
      current.citationIds.push(citationId)
    }
    current.matchCount += matches.length
  }

  return [...groups.values()]
    .sort((a, b) => (
      a.bestRank - b.bestRank
      || b.matchCount - a.matchCount
      || a.noteId.localeCompare(b.noteId)
      || a.anchorChunkId.localeCompare(b.anchorChunkId)
    ))
    .slice(0, 3)
    .map((target, index) => ({
      noteId: target.noteId,
      anchorChunkId: target.anchorChunkId,
      headingPath: target.headingPath,
      citationIds: target.citationIds.sort((a, b) => a - b),
      rank: index + 1,
    }))
}

function emptyBudget(): EvidenceBudgetSnapshot {
  return {
    profile: { id: 'none', reason: '未提供 Evidence Ledger session' },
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

function resultEnvelope({
  executionStatus,
  errors = [],
  queries = [],
  kPerQuery = DEFAULT_K_PER_QUERY,
  evidence = [],
  freshness = null,
  budget = null,
  matchStatus = null,
}: {
  executionStatus: 'ok' | 'partial' | 'error'
  errors?: RecordValue[]
  queries?: QueryExecution[]
  kPerQuery?: number
  evidence?: RecordValue[]
  freshness?: RetrievalFreshness | null
  budget?: EvidenceBudgetSnapshot | null
  matchStatus?: 'no_relevant_candidates' | null
}): RecordValue {
  return {
    schemaVersion: SEARCH_KNOWLEDGE_SCHEMA_VERSION,
    execution: { status: executionStatus, errors },
    queryExecution: {
      strategy: 'hybrid',
      kPerQuery,
      queries,
    },
    evidence,
    retrievalMeta: buildRetrievalMeta(evidence, freshness, matchStatus),
    contextTargets: projectContextTargets(evidence),
    budget: budget || emptyBudget(),
  }
}

export function buildSearchKnowledgeTool({
  tool,
  z,
  ragVector,
  toEvidenceList,
  getNoteTitle = () => '',
  session = null,
  signal = null,
  now = Date.now,
  contractVersion = 'v2',
}: {
  tool?: ToolFactory
  z?: ZodLike
  ragVector?: AgenticRagVector
  toEvidenceList?: (results: unknown, options: { getNoteTitle: (noteId: unknown) => string }) => unknown[]
  getNoteTitle?: (noteId: unknown) => string
  session?: EvidenceLedger | null
  signal?: AbortSignal | null
  now?: () => number
  contractVersion?: 'v2' | 'v3'
} = {}): SearchKnowledgeToolDefinition {
  if (typeof tool !== 'function') throw new Error('buildSearchKnowledgeTool requires a `tool` factory')
  if (!z) throw new Error('buildSearchKnowledgeTool requires zod (`z`)')
  if (!ragVector || typeof ragVector.performRAG !== 'function') {
    throw new Error('buildSearchKnowledgeTool requires ragVector.performRAG()')
  }
  if (typeof toEvidenceList !== 'function') {
    throw new Error('buildSearchKnowledgeTool requires toEvidenceList()')
  }

  const requiredRagVector = ragVector
  const requiredToEvidenceList = toEvidenceList
  const inputSchema = contractVersion === 'v3'
    ? z.object({
      query: z.string().min(1).describe('One focused semantic search query, executed exactly as provided.'),
      noteId: z.string().min(1).optional()
        .describe('Optional semantic-search scope filter. Copy an opaque machine note ID unchanged from the current scope or prior evidence when targeting a non-adjacent part of that note. Never pass a note title, path, filename, or constructed value. For adjacent context around one result, use getContext instead.'),
      limit: z.number().int().min(1).max(8).optional()
        .describe('Maximum evidence items to return. Defaults to 5.'),
    }).strict()
    : (() => {
      const querySchema = z.object({
        queryId: z.string().min(1).optional().describe('本次工具调用内用于标识该查询的稳定 ID。'),
        subgoalId: z.string().min(1).optional().describe('该查询所支持的 Agent 子目标 ID，可省略。'),
        text: z.string().min(1).describe('聚焦的检索查询；工具将严格按原文执行。'),
      })
      return z.object({
        queries: z.array(querySchema).min(1).max(MAX_QUERIES).optional()
          .describe('Agent 已规划的一至四条聚焦查询；优先使用此 V2 字段。'),
        kPerQuery: z.number().int().min(1).max(MAX_K_PER_QUERY).optional()
          .describe(`每条查询最多保留的证据片段数，默认为 ${DEFAULT_K_PER_QUERY}。`),
        noteId: z.string().min(1).optional().describe('可选的笔记 ID 硬过滤。只能原样复制当前请求范围或已返回 evidence 中的不透明机器 ID；不能传标题、路径、文件名或自行构造的值。若要补读某个命中片段的相邻上下文，应使用 getContext。'),
        query: z.string().min(1).optional().describe('已弃用的 V1 单查询兼容字段。'),
        k: z.number().int().min(1).max(MAX_K_PER_QUERY).optional()
          .describe('已弃用的 V1 字段，是 kPerQuery 的兼容别名。'),
      })
    })()
  const present = (result: RecordValue): RecordValue => (
    contractVersion === 'v3'
      ? toModelObservation(result, {
        coverage: 'top_k',
        toolName: 'searchKnowledge',
        session,
      })
      : result
  ) as unknown as RecordValue

  return tool({
    description: contractVersion === 'v3' ? V3_TOOL_DESCRIPTION : TOOL_DESCRIPTION,
    inputSchema,
    async execute(args: SearchKnowledgeArgs): Promise<RecordValue> {
      const normalized = normalizeQueries(args)
      const kPerQuery = boundedInteger(
        contractVersion === 'v3' ? args?.limit : args?.kPerQuery ?? args?.k,
        DEFAULT_K_PER_QUERY,
        1,
        contractVersion === 'v3' ? 8 : MAX_K_PER_QUERY,
      )
      const budget = session?.getBudgetSnapshot() || null
      const freshness = session?.getSnapshot().freshness || null
      if (normalized.error) {
        return present(resultEnvelope({
          executionStatus: 'error',
          errors: [{ code: 'INVALID_ARGUMENT', message: normalized.error }],
          kPerQuery,
          freshness,
          budget,
        }))
      }

      const normalizedNoteId = normalizeString(args?.noteId)
      const explicitNoteId = normalizedNoteId || null
      if (explicitNoteId && session && !session.isInScope(explicitNoteId)) {
        return present(resultEnvelope({
          executionStatus: 'error',
          errors: [{
            code: 'NOTE_OUT_OF_SCOPE',
            message: 'noteId must be an opaque machine ID copied unchanged from the current scope or prior evidence; never pass a title or path. Use getContext for adjacent text around one result, or retry a scoped semantic search only for a distinct gap or non-adjacent section.',
          }],
          kPerQuery,
          freshness,
          budget,
        }))
      }
      let queries = normalized.queries
      const budgetErrors: RecordValue[] = []
      if (session) {
        const budgetSnapshot = session.getBudgetSnapshot()
        const retrievalRemaining = budgetSnapshot.retrievalAttemptsRemaining
        if (
          budgetSnapshot.enforcement === 'enforce'
          && retrievalRemaining > 0
          && queries.length > retrievalRemaining
        ) {
          const omitted = queries.length - retrievalRemaining
          queries = queries.slice(0, retrievalRemaining)
          budgetErrors.push({
            code: 'BUDGET_RETRIEVAL_ATTEMPTS_TRUNCATED',
            message: `${omitted} queries were omitted to fit the remaining retrieval budget`,
            omitted,
          })
        }
        const access = session.consumeAccess({
          toolName: 'searchKnowledge',
          retrievalAttempts: queries.length,
        })
        if (!access.ok) {
          return present(resultEnvelope({
            executionStatus: 'error',
            errors: [{
              code: `BUDGET_${String(access.reason || 'exhausted').toUpperCase()}`,
              message: '当前任务预算不足以执行这些查询；请基于已有证据回答并说明未完成部分',
            }],
            kPerQuery,
            freshness,
            budget: access.budget,
          }))
        }
        session.setQuestion(queries.map((query) => query.text).join('\n'), { overwrite: false })
      }

      const attempts = queries.map((query) => (
        session?.beginAttempt({
          toolName: 'searchKnowledge',
          strategy: 'hybrid',
          query: query.text,
          filters: { noteId: explicitNoteId, k: kPerQuery, queryId: query.queryId, subgoalId: query.subgoalId || null },
        }) || null
      ))

      const outcomes: QueryOutcome[] = await Promise.all(queries.map(async (query, index) => {
        const startedAt = now()
        const deadline = withDeadlineSignal(
          signal,
          session?.getBudgetSnapshot().deadlineRemainingMs ?? null,
        )
        try {
          const rawOutput = await requiredRagVector.performRAG(
            [query.text],
            kPerQuery,
            explicitNoteId,
            {
              returnTrace: true,
              signal: deadline.signal,
              rerankStrategyName: 'cross-encoder',
              relevanceGate: true,
            },
          )
          const output = extractRetrievalOutput(rawOutput)
          const localEvidence = requiredToEvidenceList(output.results, { getNoteTitle })
            .map((item, rank) => evidenceWithMatch(item, query, rank + 1))
          const candidateCount = candidateCountFrom(output.stages)
          const relevanceGate = relevanceGateFrom(output.trace)
          const acceptedCount = relevanceGate
            ? Math.max(0, Number(relevanceGate.acceptedCount) || 0)
            : localEvidence.length
          return {
            ok: true,
            query,
            evidence: localEvidence,
            trace: output.trace,
            attempt: attempts[index],
            execution: {
              queryId: query.queryId,
              ...(query.subgoalId ? { subgoalId: query.subgoalId } : {}),
              inputQuery: query.text,
              executedQuery: query.text,
              returned: localEvidence.length,
              candidateCount,
              acceptedCount,
              relevanceGateApplied: Boolean(relevanceGate),
              truncation: candidateCount != null && candidateCount > localEvidence.length ? 'yes' : 'unknown',
              durationMs: Math.max(0, now() - startedAt),
            },
          }
        } catch (error) {
          return {
            ok: false,
            query,
            error: error instanceof Error ? error : new Error(errorMessage(error)),
            attempt: attempts[index],
            execution: {
              queryId: query.queryId,
              ...(query.subgoalId ? { subgoalId: query.subgoalId } : {}),
              inputQuery: query.text,
              executedQuery: query.text,
              returned: 0,
              candidateCount: null,
              acceptedCount: 0,
              relevanceGateApplied: false,
              truncation: 'unknown',
              durationMs: Math.max(0, now() - startedAt),
            },
          }
        } finally {
          deadline.cleanup()
        }
      }))

      const successful = outcomes.filter((outcome): outcome is QuerySuccess => outcome.ok)
      const failed = outcomes.filter((outcome): outcome is QueryFailure => !outcome.ok)
      let mappedByQuery: Array<Array<EvidenceLedgerEvidence | RecordValue>>
      if (session) {
        mappedByQuery = successful.map((outcome) => {
          const mapped = session.mapEvidence(outcome.evidence, {
            sourceTool: 'searchKnowledge',
            attemptId: outcome.attempt?.attemptId || null,
          })
          if (outcome.attempt) {
            session.commitAttempt(outcome.attempt.attemptId, {
              evidence: mapped,
              returned: mapped.length,
              truncated: outcome.execution.truncation === 'yes' ? true : null,
              trace: {
                queryId: outcome.query.queryId,
                subgoalId: outcome.query.subgoalId || null,
                inputQuery: outcome.query.text,
                executedQuery: outcome.query.text,
                retrievalTrace: outcome.trace,
              },
            })
          }
          return mapped
        })
        for (const outcome of failed) {
          if (outcome.attempt) session.failAttempt(outcome.attempt.attemptId, outcome.error)
        }
      } else {
        mappedByQuery = mapWithoutLedger(successful.map((outcome) => outcome.evidence))
      }

      const evidence = mergeMappedEvidence(mappedByQuery.flat())
      const matchStatus = evidence.length === 0
        && successful.length > 0
        && successful.every((outcome) => (
          outcome.execution.relevanceGateApplied
          && outcome.execution.acceptedCount === 0
        ))
        ? 'no_relevant_candidates' as const
        : null
      const currentFreshness = session?.getSnapshot().freshness || null
      return present(resultEnvelope({
        executionStatus: failed.length
          ? successful.length ? 'partial' : 'error'
          : budgetErrors.length ? 'partial' : 'ok',
        errors: [
          ...budgetErrors,
          ...failed.map((outcome) => ({
            queryId: outcome.query.queryId,
            code: 'RETRIEVAL_FAILED',
            message: errorMessage(outcome.error),
          })),
        ],
        queries: outcomes.map((outcome) => outcome.execution),
        kPerQuery,
        evidence,
        matchStatus,
        freshness: currentFreshness,
        budget: session?.getBudgetSnapshot() || null,
      }))
    },
  })
}
