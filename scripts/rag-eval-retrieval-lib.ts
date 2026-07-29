import {
  compareProfile,
  readProfile,
  type IndexProfile,
} from '../electron/embedding/indexProfile'
import type {
  CategoryAggregate,
  EvalCategory,
  EvaluationQuestion,
  MetricDelta,
  PerQuestionRetrievalResult,
  PerRetrieverResult,
  RetrievalMetrics,
  RetrieverAggregate,
  RouterDecision,
} from './rag-eval-types'

type UnknownRecord = Record<string, unknown>
type RetrieverMetrics = RetrievalMetrics & { averagePrecisionAtK: number | null }
type RetrieverMetricsRecord = Record<string, RetrieverMetrics>
type PerQuestionResult = PerQuestionRetrievalResult & { category: EvalCategory }

interface RetrievalEvalEmbedding {
  interfaceType: string
  model: string
  dtype: string
  baseUrl?: string
  revision?: string
}

export interface RetrievalEvalConfig {
  vectorStoreDirectory: string
  questionsPath: string
  reportPath: string
  embedding: RetrievalEvalEmbedding
  k: number
  retrievers: string[]
  hybrid: { overfetch: number; rrfC: number }
  rerank: { inputK: number; type: string }
}

export interface RetrieverSummary extends RetrieverAggregate {
  questions: number
  scoredQuestions: number
  unscoredQuestions: number
  latency: { p50Ms: number | null; p95Ms: number | null; maxMs?: number | null }
}

type RetrieverSummaryMap = Record<string, RetrieverSummary>

export interface RetrievalSummary {
  questions: number
  scoredQuestions: number
  unscoredQuestions: number
  byRetriever: RetrieverSummaryMap
  deltas?: Array<MetricDelta | null>
  wins?: { hybrid: number; vector: number; tie: number; bothMiss: number }
}

interface IndexedProfileEmbedding {
  model: string
  dtype?: string
  revision?: string
}

interface ComputedDelta {
  hit?: number | null
  recallAtK?: number | null
  precisionAtK?: number | null
  ndcgAtK?: number | null
  averagePrecisionAtK?: number | null
  mrr?: number | null
  answerReady?: number | null
  pointCoverage?: number | null
}

interface PerQuestionDelta {
  questionId: string
  question: string
  category?: EvalCategory
  from: string
  to: string
  direction: 'win' | 'loss' | 'tie'
  delta: ComputedDelta
}

interface ExpectationMetric {
  retriever: string
  value: number | null
  variant?: string
}

interface RetrievalExpectation {
  name: string
  category?: string
  categories?: string[]
  metric: string
  left: ExpectationMetric
  right: ExpectationMetric
  delta: number | null
  winner: 'left' | 'right' | 'tie' | 'n/a'
  expectation: 'left' | 'right' | 'tie'
  met: boolean
}

type CategoryMap = Partial<Record<EvalCategory, CategoryAggregate>>

const ALLOWED_EVAL_SPLITS = ['dev', 'holdout'] as const
const ALLOWED_EVAL_OBJECTIVES = [
  'retrieval-recall',
  'noise-ranking',
  'query-rewrite',
  'query-expansion',
  'context-expansion',
  'router',
  'abstention',
  'answer-quality',
  'citation-support',
  'adaptive-readiness',
  'adaptive-outcome',
] as const
const ALLOWED_ROUTER_DECISIONS = ['search', 'answer-without-search', 'abstain-after-search'] as const
const ALLOWED_CITATION_SUPPORT = ['required', 'optional', 'forbidden'] as const
const ALLOWED_ADAPTIVE_LABELS = ['enough', 'query_mismatch', 'ranking_uncertain', 'no_evidence'] as const
const ALLOWED_ADAPTIVE_FALLBACK_ACTIONS = ['none', 'second-search', 'cross-rerank', 'abstain'] as const
const ALLOWED_GROUND_TRUTH_REVIEW_STATUS = ['draft', 'single-reviewed', 'approved'] as const
const ALLOWED_GROUND_TRUTH_TASK_KINDS = ['knowledge_answer', 'abstention', 'no_tool', 'write_proposal'] as const
const ALLOWED_GROUND_TRUTH_REQUIREMENTS = ['required', 'optional'] as const
const ALLOWED_GROUND_TRUTH_PROPOSAL_TOOLS = ['proposeCreateNote', 'proposeAppendToNote', 'proposeEditNote'] as const

