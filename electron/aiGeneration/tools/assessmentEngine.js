const {
  deriveAnswerPolicy,
  evaluateEvidenceReadiness,
} = require('./evidenceReadiness')
const {
  EVIDENCE_STATE_SCHEMA_VERSION,
  hashStable,
  normalizeAnswerPolicy,
  normalizeString,
} = require('./evidenceContracts')

const COMPLETENESS_INTENT = /所有|全部|一共|总共|多少[篇个条项种]|几个|哪些(?:笔记|文档|文章|任务|待办|表格|代码块|标题)|没有任何|没有一[个条篇项种]|\b(?:all|every|total|none|no\s+(?:notes?|documents?|tasks?|matches?))\b/i

function exactAnchorFromQuestion(question) {
  const text = String(question || '')
  if (!/(?:包含|含有|出现|匹配|containing|contains?|matching)/i.test(text)) return ''
  const quoted = text.match(/[`"'“”]([^`"'“”]{1,200})[`"'“”]/)
  if (quoted?.[1]) return normalizeString(quoted[1])
  const explicit = text.match(/(?:包含|含有|出现|匹配|containing|contains?|matching)\s*[:：]?\s*([A-Za-z_][A-Za-z0-9_.:/-]{1,199})/i)
  return normalizeString(explicit?.[1])
}

function inferCompletenessIntent(question) {
  const text = normalizeString(question)
  if (!COMPLETENESS_INTENT.test(text)) return { required: false, kind: null }
  const intentHash = hashStable(text)
  const exactAnchor = exactAnchorFromQuestion(text)
  if (exactAnchor) {
    return {
      required: true,
      kind: 'exact-literal',
      intentHash,
      subjectHash: hashStable(exactAnchor.toLowerCase()),
    }
  }

  const typePatterns = [
    ['taskItem', /任务|待办|tasks?|todos?/i],
    ['table', /表格|tables?/i],
    ['codeBlock', /代码块|code\s*blocks?/i],
    ['heading', /标题|headings?/i],
    ['blockquote', /引用块|blockquotes?/i],
    ['image', /图片|images?/i],
  ]
  const matchedTypes = typePatterns.filter(([, pattern]) => pattern.test(text)).map(([type]) => type)
  if (matchedTypes.length) {
    const checked = /未完成|未勾选|unchecked|incomplete/i.test(text)
      ? false
      : /已完成|已勾选|checked|completed/i.test(text)
        ? true
        : undefined
    const filters = {
      types: [...new Set(matchedTypes)].sort(),
      checked,
      noteId: null,
      textContains: null,
    }
    return {
      required: true,
      kind: 'node-enumeration',
      intentHash,
      subjectHash: hashStable(filters),
    }
  }
  if (/笔记|文档|文章|notes?|documents?|articles?/i.test(text)) {
    return {
      required: true,
      kind: 'document-enumeration',
      intentHash,
      subjectHash: hashStable({ titleContains: '', parentId: '' }),
    }
  }
  return { required: true, kind: null, intentHash, subjectHash: null }
}

function normalizeSubgoals(question, subgoals = []) {
  const normalized = Array.isArray(subgoals)
    ? subgoals
      .map((goal, index) => ({
        id: String(goal?.id || `goal-${index + 1}`),
        question: String(goal?.question || goal?.text || '').trim(),
      }))
      .filter((goal) => goal.question)
    : []
  return normalized.length ? normalized : [{ id: 'main', question: String(question || '').trim() }]
}

function deriveCompleteness({ question, attempts, scope }) {
  const intent = inferCompletenessIntent(question)
  if (!intent.required) {
    return {
      required: false,
      proven: false,
      proofAttemptIds: [],
      scopeHash: scope?.scopeHash || null,
      truncated: false,
      reason: 'not_required',
    }
  }
  const matching = (attempts || []).filter((attempt) => {
    const proof = attempt?.proof
    return proof
      && intent.kind
      && proof.kind === intent.kind
      && proof.intentHash === intent.intentHash
      && (!intent.subjectHash || proof.subjectHash === intent.subjectHash)
      && proof.scopeHash === (scope?.scopeHash || null)
      && attempt.exhaustive === true
      && ['ok', 'no_evidence'].includes(attempt.status)
      && Number.isInteger(attempt.total)
      && attempt.total >= 0
      && Number.isInteger(attempt.returned)
      && attempt.returned >= 0
  })
  const groups = new Map()
  for (const attempt of matching) {
    const proof = attempt.proof
    const key = hashStable({
      kind: proof.kind,
      intentHash: proof.intentHash,
      subjectHash: proof.subjectHash,
      filtersHash: proof.filtersHash,
      scopeHash: proof.scopeHash,
      corpusRevision: proof.corpusRevision,
    })
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(attempt)
  }
  let completed = null
  let partial = null
  for (const group of groups.values()) {
    const ordered = [...group].sort((a, b) => a.proof.offset - b.proof.offset)
    const total = ordered[0]?.total
    let covered = 0
    let valid = ordered.length > 0
    for (const attempt of ordered) {
      if (attempt.total !== total || attempt.proof.offset !== covered || covered + attempt.returned > total) {
        valid = false
        break
      }
      covered += attempt.returned
    }
    const last = ordered.at(-1)
    if (valid && covered === total && last?.truncated === false) {
      completed = ordered
      break
    }
    if (!partial || covered > partial.covered) partial = { attempts: ordered, covered }
  }
  const proofAttemptIds = completed ? completed.map((attempt) => attempt.attemptId) : []
  return {
    required: true,
    proven: Boolean(completed),
    proofAttemptIds,
    scopeHash: scope?.scopeHash || null,
    proofKind: intent.kind,
    truncated: !completed && matching.some((attempt) => attempt.truncated === true),
    suggestedTool: !completed && partial?.attempts?.length
      ? partial.attempts.at(-1).toolName
      : null,
    reason: completed
      ? 'bound_paginated_exhaustive_proof'
      : intent.kind
        ? 'missing_bound_exhaustive_proof'
        : 'unsupported_completeness_intent',
  }
}

function statusFromReadiness(readiness, evidenceCount) {
  const label = readiness?.finalLabel || readiness?.label || null
  if (!evidenceCount || label === 'no_evidence') return 'no_evidence'
  if (label === 'enough') return 'sufficient'
  return 'partial'
}

function makeSuggestedActions({ status, readiness, evidence, completeness }) {
  if (status === 'sufficient' && !completeness.required) return []
  if (completeness.required && !completeness.proven) {
    return completeness.suggestedTool
      ? [{ toolName: completeness.suggestedTool, reason: '当前穷举仍有分页未完成，请沿用相同条件继续查询' }]
      : []
  }
  if (status === 'no_evidence') {
    const exactAnchor = /[`"'“”][^`"'“”]{2,80}[`"'“”]|\b[A-Za-z_][A-Za-z0-9_.-]{2,}\b/.test(String(readiness?.query || ''))
    return [{
      toolName: exactAnchor ? 'searchExact' : 'searchKnowledge',
      reason: exactAnchor ? '未命中明确字面锚点，可尝试精确检索' : '当前语义检索未找到证据',
    }]
  }
  if (evidence.some((item) => item?.noteId)) {
    return [{ toolName: 'getContext', reason: '已有片段证据，但可能需要章节或全文上下文' }]
  }
  return [{ toolName: 'searchKnowledge', reason: '当前证据不足，可换一种表达重新检索' }]
}

function buildAspectCoverage(subgoals, evidence, status) {
  const citationIds = evidence.map((item) => Number(item?.citationId)).filter(Number.isInteger)
  return subgoals.map((subgoal) => ({
    aspectId: subgoal.id,
    status: status === 'sufficient' ? 'covered' : status === 'no_evidence' ? 'missing' : 'partial',
    citationIds,
  }))
}

function fromKnownReadiness(knownReadiness, evidenceCount) {
  const finalLabel = knownReadiness?.finalLabel || knownReadiness?.label || null
  return {
    label: finalLabel,
    confidence: Number(knownReadiness?.finalConfidence ?? knownReadiness?.confidence ?? 0) || 0,
    reason: knownReadiness?.reason || knownReadiness?.fastPathReason || null,
    missingAspects: Array.isArray(knownReadiness?.missingAspects) ? knownReadiness.missingAspects : [],
    answerPolicy: normalizeAnswerPolicy(
      knownReadiness?.answerPolicy,
      deriveAnswerPolicy({ finalLabel, evidenceCount }),
    ),
    judgeUsed: Boolean(knownReadiness?.judgeCalls || knownReadiness?.judgeUsed),
    strategy: knownReadiness?.strategy || null,
    configFingerprint: knownReadiness?.configFingerprint || null,
  }
}

async function assessEvidenceState({
  question,
  session,
  subgoals = [],
  trace = null,
  knownReadiness = null,
  generate = null,
  strategy = null,
  signal = null,
} = {}) {
  if (!session || typeof session.getSnapshot !== 'function') {
    throw new Error('assessEvidenceState requires an Evidence Ledger session')
  }
  const snapshot = session.getSnapshot()
  const normalizedGoals = normalizeSubgoals(question, subgoals)
  const cacheKey = hashStable({
    sessionVersion: snapshot.sessionVersion,
    question: String(question || '').trim(),
    subgoals: normalizedGoals,
    knownReadiness: knownReadiness
      ? {
        label: knownReadiness.finalLabel || knownReadiness.label || null,
        answerPolicy: knownReadiness.answerPolicy || null,
        strategy: knownReadiness.strategy || null,
      }
      : null,
  })
  const cached = typeof session.getLatestAssessment === 'function' ? session.getLatestAssessment() : null
  if (cached?.cacheKey === cacheKey) return { ...cached, cacheHit: true }

  const evidence = snapshot.evidence || []
  let readiness
  if (knownReadiness) {
    readiness = fromKnownReadiness(knownReadiness, evidence.length)
  } else {
    const guardedGenerate = typeof generate === 'function' && typeof session.consumeJudge === 'function'
      ? async (args) => {
        if (!session.consumeJudge()) throw new Error('evidence judge budget exceeded')
        return generate(args)
      }
      : null
    readiness = await evaluateEvidenceReadiness({
      question,
      rewrittenQuery: question,
      evidence,
      trace,
      generate: guardedGenerate,
      strategy,
      signal,
    })
    readiness.answerPolicy = deriveAnswerPolicy({
      finalLabel: readiness.label,
      evidenceCount: evidence.length,
    })
  }

  const status = statusFromReadiness(readiness, evidence.length)
  const completeness = deriveCompleteness({
    question,
    attempts: snapshot.attempts,
    scope: snapshot.scope,
  })
  const result = {
    schemaVersion: EVIDENCE_STATE_SCHEMA_VERSION,
    sessionId: snapshot.sessionId,
    sessionVersion: snapshot.sessionVersion,
    status,
    answerPolicy: readiness.answerPolicy,
    confidence: Math.max(0, Math.min(1, Number(readiness.confidence) || 0)),
    aspectCoverage: buildAspectCoverage(normalizedGoals, evidence, status),
    missingAspects: readiness.missingAspects || (status === 'partial' ? ['当前证据不足以完整回答'] : []),
    completeness,
    suggestedNextActions: makeSuggestedActions({
      status,
      readiness: { ...readiness, query: question },
      evidence,
      completeness,
    }),
    stopReason: status === 'sufficient' && !completeness.required
      ? 'sufficient'
      : completeness.proven
        ? 'exhaustive_complete'
        : snapshot.budget.toolCallsRemaining <= 0
          ? 'budget_exhausted'
          : null,
    budget: snapshot.budget,
    assessmentTrace: {
      judgeUsed: Boolean(readiness.judgeUsed),
      strategy: readiness.strategy || strategy || null,
      configFingerprint: readiness.configFingerprint || null,
      warnings: readiness.judgeError ? [readiness.judgeError] : [],
    },
    cacheKey,
    cacheHit: false,
  }
  if (typeof session.setLatestAssessment === 'function') session.setLatestAssessment(result)
  return result
}

async function attachEvidenceState(result, {
  session,
  question,
  toolName,
  trace = null,
  readiness = null,
  generate = null,
  strategy = null,
  signal = null,
  attempt = null,
  total = null,
  truncated = null,
  exhaustive = false,
} = {}) {
  if (!session || typeof session.beginAttempt !== 'function') return result
  const activeAttempt = attempt || session.beginAttempt({
    toolName,
    strategy,
    query: question,
  })
  const committed = session.commitAttempt(activeAttempt.attemptId, {
    status: result?.status === 'error' ? 'error' : result?.status === 'no_evidence' ? 'no_evidence' : 'ok',
    evidence: result?.evidence || [],
    trace,
    total,
    returned: Array.isArray(result?.evidence) ? result.evidence.length : 0,
    truncated,
    exhaustive,
  })
  const evidenceState = await assessEvidenceState({
    question,
    session,
    trace,
    knownReadiness: readiness,
    generate,
    strategy,
    signal,
  })
  return {
    ...result,
    attempt: committed,
    evidenceState,
  }
}

module.exports = {
  COMPLETENESS_INTENT,
  assessEvidenceState,
  attachEvidenceState,
  deriveCompleteness,
  inferCompletenessIntent,
  normalizeSubgoals,
}
