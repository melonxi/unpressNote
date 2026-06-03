const {
  READINESS_THRESHOLDS,
  deriveAnswerPolicy,
  evaluateEvidenceReadiness,
} = require('./evidenceReadiness')

const MAX_FALLBACKS_PER_QUESTION = 1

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

async function safeCall(label, fn, fallback, traceWarnings) {
  try {
    return await fn()
  } catch (error) {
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
}) {
  const results = await ragVector.performRAG(queries, k, targetNoteId, retrievalOptions)
  const evidence = toEvidenceList(results, { getNoteTitle })
  let trace = null
  if (typeof getLastTrace === 'function') {
    try {
      trace = getLastTrace() ?? null
    } catch (error) {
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
  } = input

  if (!ragVector || typeof ragVector.performRAG !== 'function') {
    throw new Error('runEvidenceGatedSearch requires a ragVector with performRAG()')
  }
  if (typeof toEvidenceList !== 'function') {
    throw new Error('runEvidenceGatedSearch requires toEvidenceList()')
  }

  const tStart = Date.now()
  const traceWarnings = []

  let rewrittenQuery = question
  const standalone = await safeCall(
    'standaloneQuery',
    () => standaloneQuery({ question, history: getHistory(), generate }),
    null,
    traceWarnings,
  )
  if (standalone && typeof standalone.rewritten === 'string' && standalone.rewritten.trim()) {
    rewrittenQuery = standalone.rewritten.trim()
  }

  let expandedQueries = [rewrittenQuery]
  const expansion = await safeCall(
    'expandQuery',
    () => expandQuery({ question: rewrittenQuery, generate }),
    null,
    traceWarnings,
  )
  if (expansion && Array.isArray(expansion.queries) && expansion.queries.length > 0) {
    expandedQueries = expansion.queries
  }
  expandedQueries = appendUnique(expandedQueries, deterministicQueryHints)

  const targetNoteId = explicitNoteId ?? noteIdHint ?? null

  // Initial retrieval stage. Never pass expandContext: false (preserve baseline default).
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
  })

  const stages = [initial.stage]
  let judgeCalls = 0

  const initialReadiness = await evaluateEvidenceReadiness({
    question,
    rewrittenQuery,
    expandedQueries,
    evidence: initial.evidence,
    trace: initial.trace,
    generate,
  })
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

  if (!isFinalLabel && fallbackAction !== 'none' && fallbackAction !== 'abstain') {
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
      })
      fallbackStage.evidenceCount = fallback.stage.evidenceCount

      if (Array.isArray(fallback.evidence) && fallback.evidence.length > 0) {
        finalEvidence = fallback.evidence
        finalTrace = fallback.trace
      }

      const fallbackReadiness = await evaluateEvidenceReadiness({
        question,
        rewrittenQuery,
        expandedQueries: fallbackQueries,
        evidence: finalEvidence,
        trace: finalTrace,
        generate,
      })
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

  const evidenceCount = Array.isArray(finalEvidence) ? finalEvidence.length : 0
  const answerPolicy = deriveAnswerPolicy({ finalLabel, evidenceCount })

  const readiness = {
    initialLabel,
    finalLabel,
    finalConfidence,
    answerPolicy,
    fallbackAction,
    missingAspects,
    judgeCalls,
    fastPathReason,
  }

  const adaptiveTrace = {
    policy: 'evidence-gated-v1',
    thresholds: READINESS_THRESHOLDS,
    maxFallbacksPerQuestion: MAX_FALLBACKS_PER_QUESTION,
    stages,
    finalLabel,
    fallbackAction,
    warnings: traceWarnings,
    totalMs: Date.now() - tStart,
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
}

module.exports = {
  appendUnique,
  fallbackActionForLabel,
  runRetrievalStage,
  runEvidenceGatedSearch,
}