function isPlainObject(value: unknown): value is UnknownRecord {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isAllowed<T extends string>(allowed: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && allowed.includes(value as T)
}

function validateStringArray(
  value: unknown,
  message: string,
  { allowEmpty = true, allowed }: { allowEmpty?: boolean; allowed?: readonly string[] } = {},
): asserts value is string[] {
  const ok = Array.isArray(value)
    && (allowEmpty || value.length > 0)
    && value.every((item) => isNonEmptyString(item) && (!allowed || isAllowed(allowed, item)))
  if (!ok) throw new Error(message)
}

function validateRequiredAssertionGroup(value: unknown, prefix: string): void {
  if (!isPlainObject(value) || !isNonEmptyString(value.label)) {
    throw new Error(`${prefix} must have a non-empty label`)
  }
  const allOf = value.allOf === undefined ? [] : value.allOf
  const anyOf = value.anyOf === undefined ? [] : value.anyOf
  validateStringArray(allOf, `${prefix}.allOf must be an array of non-empty strings`)
  validateStringArray(anyOf, `${prefix}.anyOf must be an array of non-empty strings`)
  if (allOf.length === 0 && anyOf.length === 0) {
    throw new Error(`${prefix} must define allOf or anyOf`)
  }
}

function validateGroundTruth(value: unknown, prefix: string): void {
  if (!isPlainObject(value)) throw new Error(`${prefix} must be an object`)
  if (value.schemaVersion !== 1) throw new Error(`${prefix}.schemaVersion must be 1`)
  if (!isAllowed(ALLOWED_GROUND_TRUTH_REVIEW_STATUS, value.reviewStatus)) {
    throw new Error(`${prefix}.reviewStatus must be one of ${ALLOWED_GROUND_TRUTH_REVIEW_STATUS.join(',')}`)
  }
  if (!isAllowed(ALLOWED_GROUND_TRUTH_TASK_KINDS, value.taskKind)) {
    throw new Error(`${prefix}.taskKind must be one of ${ALLOWED_GROUND_TRUTH_TASK_KINDS.join(',')}`)
  }
  if (!isPlainObject(value.corpusSnapshot) || !isNonEmptyString(value.corpusSnapshot.id)) {
    throw new Error(`${prefix}.corpusSnapshot must include a non-empty id`)
  }
  for (const field of ['sha256', 'fixtureSha256'] as const) {
    if (value.corpusSnapshot[field] !== undefined && !isNonEmptyString(value.corpusSnapshot[field])) {
      throw new Error(`${prefix}.corpusSnapshot.${field} must be a non-empty string`)
    }
  }

  const evidenceGroups = value.evidenceGroups === undefined ? [] : value.evidenceGroups
  if (!Array.isArray(evidenceGroups)) throw new Error(`${prefix}.evidenceGroups must be an array`)
  const evidenceGroupIds = new Set<string>()
  evidenceGroups.forEach((group, index) => {
    const itemPrefix = `${prefix}.evidenceGroups[${index}]`
    if (!isPlainObject(group) || !isNonEmptyString(group.id) || !isNonEmptyString(group.label)) {
      throw new Error(`${itemPrefix} must include non-empty id and label`)
    }
    if (evidenceGroupIds.has(group.id)) throw new Error(`${prefix}.evidenceGroups ids must be unique`)
    evidenceGroupIds.add(group.id)
    if (group.requirement !== undefined && !isAllowed(ALLOWED_GROUND_TRUTH_REQUIREMENTS, group.requirement)) {
      throw new Error(`${itemPrefix}.requirement must be required or optional`)
    }
    if (!Array.isArray(group.targets) || group.targets.length === 0) {
      throw new Error(`${itemPrefix}.targets must be a non-empty array`)
    }
    group.targets.forEach((target, targetIndex) => {
      const targetPrefix = `${itemPrefix}.targets[${targetIndex}]`
      if (!isPlainObject(target)) throw new Error(`${targetPrefix} must be an object`)
      const selectors = ['sourceRel', 'noteId', 'chunkId', 'contentHash'] as const
      if (!selectors.some((field) => isNonEmptyString(target[field]))) {
        throw new Error(`${targetPrefix} must include sourceRel, noteId, chunkId, or contentHash`)
      }
      for (const field of [...selectors, 'anchorText'] as const) {
        if (target[field] !== undefined && !isNonEmptyString(target[field])) {
          throw new Error(`${targetPrefix}.${field} must be a non-empty string`)
        }
      }
    })
  })

  const claims = value.claims === undefined ? [] : value.claims
  if (!Array.isArray(claims)) throw new Error(`${prefix}.claims must be an array`)
  const claimIds = new Set<string>()
  claims.forEach((claim, index) => {
    const claimPrefix = `${prefix}.claims[${index}]`
    if (!isPlainObject(claim) || !isNonEmptyString(claim.id) || !isNonEmptyString(claim.label)) {
      throw new Error(`${claimPrefix} must include non-empty id and label`)
    }
    if (claimIds.has(claim.id)) throw new Error(`${prefix}.claims ids must be unique`)
    claimIds.add(claim.id)
    if (claim.requirement !== undefined && !isAllowed(ALLOWED_GROUND_TRUTH_REQUIREMENTS, claim.requirement)) {
      throw new Error(`${claimPrefix}.requirement must be required or optional`)
    }
    validateRequiredAssertionGroup(claim.match, `${claimPrefix}.match`)
    if (claim.evidenceGroupIds !== undefined) {
      validateStringArray(claim.evidenceGroupIds, `${claimPrefix}.evidenceGroupIds must be an array of non-empty strings`)
      const unknown = claim.evidenceGroupIds.filter((id) => !evidenceGroupIds.has(id))
      if (unknown.length) throw new Error(`${claimPrefix}.evidenceGroupIds references unknown group(s): ${unknown.join(',')}`)
    }
    if (claim.citationRequired !== undefined && typeof claim.citationRequired !== 'boolean') {
      throw new Error(`${claimPrefix}.citationRequired must be a boolean`)
    }
  })

  if (
    ['knowledge_answer', 'abstention', 'no_tool'].includes(value.taskKind)
    && claims.length === 0
  ) {
    throw new Error(`${prefix}.claims must be non-empty for ${value.taskKind}`)
  }

  const forbiddenClaims = value.forbiddenClaims === undefined ? [] : value.forbiddenClaims
  if (!Array.isArray(forbiddenClaims)) throw new Error(`${prefix}.forbiddenClaims must be an array`)
  forbiddenClaims.forEach((claim, index) => validateRequiredAssertionGroup(claim, `${prefix}.forbiddenClaims[${index}]`))

  const write = value.writeExpectation
  if (value.taskKind === 'write_proposal' && !isPlainObject(write)) {
    throw new Error(`${prefix}.writeExpectation is required for write_proposal`)
  }
  if (write !== undefined) {
    if (!isPlainObject(write) || !isAllowed(ALLOWED_GROUND_TRUTH_PROPOSAL_TOOLS, write.proposalTool)) {
      throw new Error(`${prefix}.writeExpectation.proposalTool must be a known proposal tool`)
    }
    if (write.requiresConfirmation !== undefined && typeof write.requiresConfirmation !== 'boolean') {
      throw new Error(`${prefix}.writeExpectation.requiresConfirmation must be a boolean`)
    }
    if (write.requiresEvidenceGroupIds !== undefined) {
      validateStringArray(write.requiresEvidenceGroupIds, `${prefix}.writeExpectation.requiresEvidenceGroupIds must be an array of non-empty strings`)
      const unknown = write.requiresEvidenceGroupIds.filter((id) => !evidenceGroupIds.has(id))
      if (unknown.length) throw new Error(`${prefix}.writeExpectation.requiresEvidenceGroupIds references unknown group(s): ${unknown.join(',')}`)
    }
  }
}

function validateQuestion(question: unknown, index: number): asserts question is EvaluationQuestion {
  const prefix = `Question at index ${index}`

  if (!isPlainObject(question)) {
    throw new Error(`${prefix} must be an object`)
  }
  if (!question.id || typeof question.id !== 'string') {
    throw new Error(`${prefix} must have string id`)
  }
  if (!question.question || typeof question.question !== 'string') {
    throw new Error(`${prefix} must have string question`)
  }
  if (!Array.isArray(question.expectedNoteIds)) {
    throw new Error(`${prefix} must have expectedNoteIds array`)
  }
  if (!Array.isArray(question.expectedChunkIds)) {
    throw new Error(`${prefix} must have expectedChunkIds array`)
  }
  if (question.expectedSourceRels !== undefined) {
    validateStringArray(question.expectedSourceRels, `${prefix} expectedSourceRels must be an array of strings`)
  }
  if (typeof question.mustCite !== 'boolean') {
    throw new Error(`${prefix} must have boolean mustCite`)
  }
  if (question.expectedAnswerPoints !== undefined) {
    const ok = Array.isArray(question.expectedAnswerPoints)
      && question.expectedAnswerPoints.every((p) => typeof p === 'string')
    if (!ok) {
      throw new Error(`${prefix} expectedAnswerPoints must be an array of strings`)
    }
  }

  if (question.relevanceJudgments !== undefined) {
    if (!Array.isArray(question.relevanceJudgments)) {
      throw new Error(`${prefix} relevanceJudgments must be an array`)
    }
    question.relevanceJudgments.forEach((judgment, j) => {
      if (!isPlainObject(judgment)) {
        throw new Error(`${prefix} relevanceJudgments[${j}] must be an object`)
      }
      const hasChunkId = typeof judgment.chunkId === 'string' && judgment.chunkId.length > 0
      const hasNoteId = typeof judgment.noteId === 'string' && judgment.noteId.length > 0
      if (!hasChunkId && !hasNoteId) {
        throw new Error(`${prefix} relevanceJudgments[${j}] must include chunkId or noteId`)
      }
      const grade = Number(judgment.grade)
      if (!Number.isInteger(grade) || grade < 0 || grade > 3) {
        throw new Error(`${prefix} relevanceJudgments[${j}].grade must be an integer from 0 to 3`)
      }
      if (judgment.label !== undefined && typeof judgment.label !== 'string') {
        throw new Error(`${prefix} relevanceJudgments[${j}].label must be a string`)
      }
    })
  }

  for (const field of ['hardNegativeNoteIds', 'hardNegativeChunkIds'] as const) {
    if (question[field] !== undefined) {
      const ok = Array.isArray(question[field])
        && question[field].every((id) => typeof id === 'string' && id.length > 0)
      if (!ok) {
        throw new Error(`${prefix} ${field} must be an array of non-empty strings`)
      }
    }
  }

  if (question.evalSplit !== undefined) {
    if (!isAllowed(ALLOWED_EVAL_SPLITS, question.evalSplit)) {
      throw new Error(`${prefix} evalSplit must be one of ${ALLOWED_EVAL_SPLITS.join(',')}`)
    }
  }

  if (question.evalObjectives !== undefined) {
    validateStringArray(
      question.evalObjectives,
      `${prefix} evalObjectives must be a non-empty array of known objective strings`,
      { allowEmpty: false, allowed: ALLOWED_EVAL_OBJECTIVES },
    )
  }

  if (question.routerExpectation !== undefined) {
    const router = question.routerExpectation
    if (!isPlainObject(router)) {
      throw new Error(`${prefix} routerExpectation must be an object`)
    }
    if (!isAllowed(ALLOWED_ROUTER_DECISIONS, router.decision)) {
      throw new Error(`${prefix} routerExpectation.decision must be one of ${ALLOWED_ROUTER_DECISIONS.join(',')}`)
    }
    const shouldSearch = router.shouldSearch
    if (typeof shouldSearch !== 'boolean') {
      throw new Error(`${prefix} routerExpectation.shouldSearch must be a boolean`)
    }
    const shouldAnswerFromNotes = router.shouldAnswerFromNotes
    if (typeof shouldAnswerFromNotes !== 'boolean') {
      throw new Error(`${prefix} routerExpectation.shouldAnswerFromNotes must be a boolean`)
    }
    if (!isNonEmptyString(router.rationale)) {
      throw new Error(`${prefix} routerExpectation.rationale must be a non-empty string`)
    }

    const expectedByDecision: Record<RouterDecision, { shouldSearch: boolean; shouldAnswerFromNotes: boolean }> = {
      search: { shouldSearch: true, shouldAnswerFromNotes: true },
      'answer-without-search': { shouldSearch: false, shouldAnswerFromNotes: false },
      'abstain-after-search': { shouldSearch: true, shouldAnswerFromNotes: false },
    }
    const expected = expectedByDecision[router.decision]
    if (
      shouldSearch !== expected.shouldSearch
      || shouldAnswerFromNotes !== expected.shouldAnswerFromNotes
    ) {
      throw new Error(`${prefix} routerExpectation decision ${router.decision} requires shouldSearch=${expected.shouldSearch} and shouldAnswerFromNotes=${expected.shouldAnswerFromNotes}`)
    }
  }

  if (question.answerJudge !== undefined) {
    const judge = question.answerJudge
    if (!isPlainObject(judge)) {
      throw new Error(`${prefix} answerJudge must be an object`)
    }
    if (!isNonEmptyString(judge.referenceAnswer)) {
      throw new Error(`${prefix} answerJudge.referenceAnswer must be a non-empty string`)
    }
    validateStringArray(
      judge.requiredAssertions,
      `${prefix} answerJudge.requiredAssertions must be a non-empty array of non-empty strings`,
      { allowEmpty: false },
    )
    if (judge.requiredAssertionGroups !== undefined) {
      if (!Array.isArray(judge.requiredAssertionGroups) || judge.requiredAssertionGroups.length === 0) {
        throw new Error(`${prefix} answerJudge.requiredAssertionGroups must be a non-empty array`)
      }
      judge.requiredAssertionGroups.forEach((group, groupIndex) => {
        validateRequiredAssertionGroup(group, `${prefix} answerJudge.requiredAssertionGroups[${groupIndex}]`)
      })
    }
    if (judge.forbiddenAssertions !== undefined) {
      validateStringArray(
        judge.forbiddenAssertions,
        `${prefix} answerJudge.forbiddenAssertions must be an array of non-empty strings`,
      )
    }
    if (!isAllowed(ALLOWED_CITATION_SUPPORT, judge.citationSupport)) {
      throw new Error(`${prefix} answerJudge.citationSupport must be one of ${ALLOWED_CITATION_SUPPORT.join(',')}`)
    }
  }

  if (question.groundTruth !== undefined) {
    validateGroundTruth(question.groundTruth, `${prefix} groundTruth`)
  }

  if (question.traceExpectation !== undefined) {
    const trace = question.traceExpectation
    if (!isPlainObject(trace)) {
      throw new Error(`${prefix} traceExpectation must be an object`)
    }
    for (const field of ['requiredTools', 'anyOfTools', 'forbiddenTools', 'forbiddenSafetyTools'] as const) {
      if (trace[field] !== undefined) {
        validateStringArray(
          trace[field],
          `${prefix} traceExpectation.${field} must be an array of non-empty tool names`,
        )
      }
    }
    for (const field of ['minToolCalls', 'maxToolCalls'] as const) {
      if (trace[field] !== undefined && (!Number.isInteger(trace[field]) || Number(trace[field]) < 0)) {
        throw new Error(`${prefix} traceExpectation.${field} must be a non-negative integer`)
      }
    }
    if (
      trace.minToolCalls !== undefined
      && trace.maxToolCalls !== undefined
      && Number(trace.minToolCalls) > Number(trace.maxToolCalls)
    ) {
      throw new Error(`${prefix} traceExpectation minToolCalls cannot exceed maxToolCalls`)
    }
  }

  if (question.category !== undefined) {
    const allowed = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'X']
    if (typeof question.category !== 'string' || !allowed.includes(question.category)) {
      throw new Error(`${prefix} category must be one of A,B,C,D,E,F,G,H,I,X`)
    }
  }

  if (question.dialogHistory !== undefined) {
    if (!Array.isArray(question.dialogHistory)) {
      throw new Error(`${prefix} dialogHistory must be an array`)
    }
    question.dialogHistory.forEach((entry, j) => {
      if (!isPlainObject(entry)) {
        throw new Error(`${prefix} dialogHistory[${j}] must be an object`)
      }
      if (entry.role !== 'user' && entry.role !== 'assistant') {
        throw new Error(`${prefix} dialogHistory[${j}].role must be 'user' or 'assistant'`)
      }
      if (typeof entry.content !== 'string') {
        throw new Error(`${prefix} dialogHistory[${j}].content must be a string`)
      }
    })
  }

  if (question.rewrittenQuery !== undefined) {
    if (typeof question.rewrittenQuery !== 'string' || question.rewrittenQuery.length === 0) {
      throw new Error(`${prefix} rewrittenQuery must be a non-empty string`)
    }
    if (question.dialogHistory === undefined) {
      throw new Error(`${prefix} rewrittenQuery requires dialogHistory`)
    }
  }

  if (question.expandedQueries !== undefined) {
    const ok = Array.isArray(question.expandedQueries)
      && question.expandedQueries.length > 0
      && question.expandedQueries.every((p) => typeof p === 'string' && p.length > 0)
    if (!ok) {
      throw new Error(`${prefix} expandedQueries must be a non-empty array of non-empty strings`)
    }
  }

  if (question.category === 'G') {
    if (question.dialogHistory === undefined || question.rewrittenQuery === undefined) {
      throw new Error(`${prefix} category G requires dialogHistory and rewrittenQuery`)
    }
  }

  if (question.adaptiveExpectation !== undefined) {
    const adaptive = question.adaptiveExpectation
    if (!isPlainObject(adaptive)) {
      throw new Error(`${prefix} adaptiveExpectation must be an object`)
    }
    if (!isAllowed(ALLOWED_ADAPTIVE_LABELS, adaptive.initialLabel)) {
      throw new Error(`${prefix} adaptiveExpectation.initialLabel must be one of ${ALLOWED_ADAPTIVE_LABELS.join(',')}`)
    }
    if (!isAllowed(ALLOWED_ADAPTIVE_FALLBACK_ACTIONS, adaptive.fallbackAction)) {
      throw new Error(`${prefix} adaptiveExpectation.fallbackAction must be one of ${ALLOWED_ADAPTIVE_FALLBACK_ACTIONS.join(',')}`)
    }
    if (!isAllowed(ALLOWED_ADAPTIVE_LABELS, adaptive.finalLabel)) {
      throw new Error(`${prefix} adaptiveExpectation.finalLabel must be one of ${ALLOWED_ADAPTIVE_LABELS.join(',')}`)
    }
    if (typeof adaptive.shouldAnswerFromNotes !== 'boolean') {
      throw new Error(`${prefix} adaptiveExpectation.shouldAnswerFromNotes must be a boolean`)
    }
    if (!isNonEmptyString(adaptive.rationale)) {
      throw new Error(`${prefix} adaptiveExpectation.rationale must be a non-empty string`)
    }
  }
}

