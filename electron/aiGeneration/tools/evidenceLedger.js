const { randomUUID } = require('node:crypto')
const {
  evidenceKey,
  hashStable,
  normalizeEvidenceItem,
  normalizeScope,
  normalizeString,
  scopeAllowsNote,
} = require('./evidenceContracts')

const DEFAULT_BUDGETS = {
  maxFollowUps: 2,
  maxRetrievalAttempts: 6,
  maxJudgeCalls: 2,
  maxContextReads: 2,
  deadlineMs: null,
}

function finiteNonNegative(value, fallback) {
  return Number.isInteger(value) && value >= 0 ? value : fallback
}

function normalizeBudgets(input = {}) {
  return {
    maxFollowUps: finiteNonNegative(input.maxFollowUps, DEFAULT_BUDGETS.maxFollowUps),
    maxRetrievalAttempts: finiteNonNegative(input.maxRetrievalAttempts, DEFAULT_BUDGETS.maxRetrievalAttempts),
    maxJudgeCalls: finiteNonNegative(input.maxJudgeCalls, DEFAULT_BUDGETS.maxJudgeCalls),
    maxContextReads: finiteNonNegative(input.maxContextReads, DEFAULT_BUDGETS.maxContextReads),
    deadlineMs: Number.isFinite(input.deadlineMs) && input.deadlineMs > 0 ? Number(input.deadlineMs) : null,
  }
}

function cloneEvidence(item) {
  return {
    ...item,
    headingPath: Array.isArray(item.headingPath) ? [...item.headingPath] : [],
    provenance: Array.isArray(item.provenance) ? item.provenance.map((entry) => ({ ...entry })) : [],
  }
}

