const { runEvidenceGatedSearch } = require('./tools/adaptiveRagController')
const { assessEvidenceState } = require('./tools/assessmentEngine')
const { createEvidenceLedger } = require('./tools/evidenceLedger')
const { normalizeString } = require('./tools/evidenceContracts')

const GROUNDED_RETRIEVAL_SCHEMA_VERSION = 1
const GROUNDED_POLICIES = new Set(['adaptive-grounded', 'single-pass'])

function normalizePolicy(policy) {
  return GROUNDED_POLICIES.has(policy) ? policy : 'adaptive-grounded'
}

function normalizeLimits(limits = {}) {
  return {
    k: Number.isInteger(limits?.k) ? Math.min(12, Math.max(1, limits.k)) : 5,
    deadlineMs: Number.isFinite(limits?.deadlineMs)
      ? Math.min(30_000, Math.max(1_000, Number(limits.deadlineMs)))
      : null,
  }
}

/**
 * The deterministic, no-tool-loop retrieval path used by Grounded RAG.
 * It owns query preparation, retrieval, adaptive repair and assessment, but
 * deliberately does not register an AI SDK tool or emit agent tool events.
 */
async function runGroundedRetrieval({
  question,
  history = [],
  scope = null,
  policy = 'adaptive-grounded',
  limits = {},
  ragVector,
  generate,
  standaloneQuery,
  expandQuery,
  toEvidenceList,
  getNoteTitle = () => 'Unknown Note',
  getLastTrace = null,
  signal = null,
  onProgress = null,
} = {}) {
  const normalizedQuestion = normalizeString(question)
  if (!normalizedQuestion) throw new Error('grounded retrieval requires a question')
  if (!ragVector || typeof ragVector.performRAG !== 'function') {
    throw new Error('grounded retrieval requires an initialized RAG vector store')
  }
  if (typeof toEvidenceList !== 'function') {
    throw new Error('grounded retrieval requires toEvidenceList()')
  }

  const normalizedPolicy = normalizePolicy(policy)
  const normalizedLimits = normalizeLimits(limits)
  const noteId = typeof scope?.noteId === 'string' && scope.noteId.trim() ? scope.noteId.trim() : null
  const ledger = createEvidenceLedger({
    question: normalizedQuestion,
    scope,
    budgets: {
      maxFollowUps: 0,
      maxRetrievalAttempts: normalizedPolicy === 'adaptive-grounded' ? 2 : 1,
      maxJudgeCalls: normalizedPolicy === 'adaptive-grounded' ? 2 : 1,
      deadlineMs: normalizedLimits.deadlineMs,
    },
  })

  onProgress?.({ phase: 'prepare' })
  const retrieval = await runEvidenceGatedSearch({
    question: normalizedQuestion,
    k: normalizedLimits.k,
    explicitNoteId: noteId,
    ragVector,
    getHistory: () => history,
    generate,
    standaloneQuery,
    expandQuery,
    toEvidenceList,
    getNoteTitle,
    getLastTrace,
    budgetMs: normalizedLimits.deadlineMs,
    signal,
    allowFallback: normalizedPolicy === 'adaptive-grounded',
  })

  onProgress?.({ phase: 'assess' })
  const attempt = ledger.beginAttempt({
    toolName: 'groundedRetrieval',
    strategy: normalizedPolicy,
    query: normalizedQuestion,
    filters: { noteId, k: normalizedLimits.k },
  })
  const evidence = ledger.mapEvidence(retrieval.evidence, {
    sourceTool: 'groundedRetrieval',
    attemptId: attempt.attemptId,
  })
  const committed = ledger.commitAttempt(attempt.attemptId, {
    status: evidence.length ? 'ok' : 'no_evidence',
    evidence,
    trace: retrieval.adaptiveTrace,
  })
  const evidenceState = await assessEvidenceState({
    question: normalizedQuestion,
    session: ledger,
    trace: retrieval.trace,
    knownReadiness: retrieval.readiness,
    strategy: normalizedPolicy,
    signal,
  })
  onProgress?.({ phase: 'done' })

  return {
    schemaVersion: GROUNDED_RETRIEVAL_SCHEMA_VERSION,
    policy: normalizedPolicy,
    evidence,
    evidenceState,
    rewrittenQuery: retrieval.rewrittenQuery,
    expandedQueries: retrieval.expandedQueries,
    attempts: ledger.getSnapshot().attempts,
    attempt: committed,
    trace: retrieval.trace,
    retrievalTrace: retrieval.adaptiveTrace,
  }
}

module.exports = {
  GROUNDED_RETRIEVAL_SCHEMA_VERSION,
  GROUNDED_POLICIES,
  normalizeLimits,
  normalizePolicy,
  runGroundedRetrieval,
}