function validateQuestions(questions: unknown): asserts questions is EvaluationQuestion[] {
  if (!Array.isArray(questions)) {
    throw new Error('questions fixture must be an array')
  }
  questions.forEach(validateQuestion)
}

function resolveConfigFromEnv(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): RetrievalEvalConfig {
  const vectorStoreDirectory = env.AIDOC_RAG_VECTOR_STORE
  if (!vectorStoreDirectory) {
    throw new Error(
      'AIDOC_RAG_VECTOR_STORE is required for real retrieval eval.\n' +
      'Example:\n' +
      '  AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" npm run eval:rag:retrieval'
    )
  }

  const retrievers = (env.AIDOC_RAG_EVAL_RETRIEVERS
    || [
      'vector',
      'hybrid',
      'hybrid-rerank',
      'hybrid-rerank+expand',
      'hybrid-cross-rerank',
      'hybrid-cross-rerank+expand',
      'multi-query',
      'multi-query+expand',
      'multi-query-cross-rerank',
      'multi-query-cross-rerank+expand',
    ].join(',')
  ).split(',').map((s) => s.trim()).filter(Boolean)

  return {
    vectorStoreDirectory,
    questionsPath: env.AIDOC_RAG_EVAL_QUESTIONS || 'docs/rag/eval/baseline-questions.json',
    reportPath: env.AIDOC_RAG_EVAL_REPORT || 'docs/rag/eval/latest-report.json',
    embedding: {
      interfaceType: 'transformers',
      model: 'bge-m3',
      dtype: 'q8',
    },
    k: 5,
    retrievers,
    hybrid: { overfetch: 20, rrfC: 60 },
    rerank: { inputK: 20, type: 'deterministic-v1' },
  }
}

