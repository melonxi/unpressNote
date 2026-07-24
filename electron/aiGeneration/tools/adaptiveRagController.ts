import {
  READINESS_THRESHOLDS,
  buildReadinessConfigFingerprint,
  resolveReadinessThresholds,
  deriveAnswerPolicy,
  evaluateEvidenceReadiness,
  type ReadinessLabel,
  type RetrievalTrace,
} from './evidenceReadiness'
import {
  prepareQueries,
  type ExpandQuery,
  type Generate,
  type PreparedQueries,
  type StandaloneQuery,
} from './prepareQueries'
import type { AnswerPolicy } from '../../../src/types/evidence'

const MAX_FALLBACKS_PER_QUESTION = 1
/** Default wall-clock budget for the whole adaptive tool path (ms). */
export const DEFAULT_ADAPTIVE_BUDGET_MS = 12_000
/** Skip fallback retrieval/judge when remaining budget is below this. */
export const MIN_FALLBACK_BUDGET_MS = 1_500
/** Skip LLM readiness judge when remaining budget is below this. */
export const MIN_JUDGE_BUDGET_MS = 1_200

type Environment = Record<string, string | undefined>
type FallbackAction = 'none' | 'second-search' | 'cross-rerank' | 'abstain'
type AdaptiveWarning = { label: string; error: string }
type StageTiming = Record<string, number | string>

export interface RetrievalOptions extends Record<string, unknown> {
  rerankStrategyName?: 'heuristic' | 'cross-encoder'
  signal?: AbortSignal
}

export interface AdaptiveRagVector {
  performRAG(
    queries: string[],
    k: number,
    targetNoteId: string | null,
    options?: RetrievalOptions,
  ): Promise<unknown>
}

export interface AdaptiveStage extends Record<string, unknown> {
  name: string
  action?: FallbackAction
  queries: string[]
  retrievalOptions: RetrievalOptions
  evidenceCount?: number
  readiness?: { label: ReadinessLabel; confidence: number; judgeUsed: boolean; fastPathReason?: string | null }
  fallbackError?: string
}

export interface AdaptiveSearchInput {
  question: string
  k?: number
  explicitNoteId?: string | null
  noteIdHint?: string | null
  ragVector: AdaptiveRagVector
  getHistory?: () => unknown
  generate?: Generate | null
  standaloneQuery?: StandaloneQuery | null
  expandQuery?: ExpandQuery | null
  toEvidenceList: (results: unknown, options: { getNoteTitle: (noteId: unknown) => string }) => unknown[]
  getNoteTitle?: (noteId: unknown) => string
  getLastTrace?: (() => RetrievalTrace | null) | null
  deterministicQueryHints?: unknown
  budgetMs?: unknown
  env?: Environment
  now?: () => number
  signal?: AbortSignal | null
  allowFallback?: boolean
}

interface RetrievalStageResult {
  stage: AdaptiveStage
  evidence: unknown[]
  results: unknown
  trace: RetrievalTrace | null
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function finalReadinessStrategy(trace: RetrievalTrace | null | undefined): 'heuristic' | 'cross-encoder' {
  const retriever = String(trace?.retriever || '')
  if (retriever.includes('cross')) return 'cross-encoder'
  return 'heuristic'
}

function makeTimeoutError(budgetMs: number): Error {
  const error = new Error(`adaptive RAG deadline exceeded (${budgetMs}ms)`)
  error.name = 'TimeoutError'
  return error
}

export function createDeadlineSignal({ budgetMs, parentSignal = null }: { budgetMs: number; parentSignal?: AbortSignal | null }) {
  const controller = new AbortController()
  const abortFromParent = () => controller.abort(parentSignal?.reason || new Error('request aborted'))
  if (parentSignal?.aborted) abortFromParent()
  else parentSignal?.addEventListener('abort', abortFromParent, { once: true })
  const timer = setTimeout(() => controller.abort(makeTimeoutError(budgetMs)), budgetMs)
  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timer)
      parentSignal?.removeEventListener('abort', abortFromParent)
    },
  }
}

