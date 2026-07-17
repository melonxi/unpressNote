const DEFAULT_MAX_FOLLOW_UPS = 2

function mapEvidenceItem(item, localId, citationId) {
  const mapped = { ...item, citationId }
  // localId is useful to the host/evaluator, but exposing it to the model
  // creates a second citation namespace that can be mistaken for citationId.
  Object.defineProperty(mapped, 'localId', {
    value: localId ?? null,
    enumerable: false,
    configurable: true,
  })
  return mapped
}

function createCorpusAccessSession({
  maxFollowUps = DEFAULT_MAX_FOLLOW_UPS,
  noteIdHint = null,
} = {}) {
  const max = Number.isInteger(maxFollowUps) && maxFollowUps >= 0
    ? maxFollowUps
    : DEFAULT_MAX_FOLLOW_UPS
  const authorizedNoteIds = new Set()
  if (noteIdHint) authorizedNoteIds.add(String(noteIdHint))

  let initialAccessConsumed = false
  let followUpsUsed = 0
  let citationCounter = 0

  function consumeAccess() {
    if (!initialAccessConsumed) {
      initialAccessConsumed = true
      return { ok: true, initial: true, followUpsUsed, maxFollowUps: max }
    }
    if (followUpsUsed >= max) {
      return { ok: false, initial: false, followUpsUsed, maxFollowUps: max }
    }
    followUpsUsed += 1
    return { ok: true, initial: false, followUpsUsed, maxFollowUps: max }
  }

  function authorizeNoteId(noteId) {
    const normalized = String(noteId || '').trim()
    if (normalized) authorizedNoteIds.add(normalized)
    return normalized
  }

  function authorizeEvidence(evidence = []) {
    for (const item of evidence) authorizeNoteId(item?.noteId)
    return evidence
  }

  function mapEvidence(evidence = []) {
    return authorizeEvidence(evidence).map((item) => (
      mapEvidenceItem(item, item?.citationId, ++citationCounter)
    ))
  }

  function isAuthorized(noteId) {
    return authorizedNoteIds.has(String(noteId || ''))
  }

  return {
    maxFollowUps: max,
    consumeAccess,
    authorizeEvidence,
    authorizeNoteId,
    isAuthorized,
    mapEvidence,
    get citationCount() { return citationCounter },
    get followUpsUsed() { return followUpsUsed },
    get initialAccessConsumed() { return initialAccessConsumed },
    get authorizedNoteIds() { return new Set(authorizedNoteIds) },
  }
}

function budgetExceededResult(session) {
  return {
    status: 'budget_exceeded',
    count: 0,
    evidence: [],
    instruction: `本次问题的语料工具跟进预算已用完（最多 ${session.maxFollowUps} 次）。只能基于已有证据回答，不能继续读取。`,
    followUpsUsed: session.followUpsUsed,
    maxFollowUps: session.maxFollowUps,
  }
}

module.exports = {
  DEFAULT_MAX_FOLLOW_UPS,
  budgetExceededResult,
  createCorpusAccessSession,
}