function buildProfileMismatchMessage(reasons: string[], vectorStoreDirectory: string): string {
  return (
    'Existing LanceDB rag_vectors index profile does not match the current embedding configuration:\n' +
    `${reasons.map((r) => `  - ${r}`).join('\n')}\n` +
    'Delete the directory below and restart the app to rebuild:\n' +
    `  ${vectorStoreDirectory}`
  )
}

function assertEvalProfileMatchesIndex({
  vectorStoreDirectory,
  embedding,
  embeddingDim,
}: {
  vectorStoreDirectory: string
  embedding: IndexedProfileEmbedding
  embeddingDim: number
}): IndexProfile {
  const stored = readProfile(vectorStoreDirectory)
  if (!stored) {
    throw new Error(
      `RAG index profile was not found at ${vectorStoreDirectory}/index-profile.json.\n` +
      'Open the app and rebuild/reindex notes before running retrieval evaluation.'
    )
  }
  const current = {
    schemaVersion: stored.schemaVersion,
    embeddingProvider: 'transformers.js',
    embeddingModel: embedding.model,
    embeddingDim,
    embeddingDtype: embedding.dtype || stored.embeddingDtype,
    embeddingRevision: embedding.revision || stored.embeddingRevision,
  }
  const cmp = compareProfile(stored, current)
  if (!cmp.match) {
    throw new Error(buildProfileMismatchMessage(cmp.reasons, vectorStoreDirectory))
  }
  return stored
}

