export type EvalSplit = 'dev' | 'holdout'
export type EvalCategory = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'X' | '?'
export type EvalObjective =
  | 'retrieval-recall'
  | 'noise-ranking'
  | 'query-rewrite'
  | 'query-expansion'
  | 'context-expansion'
  | 'router'
  | 'abstention'
  | 'answer-quality'
  | 'citation-support'
  | 'adaptive-readiness'
  | 'adaptive-outcome'

export type RouterDecision = 'search' | 'answer-without-search' | 'abstain-after-search'
export type CitationSupport = 'required' | 'optional' | 'forbidden'
export type AdaptiveReadinessLabel = 'enough' | 'query_mismatch' | 'ranking_uncertain' | 'no_evidence'
export type AdaptiveFallbackAction = 'none' | 'second-search' | 'cross-rerank' | 'abstain'

export interface RelevanceJudgment {
  chunkId?: string
  noteId?: string
  grade: 0 | 1 | 2 | 3
  label?: string
}

export interface RouterExpectation {
  decision: RouterDecision
  shouldSearch: boolean
  shouldAnswerFromNotes: boolean
  rationale: string
}

export interface RequiredAssertionGroup {
  label: string
  allOf?: string[]
  anyOf?: string[]
}

export interface AnswerJudge {
  referenceAnswer: string
  requiredAssertions: string[]
  requiredAssertionGroups?: RequiredAssertionGroup[]
  forbiddenAssertions?: string[]
  citationSupport: CitationSupport
}

export interface AdaptiveExpectation {
  initialLabel: AdaptiveReadinessLabel
  fallbackAction: AdaptiveFallbackAction
  finalLabel: AdaptiveReadinessLabel
  shouldAnswerFromNotes: boolean
  rationale: string
}

export interface AgentTraceExpectation {
  requiredTools?: string[]
  anyOfTools?: string[]
  forbiddenTools?: string[]
  minToolCalls?: number
  maxToolCalls?: number
}

export interface EvaluationQuestion {
  id: string
  question: string
  expectedNoteIds: string[]
  expectedChunkIds: string[]
  expectedSourceRels?: string[]
  mustCite: boolean
  expectedAnswerPoints?: string[]
  relevanceJudgments?: RelevanceJudgment[]
  hardNegativeNoteIds?: string[]
  hardNegativeChunkIds?: string[]
  evalSplit?: EvalSplit
  evalObjectives?: EvalObjective[]
  routerExpectation?: RouterExpectation
  answerJudge?: AnswerJudge
  category?: Exclude<EvalCategory, '?'>
  tags?: string[]
  dialogHistory?: Array<{ role: 'user' | 'assistant'; content: string }>
  rewrittenQuery?: string
  expandedQueries?: string[]
  adaptiveExpectation?: AdaptiveExpectation
  traceExpectation?: AgentTraceExpectation
}

export interface RetrievalMetrics {
  scored: boolean
  hit: boolean | null
  hitRateAtK: number | null
  recallAtK: number | null
  precisionAtK: number | null
  ndcgAtK: number | null
  averagePrecisionAtK: number | null
  mapAtK: number | null
  mrr: number | null
  latency?: { p50Ms: number | null; p95Ms: number | null }
}

export interface AnswerReadinessMetrics {
  answerReady: boolean | null
  pointCoverage: number | null
}

export interface PerRetrieverResult {
  metrics: RetrievalMetrics
  answerReadiness?: AnswerReadinessMetrics
  trace?: unknown
}

export interface PerQuestionRetrievalResult {
  id: string
  question: string
  category?: EvalCategory
  byRetriever: Record<string, PerRetrieverResult>
  byRetrieverRewritten?: Record<string, PerRetrieverResult>
}

export interface RetrieverAggregate {
  hitRateAtK: number | null
  recallAtK: number | null
  precisionAtK: number | null
  ndcgAtK: number | null
  mapAtK: number | null
  mrr: number | null
  answerReadiness?: {
    answerReadyRate: number | null
    pointCoverage: number | null
  }
  latency: { p50Ms: number | null; p95Ms: number | null }
}

export interface CategoryAggregate {
  questionCount: number
  byRetriever: Record<string, Omit<RetrieverAggregate, 'latency'>>
  byRetrieverRewritten?: Record<string, Omit<RetrieverAggregate, 'latency'>>
}

export interface MetricDelta {
  from: string
  to: string
  hitRateAtK: number | null
  recallAtK: number | null
  precisionAtK: number | null
  ndcgAtK: number | null
  mapAtK: number | null
  mrr: number | null
}