export function raceWithSignal<T>(value: T | Promise<T>, signal?: AbortSignal | null): Promise<T> {
  if (!signal) return Promise.resolve(value)
  if (signal.aborted) return Promise.reject(signal.reason || new Error('operation aborted'))
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason || new Error('operation aborted'))
    signal.addEventListener('abort', onAbort, { once: true })
    Promise.resolve(value).then(
      (result) => {
        signal.removeEventListener('abort', onAbort)
        resolve(result)
      },
      (error) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

function isAbortLike(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')
}

export function appendUnique(items: string[], additions: unknown): string[] {
  const seen = new Set(items.map((item) => String(item).trim()).filter(Boolean))
  const result = [...items]
  for (const addition of (Array.isArray(additions) ? additions : [])) {
    const value = String(addition || '').trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    result.push(value)
  }
  return result
}

export function resolveBudgetMs(inputBudget: unknown, env: Environment = process.env): number {
  const normalizedInputBudget = Number(inputBudget)
  if (Number.isFinite(normalizedInputBudget) && normalizedInputBudget > 0) return normalizedInputBudget
  const fromEnv = Number(env.AIDOC_RAG_ADAPTIVE_BUDGET_MS)
  if (Number.isFinite(fromEnv) && fromEnv > 0) return fromEnv
  return DEFAULT_ADAPTIVE_BUDGET_MS
}

function createBudgetClock({ budgetMs, now = Date.now, tStart = now() }: { budgetMs: number; now?: () => number; tStart?: number }) {
  return {
    tStart,
    budgetMs,
    now,
    elapsed() {
      return this.now() - this.tStart
    },
    remaining() {
      return this.budgetMs - this.elapsed()
    },
    exhausted() {
      return this.remaining() <= 0
    },
  }
}

async function safeCall<T>(label: string, fn: () => Promise<T>, fallback: T, traceWarnings: AdaptiveWarning[]): Promise<T> {
  try {
    return await fn()
  } catch (error) {
    if (isAbortLike(error)) throw error
    if (Array.isArray(traceWarnings)) {
      traceWarnings.push({ label, error: errorMessage(error) })
    }
    return fallback
  }
}

export function fallbackActionForLabel(label: ReadinessLabel): FallbackAction {
  switch (label) {
    case 'query_mismatch':
      return 'second-search'
    case 'ranking_uncertain':
      return 'cross-rerank'
    case 'no_evidence':
      return 'abstain'
    case 'enough':
    default:
      return 'none'
  }
}

export async function runRetrievalStage({
  name,
  ragVector,
  queries,
  k,
  targetNoteId,
  retrievalOptions,
  toEvidenceList,
  getNoteTitle,
  getLastTrace,
  signal = null,
}: {
  name: string
  ragVector: AdaptiveRagVector
  queries: string[]
  k: number
  targetNoteId: string | null
  retrievalOptions: RetrievalOptions
  toEvidenceList: AdaptiveSearchInput['toEvidenceList']
  getNoteTitle: (noteId: unknown) => string
  getLastTrace?: (() => RetrievalTrace | null) | null
  signal?: AbortSignal | null
}): Promise<RetrievalStageResult> {
  const results = await raceWithSignal(
    ragVector.performRAG(queries, k, targetNoteId, { ...retrievalOptions, signal: signal ?? undefined }),
    signal,
  )
  const evidence = toEvidenceList(results, { getNoteTitle })
  let trace: RetrievalTrace | null = null
  if (typeof getLastTrace === 'function') {
    try {
      trace = getLastTrace() ?? null
    } catch (_error) {
      trace = null
    }
  }
  const stage: AdaptiveStage = {
    name,
    queries: [...queries],
    retrievalOptions: { ...retrievalOptions },
    evidenceCount: Array.isArray(evidence) ? evidence.length : 0,
  }
  return { stage, evidence, results, trace }
}

export async function runEvidenceGatedSearch(input: AdaptiveSearchInput) {
  const {
    question,
    k = 5,
    explicitNoteId = null,
    noteIdHint = null,
    ragVector,
    getHistory = () => [],
    generate,
    standaloneQuery,
    expandQuery,
    toEvidenceList,
    getNoteTitle = () => 'Unknown Note',
    getLastTrace = null,
    deterministicQueryHints = [],
    budgetMs: inputBudgetMs = null,
    env = process.env,
    now = Date.now,
    signal: parentSignal = null,
    // Grounded RAG may perform one bounded repair; Agent adapters use the
    // same primitives but must leave cross-tool decisions to the ReAct loop.
    allowFallback = true,
  } = input

  if (!ragVector || typeof ragVector.performRAG !== 'function') {
    throw new Error('runEvidenceGatedSearch requires a ragVector with performRAG()')
  }
  if (typeof toEvidenceList !== 'function') {
    throw new Error('runEvidenceGatedSearch requires toEvidenceList()')
  }

  const budgetMs = resolveBudgetMs(inputBudgetMs, env)
  const clock = createBudgetClock({ budgetMs, now })
  const deadline = createDeadlineSignal({ budgetMs, parentSignal })
  const signal = deadline.signal
  const scopedGenerate = typeof generate === 'function'
    ? (args: Parameters<Generate>[0]) => generate({ ...args, signal })
    : null
  const tStart = clock.tStart
  const traceWarnings: AdaptiveWarning[] = []
  const stageTimings: StageTiming = {}

  try {
  const history = typeof getHistory === 'function' ? getHistory() : []
  const prepare = await safeCall<PreparedQueries>(
    'prepareQueries',
    () => prepareQueries({
      question,
      history,
      generate: scopedGenerate,
      standaloneQuery,
      expandQuery,
      now,
      remainingMs: clock.remaining(),
      signal,
    }),
    {
      rewrittenQuery: question,
      expandedQueries: [question],
      mode: 'fallback-original',
      generateCalls: 0,
      timings: {},
      skipped: { rewrite: true, expand: true },
    },
    traceWarnings,
  )

  let rewrittenQuery = prepare.rewrittenQuery || question
  let expandedQueries = Array.isArray(prepare.expandedQueries) && prepare.expandedQueries.length
    ? prepare.expandedQueries
    : [rewrittenQuery]
  expandedQueries = appendUnique(expandedQueries, deterministicQueryHints)
  stageTimings.prepareMs = prepare.timings?.prepareMs ?? (now() - tStart)
  stageTimings.prepareMode = prepare.mode
  stageTimings.prepareGenerateCalls = prepare.generateCalls ?? 0
  if (prepare.timings?.combinedMs != null) stageTimings.combinedMs = prepare.timings.combinedMs
  if (prepare.timings?.standaloneMs != null) stageTimings.standaloneMs = prepare.timings.standaloneMs
  if (prepare.timings?.expandMs != null) stageTimings.expandMs = prepare.timings.expandMs

  const targetNoteId = explicitNoteId ?? noteIdHint ?? null

  // Initial retrieval stage. Never pass expandContext: false (preserve baseline default).
  const tRetrieval0 = now()
  const initial = await runRetrievalStage({
    name: 'initial',
    ragVector,
    queries: expandedQueries,
    k,
    targetNoteId,
    retrievalOptions: { rerankStrategyName: 'heuristic' },
    toEvidenceList,
    getNoteTitle,
    getLastTrace,
    signal,
  })
  stageTimings.initialRetrievalMs = now() - tRetrieval0

  const stages: AdaptiveStage[] = [initial.stage]
  let judgeCalls = 0
  let budgetAbortedFallback = false

  const generateForJudge = clock.remaining() >= MIN_JUDGE_BUDGET_MS ? scopedGenerate : null
  if (!generateForJudge && typeof scopedGenerate === 'function') {
    traceWarnings.push({
      label: 'readiness-judge-budget',
      error: `skipped LLM judge; remainingMs=${Math.round(clock.remaining())}`,
    })
  }

  const tJudge0 = now()
  const initialReadiness = await evaluateEvidenceReadiness({
    question,
    rewrittenQuery,
    expandedQueries,
    evidence: initial.evidence,
    trace: initial.trace,
    generate: generateForJudge,
    signal,
  })
  stageTimings.initialReadinessMs = now() - tJudge0
  if (initialReadiness.judgeUsed) judgeCalls += 1
  initial.stage.readiness = {
    label: initialReadiness.label ?? 'ranking_uncertain',
    confidence: initialReadiness.confidence,
    judgeUsed: initialReadiness.judgeUsed,
    fastPathReason: initialReadiness.fastPathReason ?? null,
  }

  const initialLabel: ReadinessLabel = initialReadiness.label ?? 'ranking_uncertain'
  const fallbackAction = fallbackActionForLabel(initialLabel)

  let finalEvidence = initial.evidence
  let finalTrace: RetrievalTrace | null = initial.trace
  let finalLabel = initialLabel
  let finalConfidence = initialReadiness.confidence
  let missingAspects = Array.isArray(initialReadiness.missingAspects)
    ? initialReadiness.missingAspects
    : []
  const fastPathReason = initialReadiness.fastPathReason ?? null

  const isFinalLabel = initialLabel === 'enough' || initialLabel === 'no_evidence'
  const canAffordFallback = clock.remaining() >= MIN_FALLBACK_BUDGET_MS

  if (allowFallback && !isFinalLabel && fallbackAction !== 'none' && fallbackAction !== 'abstain') {
    if (!canAffordFallback) {
      budgetAbortedFallback = true
      traceWarnings.push({
        label: 'fallback-budget',
        error: `skipped fallback action=${fallbackAction}; remainingMs=${Math.round(clock.remaining())}`,
      })
    } else {
      let fallbackQueries
      let fallbackOptions: RetrievalOptions
      if (fallbackAction === 'second-search') {
        const followUps = Array.isArray(initialReadiness.followUpQueries)
          ? initialReadiness.followUpQueries.filter((q) => String(q || '').trim()).slice(0, 3)
          : []
        fallbackQueries = followUps.length > 0
          ? followUps
          : appendUnique([rewrittenQuery], deterministicQueryHints)
        fallbackOptions = { rerankStrategyName: 'heuristic' }
      } else {
        // ranking_uncertain -> cross-rerank with the same expanded queries.
        fallbackQueries = expandedQueries
        fallbackOptions = { rerankStrategyName: 'cross-encoder' }
      }

      const fallbackStage: AdaptiveStage = {
        name: 'fallback',
        action: fallbackAction,
        queries: [...fallbackQueries],
        retrievalOptions: { ...fallbackOptions },
      }
      stages.push(fallbackStage)

      try {
        const tFb0 = now()
        const fallback = await runRetrievalStage({
          name: 'fallback-retrieval',
          ragVector,
          queries: fallbackQueries,
          k,
          targetNoteId,
          retrievalOptions: fallbackOptions,
          toEvidenceList,
          getNoteTitle,
          getLastTrace,
          signal,
        })
        stageTimings.fallbackRetrievalMs = now() - tFb0
        fallbackStage.evidenceCount = fallback.stage.evidenceCount

        if (Array.isArray(fallback.evidence) && fallback.evidence.length > 0) {
          finalEvidence = fallback.evidence
          finalTrace = fallback.trace
        }

        const generateForFallbackJudge = clock.remaining() >= MIN_JUDGE_BUDGET_MS ? scopedGenerate : null
        const tFbJudge0 = now()
        const fallbackReadiness = await evaluateEvidenceReadiness({
          question,
          rewrittenQuery,
          expandedQueries: fallbackQueries,
          evidence: finalEvidence,
          trace: finalTrace,
          generate: generateForFallbackJudge,
          signal,
        })
        stageTimings.fallbackReadinessMs = now() - tFbJudge0
        if (fallbackReadiness.judgeUsed) judgeCalls += 1
        finalLabel = fallbackReadiness.label ?? 'ranking_uncertain'
        finalConfidence = fallbackReadiness.confidence
        // A second search that still reads as query_mismatch means the subject is
        // absent from the notes, not a fixable phrasing gap. Demote to no_evidence
        // so deriveAnswerPolicy abstains instead of answering supported-parts-only
        // on off-topic evidence (closes the no_evidence -> query_mismatch leak).
        if (fallbackAction === 'second-search' && finalLabel === 'query_mismatch') {
          finalLabel = 'no_evidence'
        }
        if (Array.isArray(fallbackReadiness.missingAspects) && fallbackReadiness.missingAspects.length) {
          missingAspects = fallbackReadiness.missingAspects
        }
        fallbackStage.readiness = {
          label: fallbackReadiness.label ?? 'ranking_uncertain',
          confidence: fallbackReadiness.confidence,
          judgeUsed: fallbackReadiness.judgeUsed,
        }
      } catch (error) {
        // Conservative: keep initial evidence and the initial (non-final) label.
        fallbackStage.fallbackError = errorMessage(error)
        finalEvidence = initial.evidence
        finalTrace = initial.trace
        finalLabel = initialLabel
        finalConfidence = initialReadiness.confidence
      }
    }
  }

  const evidenceCount = Array.isArray(finalEvidence) ? finalEvidence.length : 0
  const answerPolicy = deriveAnswerPolicy({ finalLabel, evidenceCount })

  const finalStrategy = finalTrace
    ? finalReadinessStrategy(finalTrace)
    : 'heuristic'
  const finalThresholds = resolveReadinessThresholds({
    strategy: finalStrategy,
    trace: finalTrace,
  })
  const configFingerprint = buildReadinessConfigFingerprint({
    strategy: finalThresholds.strategy,
    thresholds: finalThresholds,
  })

  const totalMs = now() - tStart
  stageTimings.totalMs = totalMs
  stageTimings.budgetMs = budgetMs
  stageTimings.remainingMsAtEnd = budgetMs - totalMs

  const readiness: {
    initialLabel: ReadinessLabel
    finalLabel: ReadinessLabel
    finalConfidence: number
    answerPolicy: AnswerPolicy
    fallbackAction: FallbackAction
    budgetAbortedFallback: boolean
    missingAspects: string[]
    judgeCalls: number
    fastPathReason: string | null
    strategy: 'heuristic' | 'cross-encoder'
  } = {
    initialLabel,
    finalLabel,
    finalConfidence,
    answerPolicy,
    // Planned action from the initial label (not rewritten when budget skips it).
    fallbackAction,
    budgetAbortedFallback,
    missingAspects,
    judgeCalls,
    fastPathReason,
    strategy: finalThresholds.strategy,
  }

  const adaptiveTrace = {
    policy: allowFallback ? 'evidence-gated-v1' : 'single-pass-v1',
    thresholds: finalThresholds,
    // Flat heuristic defaults kept for older consumers / dashboards.
    thresholdsHeuristicDefault: READINESS_THRESHOLDS,
    configFingerprint,
    maxFallbacksPerQuestion: MAX_FALLBACKS_PER_QUESTION,
    stages,
    finalLabel,
    fallbackAction,
    budgetAbortedFallback,
    prepare: {
      mode: prepare.mode,
      generateCalls: prepare.generateCalls ?? 0,
      skipped: prepare.skipped || null,
    },
    stageTimings,
    warnings: traceWarnings,
    totalMs,
  }

  return {
    evidence: finalEvidence,
    rewrittenQuery,
    expandedQueries,
    noteIdHint: targetNoteId,
    trace: finalTrace,
    readiness,
    adaptiveTrace,
  }
  } finally {
    deadline.cleanup()
  }
}