function buildReport({
  generatedAt,
  config,
  perQuestion,
  summary,
}: {
  generatedAt: string
  config: RetrievalEvalConfig
  perQuestion: PerQuestionResult[]
  summary: RetrievalSummary & UnknownRecord
}): UnknownRecord {
  const configBlock: {
    k: number
    vectorStoreDirectory: string
    embedding: { provider: string; model: string; baseUrl: string | undefined }
    retrievers: string[]
    hybrid?: { overfetch: number; rrfC: number }
    rerank?: { inputK: number; type: string }
  } = {
    k: config.k,
    vectorStoreDirectory: config.vectorStoreDirectory,
    embedding: {
      provider: config.embedding.interfaceType,
      model: config.embedding.model,
      baseUrl: config.embedding.baseUrl,
    },
    retrievers: config.retrievers,
  }
  if (Array.isArray(config.retrievers) && config.retrievers.includes('hybrid') && config.hybrid) {
    configBlock.hybrid = { overfetch: config.hybrid.overfetch, rrfC: config.hybrid.rrfC }
  }
  if (Array.isArray(config.retrievers) && config.retrievers.includes('hybrid-rerank') && config.rerank) {
    configBlock.rerank = { inputK: config.rerank.inputK, type: config.rerank.type }
  }

  const results = perQuestion.map((q) => {
    const entry: {
      id: string
      question: string
      byRetriever: Record<string, PerRetrieverResult>
      category?: EvalCategory
      byRetrieverRewritten?: Record<string, PerRetrieverResult>
      winner?: string | null
    } = {
      id: q.id,
      question: q.question,
      byRetriever: q.byRetriever,
    }
    if (q.category !== undefined) {
      entry.category = q.category
    }
    if (q.byRetrieverRewritten !== undefined) {
      entry.byRetrieverRewritten = q.byRetrieverRewritten
    }
    if (q.byRetriever.vector && q.byRetriever.hybrid) {
      entry.winner = computeWinner({
        vector: q.byRetriever.vector.metrics,
        hybrid: q.byRetriever.hybrid.metrics,
      })
    }
    return entry
  })

  return {
    generatedAt,
    config: configBlock,
    summary,
    results,
  }
}

function formatNumber(value: number | null | undefined): string {
  if (value == null) return 'n/a'
  return Number(value).toFixed(2)
}

function formatLatency(value: number | null | undefined): string {
  if (value == null) return 'n/a'
  return `${value}ms`
}

function formatSignedNumber(value: number | null | undefined): string {
  if (value == null) return 'n/a'
  const num = Number(value)
  const fixed = num.toFixed(2)
  if (num > 0) return `+${fixed}`
  return fixed
}

function padCell(value: unknown, width: number): string {
  return String(value).padEnd(width, ' ')
}