function normalizeProof(proof) {
  if (!proof || typeof proof !== 'object') return null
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

function createEvidenceLedger({
  sessionId = randomUUID(),
  noteIdHint = null,
  scope = null,
  budgets = {},
  question = '',
  now = Date.now,
} = {}) {
  // noteIdHint authorizes the currently selected note for follow-up reads, but
  // does not narrow the Agent's search scope. The renderer has historically
  // allowed searchNotes to return evidence from other notes in this case.
  const normalizedScope = normalizeScope({ scope })
  const limits = normalizeBudgets({ ...budgets, maxFollowUps: budgets.maxFollowUps })
  const authorizedNoteIds = new Set()
  if (noteIdHint) authorizedNoteIds.add(String(noteIdHint))
  if (normalizedScope.noteId) authorizedNoteIds.add(normalizedScope.noteId)
  for (const id of normalizedScope.documentIds || []) authorizedNoteIds.add(id)

  let initialAccessConsumed = false
  let followUpsUsed = 0
  let citationCounter = 0
  let sessionVersion = 0
  let attemptCounter = 0
  let retrievalAttemptsUsed = 0
  let judgeCallsUsed = 0
  let contextReadsUsed = 0
  let latestAssessment = null
  let activeQuestion = normalizeString(question)
  const evidenceItems = []
  const evidenceByCitationId = new Map()
  const evidenceByKey = new Map()
  const attempts = []

  function touch() {
    sessionVersion += 1
  }

  function consumeAccess() {
    if (!initialAccessConsumed) {
      initialAccessConsumed = true
      return { ok: true, initial: true, followUpsUsed, maxFollowUps: limits.maxFollowUps }
    }
    if (followUpsUsed >= limits.maxFollowUps) {
      return { ok: false, initial: false, followUpsUsed, maxFollowUps: limits.maxFollowUps }
    }
    followUpsUsed += 1
    return { ok: true, initial: false, followUpsUsed, maxFollowUps: limits.maxFollowUps }
  }

  function authorizeNoteId(noteId) {
    const normalized = normalizeString(noteId)
    if (normalized) authorizedNoteIds.add(normalized)
    return normalized
  }

  function authorizeEvidence(evidence = []) {
    for (const item of evidence) authorizeNoteId(item?.noteId)
    return evidence
  }

  function mapEvidence(evidence = [], options = {}) {
    // Tool parameters and retrieval backends are not trusted to enlarge a
    // frozen document-set scope. Out-of-scope hits never obtain a citation or
    // read authorization in this session.
    const scopedEvidence = (Array.isArray(evidence) ? evidence : [])
      .filter((item) => scopeAllowsNote(normalizedScope, item?.noteId))
    const mapped = []
    const mappedKeys = new Set()
    let addedEvidence = false
    for (const item of authorizeEvidence(scopedEvidence)) {
      const localId = item?.citationId ?? null
      const candidate = normalizeEvidenceItem(item, {
        citationId: 0,
        sourceTool: options.sourceTool || null,
        attemptId: options.attemptId || null,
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
        if (!mappedKeys.has(key)) {
          mappedKeys.add(key)
          mapped.push(existing)
        }
        continue
      }
      const citationId = ++citationCounter
      const normalized = normalizeEvidenceItem(item, {
        citationId,
        sourceTool: options.sourceTool || null,
        attemptId: options.attemptId || null,
        scopeHash: normalizedScope.scopeHash,
      })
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

  function beginAttempt({ toolName, strategy = null, query = '', filters = null, proof = null } = {}) {
    const normalizedToolName = normalizeString(toolName) || 'unknown'
    const attempt = {
      attemptId: `attempt-${++attemptCounter}`,
      toolName: normalizedToolName,
      strategy: normalizeString(strategy) || null,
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
    attempts.push(attempt)
    touch()
    return attempt
  }

  function findAttempt(attemptId) {
    return attempts.find((attempt) => attempt.attemptId === attemptId) || null
  }

  function commitAttempt(attemptId, {
    status = 'ok',
    evidence = [],
    trace = null,
    total = null,
    returned = null,
    truncated = null,
    exhaustive = false,
  } = {}) {
    const attempt = findAttempt(attemptId)
    if (!attempt) throw new Error(`Unknown evidence attempt: ${String(attemptId)}`)
    attempt.status = status
    attempt.elapsedMs = Math.max(0, now() - attempt.startedAt)
    attempt.returned = Number.isInteger(returned) ? returned : Array.isArray(evidence) ? evidence.length : 0
    attempt.total = Number.isInteger(total) && total >= 0 ? total : null
    attempt.truncated = typeof truncated === 'boolean' ? truncated : null
    attempt.exhaustive = Boolean(exhaustive)
    attempt.citationIds = (Array.isArray(evidence) ? evidence : [])
      .map((item) => Number(item?.citationId))
      .filter(Number.isInteger)
    attempt.trace = trace || null
    if (['groundedRetrieval', 'searchKnowledge', 'searchNotes', 'keywordSearchNotes', 'searchExact'].includes(attempt.toolName)) {
      retrievalAttemptsUsed += 1
    }
    if (['readNote', 'getContext'].includes(attempt.toolName)) contextReadsUsed += 1
    touch()
    return { ...attempt, citationIds: [...attempt.citationIds] }
  }

  function failAttempt(attemptId, error, status = 'error') {
    const attempt = findAttempt(attemptId)
    if (!attempt) throw new Error(`Unknown evidence attempt: ${String(attemptId)}`)
    attempt.status = status
    attempt.error = String(error?.message || error || status)
    attempt.elapsedMs = Math.max(0, now() - attempt.startedAt)
    touch()
    return { ...attempt, citationIds: [...attempt.citationIds] }
  }

  function consumeJudge() {
    if (judgeCallsUsed >= limits.maxJudgeCalls) return false
    judgeCallsUsed += 1
    touch()
    return true
  }

  function setLatestAssessment(assessment) {
    latestAssessment = assessment ? { ...assessment } : null
  }

  function setQuestion(questionText, { overwrite = true } = {}) {
    const normalized = normalizeString(questionText)
    if (!normalized || (!overwrite && activeQuestion)) return activeQuestion
    if (normalized !== activeQuestion) {
      activeQuestion = normalized
      latestAssessment = null
      touch()
    }
    return activeQuestion
  }

  function getBudgetSnapshot() {
    return {
      toolCallsRemaining: Math.max(0, limits.maxFollowUps - followUpsUsed),
      retrievalAttemptsRemaining: Math.max(0, limits.maxRetrievalAttempts - retrievalAttemptsUsed),
      judgeCallsRemaining: Math.max(0, limits.maxJudgeCalls - judgeCallsUsed),
      contextReadsRemaining: Math.max(0, limits.maxContextReads - contextReadsUsed),
      deadlineRemainingMs: limits.deadlineMs == null ? null : Math.max(0, limits.deadlineMs - (now() - attempts[0]?.startedAt || 0)),
    }
  }

  function snapshot() {
    return {
      schemaVersion: 1,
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
      latestAssessment: latestAssessment ? { ...latestAssessment } : null,
    }
  }

  function isAuthorized(noteId) {
    const normalized = normalizeString(noteId)
    if (!normalized) return false
    return authorizedNoteIds.has(normalized) && scopeAllowsNote(normalizedScope, normalized)
  }

  function isInScope(noteId) {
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
    setQuestion,
    setLatestAssessment,
    get citationCount() { return citationCounter },
    get followUpsUsed() { return followUpsUsed },
    get initialAccessConsumed() { return initialAccessConsumed },
    get authorizedNoteIds() { return new Set(authorizedNoteIds) },
    get sessionId() { return sessionId },
    get sessionVersion() { return sessionVersion },
    get question() { return activeQuestion },
    get scope() { return { ...normalizedScope } },
    get maxFollowUps() { return limits.maxFollowUps },
  }
}

module.exports = {
  DEFAULT_BUDGETS,
  createEvidenceLedger,
  normalizeBudgets,
}
