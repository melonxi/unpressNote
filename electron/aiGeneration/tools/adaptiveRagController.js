const {
  READINESS_THRESHOLDS,
  buildReadinessConfigFingerprint,
  resolveReadinessThresholds,
  deriveAnswerPolicy,
  evaluateEvidenceReadiness,
} = require('./evidenceReadiness')
const { prepareQueries } = require('./prepareQueries')

const MAX_FALLBACKS_PER_QUESTION = 1
/** Default wall-clock budget for the whole adaptive tool path (ms). */
const DEFAULT_ADAPTIVE_BUDGET_MS = 12_000
/** Skip fallback retrieval/judge when remaining budget is below this. */
const MIN_FALLBACK_BUDGET_MS = 1_500
/** Skip LLM readiness judge when remaining budget is below this. */
const MIN_JUDGE_BUDGET_MS = 1_200

function finalReadinessStrategy(trace) {
  const retriever = String(trace?.retriever || '')
  if (retriever.includes('cross')) return 'cross-encoder'
  return 'heuristic'
}

function makeTimeoutError(budgetMs) {
  const error = new Error(`adaptive RAG deadline exceeded (${budgetMs}ms)`)
  error.name = 'TimeoutError'
  return error
}

function createDeadlineSignal({ budgetMs, parentSignal = null }) {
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

function raceWithSignal(value, signal) {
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

function isAbortLike(error) {
  return error?.name === 'AbortError' || error?.name === 'TimeoutError'
}

function appendUnique(items, additions) {
  const seen = new Set(items.map((item) => String(item).trim()).filter(Boolean))
  const result = [...items]
  for (const addition of additions) {
    const value = String(addition || '').trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    result.push(value)
  }
  return result
}

function resolveBudgetMs(inputBudget, env = process.env) {
  if (Number.isFinite(inputBudget) && inputBudget > 0) return Number(inputBudget)
  const fromEnv = Number(env.AIDOC_RAG_ADAPTIVE_BUDGET_MS)
  if (Number.isFinite(fromEnv) && fromEnv > 0) return fromEnv
  return DEFAULT_ADAPTIVE_BUDGET_MS
}

function createBudgetClock({ budgetMs, now = Date.now, tStart = now() } = {}) {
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

async function safeCall(label, fn, fallback, traceWarnings) {
  try {
    return await fn()
  } catch (error) {
    if (isAbortLike(error)) throw error
    if (Array.isArray(traceWarnings)) {
      traceWarnings.push({ label, error: String(error?.message || error) })
    }
    return fallback
  }
}

function fallbackActionForLabel(label) {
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

async function runRetrievalStage({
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
}) {
  const results = await raceWithSignal(
    ragVector.performRAG(queries, k, targetNoteId, { ...retrievalOptions, signal }),
    signal,
  )
  const evidence = toEvidenceList(results, { getNoteTitle })
  let trace = null
  if (typeof getLastTrace === 'function') {
    try {
      trace = getLastTrace() ?? null
    } catch (_error) {
      trace = null
    }
  }
  const stage = {
    name,
    queries: [...queries],
    retrievalOptions: { ...retrievalOptions },
    evidenceCount: Array.isArray(evidence) ? evidence.length : 0,
  }
  return { stage, evidence, results, trace }
}

async function runEvidenceGatedSearch(input) {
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
    ? (args) => generate({ ...args, signal })
    : null
  const tStart = clock.tStart
  const traceWarnings = []
  const stageTimings = {}

  try {
  const history = typeof getHistory === 'function' ? getHistory() : []
  const prepare = await safeCall(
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

  const stages = [initial.stage]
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
    label: initialReadiness.label,
    confidence: initialReadiness.confidence,
    judgeUsed: initialReadiness.judgeUsed,
    fastPathReason: initialReadiness.fastPathReason ?? null,
  }

  const initialLabel = initialReadiness.label
  const fallbackAction = fallbackActionForLabel(initialLabel)

  let finalEvidence = initial.evidence
  let finalTrace = initial.trace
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
      let fallbackOptions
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

      const fallbackStage = {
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
        finalLabel = fallbackReadiness.label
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
          label: fallbackReadiness.label,
          confidence: fallbackReadiness.confidence,
          judgeUsed: fallbackReadiness.judgeUsed,
        }
      } catch (error) {
        // Conservative: keep initial evidence and the initial (non-final) label.
        fallbackStage.fallbackError = String(error?.message || error)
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

  const readiness = {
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

module.exports = {
  appendUnique,
  fallbackActionForLabel,
  runRetrievalStage,
  runEvidenceGatedSearch,
  resolveBudgetMs,
  DEFAULT_ADAPTIVE_BUDGET_MS,
  MIN_FALLBACK_BUDGET_MS,
  MIN_JUDGE_BUDGET_MS,
  createDeadlineSignal,
  raceWithSignal,
}