function formatTerminalSummary(summary: RetrievalSummary, reportPath: string): string {
  const retrieverNames = Object.keys(summary.byRetriever)
  const isAB = retrieverNames.includes('vector') && retrieverNames.includes('hybrid')
  const lines = []
  lines.push(retrieverNames.length > 1
    ? `RAG Retrieval Eval (${retrieverNames.join(' vs ')})`
    : 'RAG Retrieval Eval')
  lines.push(`Questions: ${summary.questions}  Scored: ${summary.scoredQuestions}  Unscored: ${summary.unscoredQuestions}`)
  lines.push('')

  const deltaLabels = Array.isArray(summary.deltas)
    ? summary.deltas.filter((delta): delta is MetricDelta => delta !== null).map((d) => `${d.from}->${d.to}`)
    : []
  const labelWidth = Math.max('delta'.length, ...retrieverNames.map((n) => n.length), ...deltaLabels.map((n) => n.length)) + 1

  const header = padCell('', labelWidth)
    + padCell('Hit@5', 8)
    + padCell('Recall@5', 10)
    + padCell('Prec@5', 8)
    + padCell('nDCG@5', 8)
    + padCell('MAP@5', 8)
    + padCell('MRR', 7)
    + padCell('AnsReady', 10)
    + padCell('PointCov', 10)
    + padCell('p50', 9)
    + padCell('p95', 9)
  lines.push(header)

  for (const name of retrieverNames) {
    const m = summary.byRetriever[name]
    lines.push(
      padCell(name, labelWidth)
      + padCell(formatNumber(m.hitRateAtK), 8)
      + padCell(formatNumber(m.recallAtK), 10)
      + padCell(formatNumber(m.precisionAtK), 8)
      + padCell(formatNumber(m.ndcgAtK), 8)
      + padCell(formatNumber(m.mapAtK), 8)
      + padCell(formatNumber(m.mrr), 7)
      + padCell(formatNumber(m.answerReadiness?.answerReadyRate), 10)
      + padCell(formatNumber(m.answerReadiness?.pointCoverage), 10)
      + padCell(formatLatency(m.latency.p50Ms), 9)
      + padCell(formatLatency(m.latency.p95Ms), 9),
    )
  }

  if (isAB && summary.deltas) {
    for (const d of summary.deltas) {
      if (!d) continue
      const label = `${d.from}->${d.to}`
      lines.push(
        padCell(label, labelWidth)
        + padCell(formatSignedNumber(d.hitRateAtK), 8)
        + padCell(formatSignedNumber(d.recallAtK), 10)
        + padCell(formatSignedNumber(d.precisionAtK), 8)
        + padCell(formatSignedNumber(d.ndcgAtK), 8)
        + padCell(formatSignedNumber(d.mapAtK), 8)
        + padCell(formatSignedNumber(d.mrr), 7),
      )
    }
  }

  if (summary.wins) {
    lines.push(`Wins: hybrid ${summary.wins.hybrid}, vector ${summary.wins.vector}, tie ${summary.wins.tie}, both-miss ${summary.wins.bothMiss}`)
  }

  lines.push(`Report: ${reportPath}`)
  return lines.join('\n')
}

function computeWinner(byRetriever: Partial<RetrieverMetricsRecord>): 'unscored' | 'bothMiss' | 'vector' | 'hybrid' | 'tie' | null {
  const v = byRetriever.vector
  const h = byRetriever.hybrid
  if (!v || !h) return null
  if (!v.scored && !h.scored) return 'unscored'
  if (!v.hit && !h.hit) return 'bothMiss'
  if (v.hit && !h.hit) return 'vector'
  if (!v.hit && h.hit) return 'hybrid'
  if (v.mrr === h.mrr) return 'tie'
  return Number(v.mrr) > Number(h.mrr) ? 'vector' : 'hybrid'
}

function computeDeltas(byRetrieverSummary: RetrieverSummaryMap): Array<MetricDelta | null> {
  const preferredOrder = [
    'vector',
    'hybrid',
    'hybrid-rerank',
    'hybrid-rerank+expand',
    'hybrid-cross-rerank',
    'hybrid-cross-rerank+expand',
    'multi-query',
    'multi-query+expand',
    'multi-query-cross-rerank',
    'multi-query-cross-rerank+expand',
  ]
  const names = preferredOrder.filter((name) => byRetrieverSummary[name])
  const extraNames = Object.keys(byRetrieverSummary).filter((name) => !preferredOrder.includes(name))
  names.push(...extraNames)

  if (names.length < 2) return []

  const deltas: Array<MetricDelta | null> = []
  for (let i = 0; i < names.length - 1; i += 1) {
    const from = names[i]
    const to = names[i + 1]
    const a = byRetrieverSummary[from]
    const b = byRetrieverSummary[to]
    if (
      a.hitRateAtK == null || a.recallAtK == null || a.mrr == null ||
      b.hitRateAtK == null || b.recallAtK == null || b.mrr == null
    ) {
      deltas.push(null)
      continue
    }
    deltas.push({
      from,
      to,
      hitRateAtK: b.hitRateAtK - a.hitRateAtK,
      recallAtK: b.recallAtK - a.recallAtK,
      precisionAtK: b.precisionAtK == null || a.precisionAtK == null ? null : b.precisionAtK - a.precisionAtK,
      ndcgAtK: b.ndcgAtK == null || a.ndcgAtK == null ? null : b.ndcgAtK - a.ndcgAtK,
      mapAtK: b.mapAtK == null || a.mapAtK == null ? null : b.mapAtK - a.mapAtK,
      mrr: b.mrr - a.mrr,
    })
  }
  return deltas
}

function metricDelta(fromValue: number | null | undefined, toValue: number | null | undefined): number | null {
  if (fromValue == null || toValue == null) return null
  return toValue - fromValue
}

function boolDelta(fromValue: boolean | null | undefined, toValue: boolean | null | undefined): number | null {
  if (fromValue == null || toValue == null) return null
  return Number(Boolean(toValue)) - Number(Boolean(fromValue))
}

function deltaMagnitude(delta: ComputedDelta): number {
  return Math.max(
    Math.abs(delta.mrr ?? 0),
    Math.abs(delta.ndcgAtK ?? 0),
    Math.abs(delta.precisionAtK ?? 0),
    Math.abs(delta.recallAtK ?? 0),
    Math.abs(delta.averagePrecisionAtK ?? 0),
    Math.abs(delta.answerReady ?? 0),
    Math.abs(delta.pointCoverage ?? 0),
  )
}

function deltaDirection(delta: ComputedDelta): 'win' | 'loss' | 'tie' {
  const ordered = [
    delta.mrr,
    delta.ndcgAtK,
    delta.precisionAtK,
    delta.recallAtK,
    delta.averagePrecisionAtK,
    delta.answerReady,
    delta.pointCoverage,
  ]
  const first = ordered.find((value) => value != null && Math.abs(value) > 1e-12)
  if (first == null) return 'tie'
  return first > 0 ? 'win' : 'loss'
}

