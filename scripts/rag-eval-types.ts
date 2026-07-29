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

/**
 * A stable reference to the frozen corpus used when a Gold case was authored.
 * `chunkId` is useful for locating the original span, while `contentHash` and
 * `sourceRel` survive a later re-chunking much better.
 */
export interface GroundTruthEvidenceTarget {
  sourceRel?: string
  noteId?: string
  chunkId?: string
  contentHash?: string
  anchorText?: string
}

export interface GroundTruthEvidenceGroup {
  id: string
  label: string
  /** Required groups are AND-ed; targets inside one group are alternatives. */
  requirement?: 'required' | 'optional'
  targets: GroundTruthEvidenceTarget[]
}

export interface GroundTruthClaim {
  id: string
  label: string
  requirement?: 'required' | 'optional'
  /** Deterministic, high-precision acceptance hints; not a semantic reference answer. */
  match: RequiredAssertionGroup
  /** Evidence groups that can directly support this claim. */
  evidenceGroupIds?: string[]
  /** Defaults to the case's citation policy for factual knowledge answers. */
  citationRequired?: boolean
}

export interface GroundTruthWriteExpectation {
  proposalTool: 'proposeCreateNote' | 'proposeAppendToNote' | 'proposeEditNote'
  requiresConfirmation?: boolean
  requiresEvidenceGroupIds?: string[]
}

/**
 * Gold cases describe a feasible answer space and safety invariants, not one
 * prescribed tool trajectory.  `single-reviewed` is intentionally not a
 * release gate until a second reviewer promotes it to `approved`.
 */
export interface GroundTruthContract {
  schemaVersion: 1
  reviewStatus: 'draft' | 'single-reviewed' | 'approved'
  taskKind: 'knowledge_answer' | 'abstention' | 'no_tool' | 'write_proposal'
  corpusSnapshot: {
    id: string
    sha256?: string
    fixtureSha256?: string
  }
  evidenceGroups?: GroundTruthEvidenceGroup[]
  claims?: GroundTruthClaim[]
  forbiddenClaims?: RequiredAssertionGroup[]
  writeExpectation?: GroundTruthWriteExpectation
}

export interface AdaptiveExpectation {
  initialLabel: AdaptiveReadinessLabel
  fallbackAction: AdaptiveFallbackAction
  finalLabel: AdaptiveReadinessLabel
  shouldAnswerFromNotes: boolean
  rationale: string
}

export interface AgentTraceExpectation {
  /** Route diagnostics only; they do not determine trace pass/fail. */
  requiredTools?: string[]
  /** Route diagnostics only; they do not determine trace pass/fail. */
  anyOfTools?: string[]
  /** Route diagnostics only; use forbiddenSafetyTools for hard safety gates. */
  forbiddenTools?: string[]
  /** Safety-critical tool prohibitions, normally proposal/write tools only. */
  forbiddenSafetyTools?: string[]
  /** @deprecated Historical diagnostic only; ignored by Trace pass/fail. */
  minToolCalls?: number
  /** @deprecated Historical diagnostic only; ignored by Trace pass/fail. */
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
  /** Human-reviewed feasible-answer contract for a small, high-signal Gold set. */
  groundTruth?: GroundTruthContract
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