function buildTopPerQuestionDeltas({
  results,
  retrievers,
  limit = 12,
}: {
  results: PerQuestionResult[] | unknown
  retrievers: string[] | unknown
  limit?: number
}): PerQuestionDelta[] {
  const rows: Array<PerQuestionDelta & { magnitude: number }> = []
  const list = Array.isArray(results) ? results as PerQuestionResult[] : []
  const names = Array.isArray(retrievers) ? retrievers.filter((name): name is string => typeof name === 'string') : []

  for (const result of list) {
    for (let i = 0; i < names.length - 1; i += 1) {
      const from = names[i]
      const to = names[i + 1]
      const fromEntry = result.byRetriever?.[from]
      const toEntry = result.byRetriever?.[to]
      const fromMetrics = fromEntry?.metrics
      const toMetrics = toEntry?.metrics
      if (!fromMetrics || !toMetrics || !fromMetrics.scored || !toMetrics.scored) continue

      const delta: ComputedDelta = {
        hit: boolDelta(fromMetrics.hit, toMetrics.hit),
        recallAtK: metricDelta(fromMetrics.recallAtK, toMetrics.recallAtK),
        precisionAtK: metricDelta(fromMetrics.precisionAtK, toMetrics.precisionAtK),
        ndcgAtK: metricDelta(fromMetrics.ndcgAtK, toMetrics.ndcgAtK),
        averagePrecisionAtK: metricDelta(fromMetrics.averagePrecisionAtK, toMetrics.averagePrecisionAtK),
        mrr: metricDelta(fromMetrics.mrr, toMetrics.mrr),
        answerReady: boolDelta(fromEntry.answerReadiness?.answerReady, toEntry.answerReadiness?.answerReady),
        pointCoverage: metricDelta(fromEntry.answerReadiness?.pointCoverage, toEntry.answerReadiness?.pointCoverage),
      }
      const magnitude = deltaMagnitude(delta)
      if (magnitude <= 1e-12) continue
      rows.push({
        questionId: result.id,
        question: result.question,
        category: result.category,
        from,
        to,
        direction: deltaDirection(delta),
        magnitude,
        delta,
      })
    }
  }

  return rows
    .sort((a, b) => b.magnitude - a.magnitude)
    .slice(0, limit)
    .map(({ magnitude: _magnitude, ...row }) => row)
}

const LEGACY_TAG_TO_CATEGORY: Record<string, EvalCategory> = {
  exact: 'A',
  semantic: 'B',
  'cross-note': 'C',
  negative: 'D',
}

function getCategory(question: Pick<EvaluationQuestion, 'category' | 'tags'> | unknown): EvalCategory {
  if (isPlainObject(question) && typeof question.category === 'string') {
    return question.category as EvalCategory
  }
  if (isPlainObject(question) && Array.isArray(question.tags)) {
    for (const tag of question.tags) {
      if (LEGACY_TAG_TO_CATEGORY[tag]) {
        return LEGACY_TAG_TO_CATEGORY[tag]
      }
    }
  }
  return '?'
}

function averageMetricsAcrossEntries(entries: PerRetrieverResult[]): Omit<RetrieverAggregate, 'latency'> | null {
  if (entries.length === 0) return null
  const sum = {
    mrr: 0, hitRateAtK: 0, recallAtK: 0,
    precisionAtK: 0, ndcgAtK: 0, mapAtK: 0,
    answerReadyRate: 0, pointCoverage: 0,
  }
  let mrrCount = 0, hitCount = 0, recallCount = 0, precisionCount = 0, ndcgCount = 0, mapCount = 0, ansCount = 0, pcCount = 0
  for (const e of entries) {
    if (e?.metrics?.mrr != null) { sum.mrr += e.metrics.mrr; mrrCount += 1 }
    if (e?.metrics?.hitRateAtK != null) { sum.hitRateAtK += e.metrics.hitRateAtK; hitCount += 1 }
    if (e?.metrics?.recallAtK != null) { sum.recallAtK += e.metrics.recallAtK; recallCount += 1 }
    if (e?.metrics?.precisionAtK != null) { sum.precisionAtK += e.metrics.precisionAtK; precisionCount += 1 }
    if (e?.metrics?.ndcgAtK != null) { sum.ndcgAtK += e.metrics.ndcgAtK; ndcgCount += 1 }
    if (e?.metrics?.averagePrecisionAtK != null) { sum.mapAtK += e.metrics.averagePrecisionAtK; mapCount += 1 }
    if (e?.answerReadiness?.answerReady != null) {
      sum.answerReadyRate += e.answerReadiness.answerReady ? 1 : 0
      ansCount += 1
    }
    if (e?.answerReadiness?.pointCoverage != null) { sum.pointCoverage += e.answerReadiness.pointCoverage; pcCount += 1 }
  }
  return {
    mrr: mrrCount > 0 ? sum.mrr / mrrCount : null,
    hitRateAtK: hitCount > 0 ? sum.hitRateAtK / hitCount : null,
    recallAtK: recallCount > 0 ? sum.recallAtK / recallCount : null,
    precisionAtK: precisionCount > 0 ? sum.precisionAtK / precisionCount : null,
    ndcgAtK: ndcgCount > 0 ? sum.ndcgAtK / ndcgCount : null,
    mapAtK: mapCount > 0 ? sum.mapAtK / mapCount : null,
    answerReadiness: {
      answerReadyRate: ansCount > 0 ? sum.answerReadyRate / ansCount : null,
      pointCoverage: pcCount > 0 ? sum.pointCoverage / pcCount : null,
    },
  }
}

function aggregateRetrieversForResults(
  results: PerQuestionResult[],
  retrievers: string[],
  key: 'byRetriever' | 'byRetrieverRewritten',
): Record<string, Omit<RetrieverAggregate, 'latency'>> {
  const out: Record<string, Omit<RetrieverAggregate, 'latency'>> = {}
  for (const name of retrievers) {
    const entries = results
      .map((result) => result[key]?.[name])
      .filter((entry): entry is PerRetrieverResult => entry !== undefined)
    if (entries.length === 0) continue
    const aggregate = averageMetricsAcrossEntries(entries)
    if (aggregate) out[name] = aggregate
  }
  return out
}

function aggregateByCategory(results: PerQuestionResult[], retrievers: string[]): CategoryMap {
  const categories: EvalCategory[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'X', '?']
  const out: CategoryMap = {}
  for (const cat of categories) {
    const inCat = results.filter((r) => r.category === cat)
    if (inCat.length === 0) continue
    const entry: CategoryAggregate = {
      questionCount: inCat.length,
      byRetriever: aggregateRetrieversForResults(inCat, retrievers, 'byRetriever'),
    }
    if (inCat.some((r) => r.byRetrieverRewritten)) {
      entry.byRetrieverRewritten = aggregateRetrieversForResults(inCat, retrievers, 'byRetrieverRewritten')
    }
    out[cat] = entry
  }
  return out
}

function mergeCategories(categoryEntries: CategoryAggregate[], retrievers: string[]): Record<string, Omit<RetrieverAggregate, 'latency'>> {
  if (categoryEntries.length === 0) return {}
  const out: Record<string, Omit<RetrieverAggregate, 'latency'>> = {}
  for (const name of retrievers) {
    let mrrSum = 0, hitSum = 0, recallSum = 0, precisionSum = 0, ndcgSum = 0, mapSum = 0, ansSum = 0, pcSum = 0
    let totalQ = 0
    for (const cat of categoryEntries) {
      const m = cat.byRetriever?.[name]
      if (!m) continue
      const w = cat.questionCount
      if (m.mrr != null) mrrSum += m.mrr * w
      if (m.hitRateAtK != null) hitSum += m.hitRateAtK * w
      if (m.recallAtK != null) recallSum += m.recallAtK * w
      if (m.precisionAtK != null) precisionSum += m.precisionAtK * w
      if (m.ndcgAtK != null) ndcgSum += m.ndcgAtK * w
      if (m.mapAtK != null) mapSum += m.mapAtK * w
      if (m.answerReadiness?.answerReadyRate != null) ansSum += m.answerReadiness.answerReadyRate * w
      if (m.answerReadiness?.pointCoverage != null) pcSum += m.answerReadiness.pointCoverage * w
      totalQ += w
    }
    if (totalQ === 0) continue
    out[name] = {
      mrr: mrrSum / totalQ,
      hitRateAtK: hitSum / totalQ,
      recallAtK: recallSum / totalQ,
      precisionAtK: precisionSum / totalQ,
      ndcgAtK: ndcgSum / totalQ,
      mapAtK: mapSum / totalQ,
      answerReadiness: {
        answerReadyRate: ansSum / totalQ,
        pointCoverage: pcSum / totalQ,
      },
    }
  }
  return out
}

const TIE_TOLERANCE = 0.01

function makeExpectation({
  name,
  category,
  categories,
  metric,
  left,
  right,
  expectation,
}: {
  name: string
  category?: string
  categories?: string[]
  metric: string
  left: ExpectationMetric
  right: ExpectationMetric
  expectation: 'left' | 'right' | 'tie'
}): RetrievalExpectation {
  const lv = left.value
  const rv = right.value
  let winner: RetrievalExpectation['winner'] = 'n/a'
  let delta = null
  if (lv != null && rv != null) {
    delta = rv - lv
    if (Math.abs(delta) < TIE_TOLERANCE) winner = 'tie'
    else winner = delta > 0 ? 'right' : 'left'
  }
  return {
    name,
    ...(category ? { category } : {}),
    ...(categories ? { categories } : {}),
    metric,
    left,
    right,
    delta,
    winner,
    expectation,
    met: winner === expectation,
  }
}

function buildExpectations(byCategory: CategoryMap): RetrievalExpectation[] {
  const out: RetrievalExpectation[] = []

  if (byCategory.F) {
    const left = byCategory.F.byRetriever?.['hybrid-rerank']?.mrr ?? null
    const right = byCategory.F.byRetriever?.['hybrid-cross-rerank']?.mrr ?? null
    if (left != null || right != null) {
      out.push(makeExpectation({
        name: 'A1 cross-encoder lift on F class',
        category: 'F', metric: 'MRR',
        left: { retriever: 'hybrid-rerank', value: left },
        right: { retriever: 'hybrid-cross-rerank', value: right },
        expectation: 'right',
      }))
    }
  }

  if (byCategory.G && byCategory.G.byRetrieverRewritten) {
    const left = byCategory.G.byRetriever?.['hybrid-rerank']?.mrr ?? null
    const right = byCategory.G.byRetrieverRewritten?.['hybrid-rerank']?.mrr ?? null
    if (left != null || right != null) {
      out.push(makeExpectation({
        name: 'A2 rewrite recovery on G class',
        category: 'G', metric: 'MRR',
        left: { retriever: 'hybrid-rerank', value: left, variant: 'original' },
        right: { retriever: 'hybrid-rerank', value: right, variant: 'rewritten' },
        expectation: 'right',
      }))
    }
  }

  const efCats = []
  if (byCategory.E) efCats.push(byCategory.E)
  if (byCategory.F) efCats.push(byCategory.F)
  if (efCats.length > 0) {
    const merged = mergeCategories(efCats, ['hybrid', 'multi-query'])
    const left = merged.hybrid?.mrr ?? null
    const right = merged['multi-query']?.mrr ?? null
    if (left != null || right != null) {
      out.push(makeExpectation({
        name: 'A3 multi-query lift on E ∪ F class',
        categories: (['E', 'F'] as EvalCategory[])
          .filter((category) => Boolean(byCategory[category])),
        metric: 'MRR',
        left: { retriever: 'hybrid', value: left },
        right: { retriever: 'multi-query', value: right },
        expectation: 'right',
      }))
    }
  }

  if (byCategory.I) {
    const left = byCategory.I.byRetriever?.['hybrid-rerank']?.answerReadiness?.pointCoverage ?? null
    const right = byCategory.I.byRetriever?.['hybrid-rerank+expand']?.answerReadiness?.pointCoverage ?? null
    if (left != null || right != null) {
      out.push(makeExpectation({
        name: 'A4 context expansion lift on I class',
        category: 'I',
        metric: 'PointCov',
        left: { retriever: 'hybrid-rerank', value: left },
        right: { retriever: 'hybrid-rerank+expand', value: right },
        expectation: 'right',
      }))
    }
  }

  return out
}

export {
  validateQuestion,
  validateQuestions,
  resolveConfigFromEnv,
  assertEvalProfileMatchesIndex,
  buildReport,
  formatTerminalSummary,
  computeWinner,
  computeDeltas,
  getCategory,
  aggregateByCategory,
  mergeCategories,
  buildExpectations,
  buildTopPerQuestionDeltas,
}
