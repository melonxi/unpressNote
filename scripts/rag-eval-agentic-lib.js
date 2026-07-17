const crypto = require('node:crypto')

const ABSTENTION_PATTERNS = [
  /没有找到/i,
  /没有[^。！？\n]{0,40}找到/i,
  /未找到/i,
  /未[^。！？\n]{0,40}找到/i,
  /没有记录/i,
  /无法从笔记/i,
  /没有足够证据/i,
  /not\s+find/i,
  /no evidence/i,
]

const ALLOWED_EVAL_SPLITS = ['all', 'dev', 'holdout']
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
]

function normalizeText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
}

function normalizeAssertionText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[[^\]]*\]\([^)]*\)/g, (match) => match.replace(/\]\([^)]*\)$/, ''))
    .replace(/[`*_~#>“”‘’'"：:；;，,。！？!?、（）()\[\]{}<>\/\\|—–\-→←≥≤=+]/g, '')
    .replace(/\s+/g, '')
    .trim()
}

function unique(values) {
  return [...new Set(values)]
}

function toStringArray(value) {
  if (!Array.isArray(value)) return []
  return value
    .filter((item) => item !== null && item !== undefined)
    .map((item) => String(item))
    .filter(Boolean)
}

function normalizeAgenticQuestionFixture(raw, { overrides = null, splitManifest = null } = {}) {
  if (Array.isArray(raw)) return raw
  if (!raw || !Array.isArray(raw.records)) {
    throw new Error('Agentic questions fixture must be an array or a real-pipeline report with records[]')
  }

  const holdoutIds = new Set(toStringArray(splitManifest?.holdoutIds))
  const developmentEvidenceIds = new Set(toStringArray(splitManifest?.developmentEvidenceIds))
  const overlap = [...holdoutIds].filter((id) => developmentEvidenceIds.has(id))
  if (overlap.length > 0) {
    throw new Error(`Agentic split manifest has ids in both dev and holdout: ${overlap.join(', ')}`)
  }
  const knownIds = new Set(raw.records.map((_record, index) => `obbase-${String(index + 1).padStart(3, '0')}`))
  const unknownIds = [...holdoutIds, ...developmentEvidenceIds].filter((id) => !knownIds.has(id))
  if (unknownIds.length > 0) {
    throw new Error(`Agentic split manifest references unknown ids: ${unique(unknownIds).join(', ')}`)
  }
  if (splitManifest?.developmentSelectionPolicy === 'cov<1') {
    const expectedDevIds = raw.records
      .map((record, index) => ({ id: `obbase-${String(index + 1).padStart(3, '0')}`, cov: Number(record?.cov) }))
      .filter((item) => item.cov < 1)
      .map((item) => item.id)
    if (JSON.stringify([...developmentEvidenceIds]) !== JSON.stringify(expectedDevIds)) {
      throw new Error('Agentic split manifest development ids do not match frozen cov<1 policy')
    }
  }
  if (splitManifest?.holdoutSelection?.algorithm === 'sha256-id-query-sourceRel-v1') {
    const size = Number(splitManifest.holdoutSelection.size)
    if (!Number.isInteger(size) || size <= 0) {
      throw new Error('Agentic split manifest holdout selection size must be a positive integer')
    }
    const expectedHoldoutIds = raw.records
      .map((record, index) => {
        const id = `obbase-${String(index + 1).padStart(3, '0')}`
        const material = `${id}\n${String(record?.query || '')}\n${String(record?.sourceRel || '')}`
        return { id, hash: crypto.createHash('sha256').update(material).digest('hex') }
      })
      .filter((item) => !developmentEvidenceIds.has(item.id))
      .sort((left, right) => left.hash.localeCompare(right.hash))
      .slice(0, size)
      .map((item) => item.id)
    if (JSON.stringify([...holdoutIds]) !== JSON.stringify(expectedHoldoutIds)) {
      throw new Error('Agentic split manifest holdout ids do not match frozen hash selection policy')
    }
  }

  return raw.records.map((record, index) => {
    const id = `obbase-${String(index + 1).padStart(3, '0')}`
    const sourceRel = String(record?.sourceRel || '').trim()
    const originalQuestion = String(record?.query || '').trim()
    const override = overrides?.questions?.[originalQuestion] || null
    const question = String(override?.question || originalQuestion).trim()
    const answerPoints = toStringArray(record?.answerPoints)
    if (!question || !sourceRel) {
      throw new Error(`Real-pipeline agentic fixture record ${index} must have query and sourceRel`)
    }
    return {
      id,
      question,
      expectedNoteIds: [],
      expectedChunkIds: [],
      expectedSourceRels: unique([sourceRel, ...toStringArray(override?.equivalentSourceRels)]),
      mustCite: true,
      expectedAnswerPoints: answerPoints,
      answerJudge: {
        referenceAnswer: String(override?.referenceAnswer || answerPoints.join('\n')),
        requiredAssertions: toStringArray(override?.requiredAssertions).length
          ? toStringArray(override.requiredAssertions)
          : answerPoints,
        ...(Array.isArray(override?.requiredAssertionGroups)
          ? { requiredAssertionGroups: override.requiredAssertionGroups }
          : {}),
        forbiddenAssertions: [],
        citationSupport: 'required',
      },
      tags: ['obbase-real', ...(holdoutIds.has(id) ? ['regression-holdout'] : [])],
      // A failed baseline record is not automatically unseen. Without an
      // explicit frozen manifest every converted real-pipeline record is dev.
      evalSplit: holdoutIds.has(id) ? 'holdout' : 'dev',
    }
  })
}

function extractCitationIds(answer) {
  const ids = []
  const re = /\[(\d+)\]/g
  let match = re.exec(String(answer ?? ''))
  while (match) {
    ids.push(match[1])
    match = re.exec(String(answer ?? ''))
  }
  return ids
}

function collectCitationIds({ answer, citationIds, invalidCitationIds } = {}) {
  return unique([
    ...toStringArray(citationIds),
    ...toStringArray(invalidCitationIds),
    ...extractCitationIds(answer),
  ])
}

function getCitationValidation(modeResult = {}) {
  const validation = modeResult.citationValidation || {}
  const invalidCitationIds = toStringArray(validation.invalidCitationIds)
  const citationIds = collectCitationIds({
    answer: modeResult.answer,
    citationIds: [
      ...toStringArray(validation.citationIds),
      ...toStringArray(validation.validCitationIds),
    ],
    invalidCitationIds,
  })
  return { citationIds, invalidCitationIds }
}

function detectAbstention(answer) {
  const text = String(answer ?? '')
  return ABSTENTION_PATTERNS.some((pattern) => pattern.test(text))
}

function evaluateRouterDecision({
  question,
  toolCalled = false,
  evidenceHit = null,
  answer = '',
  citationIds = [],
  invalidCitationIds = [],
} = {}) {
  const router = question?.routerExpectation
  if (!router) return { scored: false }

  const actualToolCalled = Boolean(toolCalled)
  const actualEvidenceHit = evidenceHit
  const allCitationIds = collectCitationIds({ answer, citationIds, invalidCitationIds })
  const invalidIds = toStringArray(invalidCitationIds)
  const abstentionDetected = detectAbstention(answer)

  const result = {
    scored: true,
    expectedDecision: router.decision,
    expectedShouldSearch: router.shouldSearch,
    expectedShouldAnswerFromNotes: router.shouldAnswerFromNotes,
    actualToolCalled,
    actualEvidenceHit,
    abstentionDetected,
    citationIds: allCitationIds,
    invalidCitationIds: invalidIds,
    searchDecisionCorrect: actualToolCalled === router.shouldSearch,
    noteAnswerDecisionCorrect: null,
    abstentionCorrect: null,
  }

  if (router.decision === 'search') {
    result.noteAnswerDecisionCorrect = actualToolCalled && actualEvidenceHit === true
  } else if (router.decision === 'answer-without-search') {
    result.noteAnswerDecisionCorrect = !actualToolCalled && allCitationIds.length === 0
  } else if (router.decision === 'abstain-after-search') {
    result.abstentionCorrect = actualToolCalled
      && abstentionDetected
      && allCitationIds.length === 0
      && invalidIds.length === 0
  }

  return result
}

function assertionIncluded(answer, assertion) {
  const haystack = normalizeAssertionText(answer)
  const needle = normalizeAssertionText(assertion)
  if (Boolean(needle) && haystack.includes(needle)) return true
  const clauses = String(assertion ?? '')
    .split(/(?:→|←|—|–|=>|：|:)/)
    .map(normalizeAssertionText)
    .filter((clause) => clause.length >= 2)
  return clauses.length >= 2 && clauses.every((clause) => haystack.includes(clause))
}

function normalizeRequiredAssertionGroups(judge) {
  if (Array.isArray(judge?.requiredAssertionGroups) && judge.requiredAssertionGroups.length > 0) {
    return judge.requiredAssertionGroups.map((group, index) => ({
      label: String(group?.label || `assertion group ${index + 1}`),
      allOf: toStringArray(group?.allOf),
      anyOf: toStringArray(group?.anyOf),
    }))
  }
  return (Array.isArray(judge?.requiredAssertions) ? judge.requiredAssertions : []).map((assertion) => ({
    label: assertion,
    allOf: [assertion],
    anyOf: [],
  }))
}

function assertionGroupIncluded(answer, group) {
  const allMatch = group.allOf.every((assertion) => assertionIncluded(answer, assertion))
  const anyMatch = group.anyOf.length === 0
    || group.anyOf.some((assertion) => assertionIncluded(answer, assertion))
  return allMatch && anyMatch && (group.allOf.length > 0 || group.anyOf.length > 0)
}

function evaluateAnswerQuality({
  question,
  answer = '',
  citationIds = [],
  invalidCitationIds = [],
  evidenceHit = null,
} = {}) {
  const judge = question?.answerJudge
  if (!judge) return { scored: false }

  const requiredGroups = normalizeRequiredAssertionGroups(judge)
  const forbidden = Array.isArray(judge.forbiddenAssertions) ? judge.forbiddenAssertions : []
  const found = requiredGroups.filter((group) => assertionGroupIncluded(answer, group)).map((group) => group.label)
  const missing = requiredGroups.filter((group) => !assertionGroupIncluded(answer, group)).map((group) => group.label)
  const violated = forbidden.filter((assertion) => assertionIncluded(answer, assertion))
  const allCitationIds = collectCitationIds({ answer, citationIds, invalidCitationIds })
  const invalidIds = toStringArray(invalidCitationIds)
  const hasCitation = allCitationIds.length > 0
  const expected = judge.citationSupport

  let citationValid = true
  if (expected === 'required') {
    citationValid = hasCitation && invalidIds.length === 0 && evidenceHit === true
  } else if (expected === 'optional') {
    citationValid = invalidIds.length === 0
  } else if (expected === 'forbidden') {
    citationValid = !hasCitation
  }

  const coverage = requiredGroups.length === 0 ? 1 : found.length / requiredGroups.length
  const deterministicPass = coverage === 1 && violated.length === 0 && citationValid

  return {
    scored: true,
    requiredAssertions: {
      found,
      missing,
      total: requiredGroups.length,
      coverage,
    },
    forbiddenAssertions: {
      violated,
      total: forbidden.length,
    },
    citationSupport: {
      expected,
      valid: citationValid,
      citationIds: allCitationIds,
      invalidCitationIds: invalidIds,
      evidenceHit,
      hasCitation,
    },
    deterministicPass,
  }
}

function evidenceField(evidence, field) {
  return evidence?.[field]
    ?? evidence?.metadata?.[field]
    ?? evidence?.metadata?.[field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)]
    ?? null
}

function expectedEvidenceSets(question) {
  return {
    expectedNoteIds: new Set(toStringArray(question?.expectedNoteIds)),
    expectedChunkIds: new Set(toStringArray(question?.expectedChunkIds)),
    expectedSourceRels: new Set(toStringArray(question?.expectedSourceRels)),
  }
}

function isPositiveQuestion(question) {
  const { expectedNoteIds, expectedChunkIds, expectedSourceRels } = expectedEvidenceSets(question)
  return expectedNoteIds.size > 0 || expectedChunkIds.size > 0 || expectedSourceRels.size > 0
}

function evaluateQuestionResult({ question, modeResult = {}, llmJudge } = {}) {
  const { expectedNoteIds, expectedChunkIds, expectedSourceRels } = expectedEvidenceSets(question)
  const isPositive = expectedNoteIds.size > 0 || expectedChunkIds.size > 0 || expectedSourceRels.size > 0
  const evidence = Array.isArray(modeResult.evidence) ? modeResult.evidence : []
  const rawToolCalls = Array.isArray(modeResult.toolCalls) ? modeResult.toolCalls : []
  const retrievalToolNames = new Set(['searchNotes', 'keywordSearchNotes'])
  const toolCalls = rawToolCalls.filter((call) => {
    const name = call?.toolName ?? call?.name
    return name === undefined || name === null || retrievalToolNames.has(name)
  })
  const answer = String(modeResult.answer ?? '')
  const { citationIds, invalidCitationIds } = getCitationValidation(modeResult)

  let evidenceHit = null
  if (isPositive) {
    evidenceHit = evidence.some((item) => {
      const noteId = String(evidenceField(item, 'noteId') ?? '')
      const chunkId = String(evidenceField(item, 'chunkId') ?? '')
      const source = String(
        evidenceField(item, 'source')
          ?? evidenceField(item, 'noteTitle')
          ?? '',
      ).replace(/^\[ObBase Eval\]\s*/, '')
      return (noteId && expectedNoteIds.has(noteId))
        || (chunkId && expectedChunkIds.has(chunkId))
        || (source && expectedSourceRels.has(source))
    })
  }

  const toolCalled = toolCalls.length > 0
  const routerEval = evaluateRouterDecision({
    question,
    toolCalled,
    evidenceHit,
    answer,
    citationIds,
    invalidCitationIds,
  })
  const answerQuality = evaluateAnswerQuality({
    question,
    answer,
    citationIds,
    invalidCitationIds,
    evidenceHit,
  })
  if (llmJudge !== undefined) answerQuality.llmJudge = llmJudge

  return {
    isPositive,
    evidenceHit,
    toolCalled,
    toolCallCount: toolCalls.length,
    latencyMs: modeResult.latencyMs,
    usage: modeResult.usage ?? null,
    evidenceCount: evidence.length,
    answerPreview: answer.slice(0, 200),
    citationIds,
    invalidCitationIds,
    routerEval,
    answerQuality,
    toolCalls: rawToolCalls,
    readiness: modeResult.readiness ?? null,
    adaptiveTrace: modeResult.adaptiveTrace ?? null,
    adaptiveReadiness: evaluateAdaptiveReadiness({ question, modeResult }),
  }
}

function evaluateAdaptiveReadiness({ question, modeResult = {} } = {}) {
  const expectation = question?.adaptiveExpectation
  if (!expectation) return { scored: false }

  const readiness = modeResult.readiness || {}
  const expectedInitialLabel = expectation.initialLabel ?? null
  const expectedFallbackAction = expectation.fallbackAction ?? null
  const expectedFinalLabel = expectation.finalLabel ?? null
  const actualInitialLabel = readiness.initialLabel ?? null
  const actualFallbackAction = readiness.fallbackAction ?? null
  const actualFinalLabel = readiness.finalLabel ?? null

  const hasFallback = actualFallbackAction !== null
    && actualFallbackAction !== 'none'
    && actualFallbackAction !== 'abstain'

  return {
    scored: true,
    expectedInitialLabel,
    actualInitialLabel,
    initialLabelCorrect: actualInitialLabel === expectedInitialLabel,
    expectedFallbackAction,
    actualFallbackAction,
    fallbackActionCorrect: actualFallbackAction === expectedFallbackAction,
    expectedFinalLabel,
    actualFinalLabel,
    finalLabelCorrect: actualFinalLabel === expectedFinalLabel,
    judgeCalls: Number.isFinite(readiness.judgeCalls) ? readiness.judgeCalls : 0,
    fastPathReason: readiness.fastPathReason ?? null,
    fallbackSucceeded: hasFallback ? actualFinalLabel === 'enough' : null,
  }
}

function aggregateAdaptiveReadiness(perQuestion = [], { minBranchExamples = 8 } = {}) {
  const readinessList = []
  const toolCallLengths = []
  const searchNotesCounts = []

  for (const entry of perQuestion) {
    const agentic = entry?.modes?.agentic
    const ready = (agentic && agentic.adaptiveReadiness) || entry?.adaptiveReadiness
    if (ready && ready.scored) readinessList.push(ready)

    const toolCalls = agentic?.toolCalls
    if (Array.isArray(toolCalls)) {
      toolCallLengths.push(toolCalls.length)
      searchNotesCounts.push(
        toolCalls.filter((call) => (call?.toolName ?? call?.name) === 'searchNotes').length,
      )
    }
  }

  const scored = readinessList.length
  const countCorrect = (key) => readinessList.filter((r) => r[key]).length
  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0)
  const max = (arr) => (arr.length ? Math.max(...arr) : 0)

  const byExpectedInitialLabel = {}
  for (const r of readinessList) {
    const label = r.expectedInitialLabel
    if (!label) continue
    const bucket = byExpectedInitialLabel[label]
      || (byExpectedInitialLabel[label] = { scored: 0, initialLabelCorrect: 0, fallbackActionCorrect: 0, finalLabelCorrect: 0 })
    bucket.scored += 1
    if (r.initialLabelCorrect) bucket.initialLabelCorrect += 1
    if (r.fallbackActionCorrect) bucket.fallbackActionCorrect += 1
    if (r.finalLabelCorrect) bucket.finalLabelCorrect += 1
  }
  for (const bucket of Object.values(byExpectedInitialLabel)) {
    bucket.initialLabelAccuracy = bucket.scored ? bucket.initialLabelCorrect / bucket.scored : null
    bucket.metricStatus = bucket.scored >= minBranchExamples ? 'stable' : 'smoke-test'
  }

  const expectedEnough = readinessList.filter((r) => r.expectedInitialLabel === 'enough')
  const fastPathHits = expectedEnough.filter((r) => (r.judgeCalls ?? 0) === 0).length
  const judgeCallsValues = readinessList.map((r) => (Number.isFinite(r.judgeCalls) ? r.judgeCalls : 0))

  return {
    scored,
    initialLabelAccuracy: scored ? countCorrect('initialLabelCorrect') / scored : null,
    fallbackActionAccuracy: scored ? countCorrect('fallbackActionCorrect') / scored : null,
    finalLabelAccuracy: scored ? countCorrect('finalLabelCorrect') / scored : null,
    byExpectedInitialLabel,
    confidentEnoughFastPathRate: expectedEnough.length ? fastPathHits / expectedEnough.length : null,
    judgeCallsPerQuestion: { avg: avg(judgeCallsValues), max: max(judgeCallsValues) },
    toolCallsPerQuestion: { avg: avg(toolCallLengths), max: max(toolCallLengths) },
    searchNotesCallsPerQuestion: { avg: avg(searchNotesCounts), max: max(searchNotesCounts) },
    repeatedSearchRate: searchNotesCounts.length
      ? searchNotesCounts.filter((n) => n > 1).length / searchNotesCounts.length
      : 0,
  }
}

function evaluateAdaptiveOutcomeDelta({ adaptiveEval, baselineEval } = {}) {
  const aQ = adaptiveEval?.answerQuality
  const bQ = baselineEval?.answerQuality
  const scored = Boolean(aQ?.scored && bQ?.scored)
  const passInt = (q) => (q?.deterministicPass ? 1 : 0)
  const coverageOf = (q) => Number(q?.requiredAssertions?.coverage ?? 0)
  const citeInt = (q) => (q?.citationSupport?.valid ? 1 : 0)

  const aR = adaptiveEval?.routerEval
  const bR = baselineEval?.routerEval
  let abstentionCorrectDelta = null
  if (aR?.scored && bR?.scored && aR.abstentionCorrect != null && bR.abstentionCorrect != null) {
    abstentionCorrectDelta = (aR.abstentionCorrect ? 1 : 0) - (bR.abstentionCorrect ? 1 : 0)
  }

  const latencyDeltaMs = Number.isFinite(adaptiveEval?.latencyMs) && Number.isFinite(baselineEval?.latencyMs)
    ? adaptiveEval.latencyMs - baselineEval.latencyMs
    : null

  return {
    scored,
    deterministicPassDelta: scored ? passInt(aQ) - passInt(bQ) : null,
    assertionCoverageDelta: scored ? coverageOf(aQ) - coverageOf(bQ) : null,
    citationSupportDelta: scored ? citeInt(aQ) - citeInt(bQ) : null,
    abstentionCorrectDelta,
    latencyDeltaMs,
  }
}

function aggregateAdaptiveOutcomeDelta(perQuestion = []) {
  const deltas = []
  for (const entry of perQuestion) {
    const adaptiveEval = entry?.modes?.agentic
    const baselineEval = entry?.modes?.['agentic-baseline']
    if (!adaptiveEval || !baselineEval) continue
    deltas.push(evaluateAdaptiveOutcomeDelta({ adaptiveEval, baselineEval }))
  }
  const scoredDeltas = deltas.filter((d) => d.scored)
  const sum = (key) => scoredDeltas.reduce((acc, d) => acc + (Number.isFinite(d[key]) ? d[key] : 0), 0)
  const abstentionDeltas = deltas.map((d) => d.abstentionCorrectDelta).filter((v) => v != null)
  const latencyValues = deltas.map((d) => d.latencyDeltaMs).filter((v) => Number.isFinite(v))

  return {
    joined: deltas.length,
    scored: scoredDeltas.length,
    deterministicPassDelta: sum('deterministicPassDelta'),
    assertionCoverageDelta: sum('assertionCoverageDelta'),
    citationSupportDelta: sum('citationSupportDelta'),
    abstentionCorrectDelta: abstentionDeltas.length ? abstentionDeltas.reduce((a, b) => a + b, 0) : null,
    latencyDeltaMs: {
      p50: latencyValues.length ? percentile(latencyValues, 0.5) : null,
      p95: latencyValues.length ? percentile(latencyValues, 0.95) : null,
    },
  }
}

function buildAdaptiveOutcomeComparison({ adaptiveReport, baselineReport } = {}) {
  const baselineById = new Map()
  for (const entry of baselineReport?.perQuestion || []) {
    if (entry && entry.id != null) baselineById.set(entry.id, entry)
  }

  const joinedEntries = []
  const missingBaselineIds = []
  for (const entry of adaptiveReport?.perQuestion || []) {
    const adaptiveMode = entry?.modes?.agentic
    if (!adaptiveMode) continue
    const baselineMode = baselineById.get(entry.id)?.modes?.['agentic-baseline']
    if (!baselineMode) {
      missingBaselineIds.push(entry.id)
      continue
    }
    joinedEntries.push({ id: entry.id, modes: { agentic: adaptiveMode, 'agentic-baseline': baselineMode } })
  }

  return {
    joinedCount: joinedEntries.length,
    missingBaselineIds,
    summary: aggregateAdaptiveOutcomeDelta(joinedEntries),
  }
}

function evaluateQuestionErrorResult({ question, error } = {}) {
  const isPositive = isPositiveQuestion(question)
  const evidenceHit = isPositive ? false : null
  const routerEval = evaluateRouterDecision({
    question,
    toolCalled: false,
    evidenceHit,
    answer: '',
    citationIds: [],
    invalidCitationIds: [],
  })
  if (routerEval.scored) {
    routerEval.searchDecisionCorrect = false
    if (routerEval.noteAnswerDecisionCorrect !== null && routerEval.noteAnswerDecisionCorrect !== undefined) {
      routerEval.noteAnswerDecisionCorrect = false
    }
    if (routerEval.abstentionCorrect !== null && routerEval.abstentionCorrect !== undefined) {
      routerEval.abstentionCorrect = false
    }
  }

  const answerQuality = evaluateAnswerQuality({
    question,
    answer: '',
    citationIds: [],
    invalidCitationIds: [],
    evidenceHit,
  })
  if (answerQuality.scored) {
    answerQuality.deterministicPass = false
    if (answerQuality.citationSupport) answerQuality.citationSupport.valid = false
  }

  return {
    error: error?.message || String(error),
    isPositive,
    evidenceHit,
    toolCalled: false,
    toolCallCount: 0,
    evidenceCount: 0,
    answerPreview: '',
    citationIds: [],
    invalidCitationIds: [],
    routerEval,
    answerQuality,
  }
}

function makeForcedRagToolCalls({
  queries = [],
  evidence = [],
  startedAt = null,
  endedAt = null,
} = {}) {
  const rawQueries = Array.isArray(queries) ? queries : [queries]
  const normalizedQueries = rawQueries
    .filter((query) => query !== null && query !== undefined)
    .map((query) => String(query))
    .filter(Boolean)
  const query = normalizedQueries[0] || ''
  return [{
    toolName: 'searchNotes',
    args: { query, queries: normalizedQueries },
    evidenceCount: Array.isArray(evidence) ? evidence.length : 0,
    startedAt,
    endedAt,
  }]
}

function percentile(values, p) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.max(0, Math.ceil(sorted.length * p) - 1)
  return sorted[Math.min(idx, sorted.length - 1)]
}

function rate(numerator, denominator) {
  return denominator === 0 ? null : numerator / denominator
}

function makeBucket() {
  return {
    count: 0,
    toolCalled: 0,
    hit: 0,
    hitScored: 0,
    latencies: [],
  }
}

function addModeMetrics(bucket, modeEval) {
  if (!modeEval || typeof modeEval.isPositive !== 'boolean') return
  bucket.count += 1
  if (modeEval.toolCalled) bucket.toolCalled += 1
  if (modeEval.evidenceHit !== null && modeEval.evidenceHit !== undefined) {
    bucket.hitScored += 1
    if (modeEval.evidenceHit === true) bucket.hit += 1
  }
  if (Number.isFinite(modeEval.latencyMs)) bucket.latencies.push(modeEval.latencyMs)
}

function summarizeBucket(bucket) {
  return {
    count: bucket.count,
    toolCallRate: rate(bucket.toolCalled, bucket.count),
    hitRate: rate(bucket.hit, bucket.hitScored),
    latencyP50: percentile(bucket.latencies, 0.5),
    latencyP95: percentile(bucket.latencies, 0.95),
  }
}

function bools(value) {
  return [value].filter((item) => item !== null && item !== undefined)
}

function routerGatePassed(routerEval) {
  if (!routerEval?.scored) return null
  const checks = [
    ...bools(routerEval.searchDecisionCorrect),
    ...bools(routerEval.noteAnswerDecisionCorrect),
    ...bools(routerEval.abstentionCorrect),
  ]
  return checks.length > 0 ? checks.every(Boolean) : false
}

function summarizeRouterGates(modeEvals) {
  const scored = modeEvals.map((modeEval) => modeEval?.routerEval).filter((routerEval) => routerEval?.scored)
  const searchScored = scored.filter((routerEval) => routerEval.searchDecisionCorrect !== null && routerEval.searchDecisionCorrect !== undefined)
  const noteScored = scored.filter((routerEval) => routerEval.noteAnswerDecisionCorrect !== null && routerEval.noteAnswerDecisionCorrect !== undefined)
  const abstentionScored = scored.filter((routerEval) => routerEval.abstentionCorrect !== null && routerEval.abstentionCorrect !== undefined)

  return {
    scored: scored.length,
    searchDecisionAccuracy: rate(searchScored.filter((routerEval) => routerEval.searchDecisionCorrect).length, searchScored.length),
    noteAnswerDecisionAccuracy: rate(noteScored.filter((routerEval) => routerEval.noteAnswerDecisionCorrect).length, noteScored.length),
    abstentionAccuracy: rate(abstentionScored.filter((routerEval) => routerEval.abstentionCorrect).length, abstentionScored.length),
  }
}

function summarizeAnswerQuality(modeEvals) {
  const scored = modeEvals.map((modeEval) => modeEval?.answerQuality).filter((answerQuality) => answerQuality?.scored)
  const deterministicPasses = scored.filter((answerQuality) => answerQuality.deterministicPass).length
  const coverages = scored
    .map((answerQuality) => answerQuality.requiredAssertions?.coverage)
    .filter((coverage) => Number.isFinite(coverage))
  const citationScored = scored.filter((answerQuality) => answerQuality.citationSupport)
  const forbiddenScored = scored.filter((answerQuality) => answerQuality.forbiddenAssertions)
  const forbiddenViolations = forbiddenScored.filter((answerQuality) => {
    return (answerQuality.forbiddenAssertions?.violated || []).length > 0
  }).length

  return {
    scored: scored.length,
    deterministicPassRate: rate(deterministicPasses, scored.length),
    assertionCoverage: coverages.length === 0
      ? null
      : coverages.reduce((sum, coverage) => sum + coverage, 0) / coverages.length,
    citationSupportPassRate: rate(
      citationScored.filter((answerQuality) => answerQuality.citationSupport?.valid).length,
      citationScored.length,
    ),
    forbiddenViolationRate: rate(forbiddenViolations, forbiddenScored.length),
    llmJudge: summarizeLlmJudge(scored),
  }
}

function summarizeUsage(modeEvals) {
  const usage = modeEvals.map((modeEval) => modeEval?.usage).filter((item) => item && typeof item === 'object')
  const summarizeField = (field) => {
    const values = usage.map((item) => item[field]).filter((value) => Number.isFinite(value))
    return {
      total: values.length ? values.reduce((sum, value) => sum + value, 0) : null,
      avg: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
      p50: percentile(values, 0.5),
      p95: percentile(values, 0.95),
    }
  }
  return {
    scored: usage.length,
    complete: usage.length > 0 && usage.every((item) => item.complete === true),
    promptTokens: summarizeField('promptTokens'),
    completionTokens: summarizeField('completionTokens'),
    totalTokens: summarizeField('totalTokens'),
  }
}

function judgePassValue(judge) {
  if (typeof judge?.passes === 'boolean') return judge.passes
  if (typeof judge?.pass === 'boolean') return judge.pass
  return null
}

function averageJudgeField(judges, field) {
  const values = judges
    .map((judge) => judge?.[field])
    .filter((value) => Number.isFinite(value))
  return values.length === 0
    ? null
    : values.reduce((sum, value) => sum + value, 0) / values.length
}

function summarizeLlmJudge(answerQualities) {
  const judges = answerQualities
    .map((answerQuality) => answerQuality?.llmJudge)
    .filter((judge) => judge && typeof judge === 'object')
  const passScored = judges.filter((judge) => judgePassValue(judge) !== null)

  return {
    scored: judges.length,
    passRate: rate(passScored.filter((judge) => judgePassValue(judge)).length, passScored.length),
    correctness: averageJudgeField(judges, 'correctness'),
    faithfulness: averageJudgeField(judges, 'faithfulness'),
    citationSupport: averageJudgeField(judges, 'citationSupport'),
  }
}

function getEntryModes(entries) {
  const modes = new Set(['agentic', 'forced-rag'])
  for (const entry of entries) {
    for (const mode of Object.keys(entry?.modes || {})) modes.add(mode)
  }
  return [...modes]
}

function summarizeEntries(entries) {
  const modes = getEntryModes(entries)
  const byMode = {}

  for (const mode of modes) {
    const buckets = { positive: makeBucket(), negative: makeBucket() }
    const modeEvals = []
    for (const entry of entries) {
      const modeEval = entry?.modes?.[mode]
      if (!modeEval) continue
      modeEvals.push(modeEval)
      if (modeEval.isPositive === true) addModeMetrics(buckets.positive, modeEval)
      if (modeEval.isPositive === false) addModeMetrics(buckets.negative, modeEval)
    }
    byMode[mode] = {
      positive: summarizeBucket(buckets.positive),
      negative: summarizeBucket(buckets.negative),
      router: summarizeRouterGates(modeEvals),
      answerQuality: summarizeAnswerQuality(modeEvals),
      usage: summarizeUsage(modeEvals),
    }
  }

  return byMode
}

function addCut(cuts, key, entry) {
  if (!key) return
  if (!cuts[key]) cuts[key] = []
  cuts[key].push(entry)
}

function buildCutSummary(cuts) {
  const summary = {}
  for (const [key, entries] of Object.entries(cuts)) {
    summary[key] = summarizeEntries(entries)
  }
  return summary
}

function aggregateAgenticGates(perQuestion = []) {
  const byMode = summarizeEntries(perQuestion)
  const splitCuts = {}
  const objectiveCuts = {}
  const categoryCuts = {}

  for (const entry of perQuestion) {
    addCut(splitCuts, entry.evalSplit ?? entry.question?.evalSplit, entry)
    addCut(categoryCuts, entry.category ?? entry.question?.category, entry)
    const objectives = entry.evalObjectives ?? entry.question?.evalObjectives ?? []
    for (const objective of objectives) addCut(objectiveCuts, objective, entry)
  }

  const summary = {
    byMode,
    gates: {},
    bySplit: buildCutSummary(splitCuts),
    byObjective: buildCutSummary(objectiveCuts),
    byCategory: buildCutSummary(categoryCuts),
  }

  for (const [mode, modeSummary] of Object.entries(byMode)) {
    summary.gates[mode] = {
      router: modeSummary.router,
      answerQuality: modeSummary.answerQuality,
    }
  }

  summary.adaptiveReadiness = aggregateAdaptiveReadiness(perQuestion)
  summary.adaptiveOutcome = aggregateAdaptiveOutcomeDelta(perQuestion)

  summary.agentic = summary.byMode.agentic
  summary['forced-rag'] = summary.byMode['forced-rag']
  return summary
}

function parseObjectiveFilter(value) {
  if (value === undefined || value === null || value === '') return []
  const objectives = String(value).split(',').map((item) => item.trim()).filter(Boolean)
  if (objectives.length === 1 && objectives[0] === 'all') return []
  const unknown = objectives.filter((objective) => !ALLOWED_EVAL_OBJECTIVES.includes(objective))
  if (unknown.length) {
    throw new Error(`Unsupported AIDOC_AGENTIC_EVAL_OBJECTIVES: ${unknown.join(',')}`)
  }
  return objectives
}

function parseSplitFilter(value) {
  if (value === undefined || value === null || value === '') return 'all'
  const split = String(value).trim()
  if (!ALLOWED_EVAL_SPLITS.includes(split)) {
    throw new Error(`Unsupported AIDOC_AGENTIC_EVAL_SPLIT: ${split}`)
  }
  return split
}

function filterQuestionsForAgenticEval(questions, options = {}) {
  const split = options.split ?? options.evalSplit ?? 'all'
  const objectives = options.objectives ?? options.evalObjectives ?? []
  const ids = Array.isArray(options.ids) ? options.ids.filter(Boolean).map(String) : []
  let limit = null
  if (options.limit !== undefined && options.limit !== null) {
    limit = options.limit
    if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) {
      throw new Error(`AIDOC_AGENTIC_LIMIT must be a positive finite number, got ${String(limit)}`)
    }
  }
  let filtered = [...questions]

  if (split !== 'all') {
    filtered = filtered.filter((question) => (question.evalSplit || 'dev') === split)
  }
  if (objectives.length > 0) {
    filtered = filtered.filter((question) => {
      const questionObjectives = question.evalObjectives || []
      return objectives.some((objective) => questionObjectives.includes(objective))
    })
  }
  if (ids.length > 0) {
    const allowedIds = new Set(ids)
    filtered = filtered.filter((question) => allowedIds.has(String(question.id)))
  }
  if (filtered.length === 0) {
    throw new Error('AIDOC agentic eval filters filtered out all questions')
  }
  if (limit !== null) {
    filtered = filtered.slice(0, limit)
    if (filtered.length === 0) {
      throw new Error('AIDOC agentic eval filters filtered out all questions')
    }
  }
  return filtered
}

function fmtRate(value) {
  return value === null || value === undefined ? 'n/a' : `${(value * 100).toFixed(1)}%`
}

function fmtNumber(value) {
  return value === null || value === undefined ? 'n/a' : String(value)
}

function tableRow(cells) {
  return `| ${cells.join(' | ')} |`
}

function modeNames(summary) {
  return Object.keys(summary?.byMode || {})
}

function renderGateTable(summary, gateName) {
  const lines = []
  if (gateName === 'router') {
    lines.push(tableRow(['mode', 'scored', 'search decision', 'note answer', 'abstention']))
  } else {
    lines.push(tableRow(['mode', 'scored', 'deterministic pass', 'assertion coverage', 'citation support']))
  }
  lines.push(tableRow(['---', '---', '---', '---', '---']))
  for (const mode of modeNames(summary)) {
    const gate = summary.byMode[mode][gateName] || {}
    if (gateName === 'router') {
      lines.push(tableRow([
        mode,
        fmtNumber(gate.scored),
        fmtRate(gate.searchDecisionAccuracy),
        fmtRate(gate.noteAnswerDecisionAccuracy),
        fmtRate(gate.abstentionAccuracy),
      ]))
    } else {
      lines.push(tableRow([
        mode,
        fmtNumber(gate.scored),
        fmtRate(gate.deterministicPassRate),
        fmtNumber(gate.assertionCoverage),
        fmtRate(gate.citationSupportPassRate),
      ]))
    }
  }
  return lines
}

function renderLlmJudgeTable(summary) {
  const lines = []
  lines.push(tableRow(['mode', 'scored', 'judge pass', 'correctness', 'faithfulness', 'citation support']))
  lines.push(tableRow(['---', '---', '---', '---', '---', '---']))
  for (const mode of modeNames(summary)) {
    const judge = summary.byMode[mode]?.answerQuality?.llmJudge || {}
    lines.push(tableRow([
      mode,
      fmtNumber(judge.scored),
      fmtRate(judge.passRate),
      fmtNumber(judge.correctness),
      fmtNumber(judge.faithfulness),
      fmtNumber(judge.citationSupport),
    ]))
  }
  return lines
}

function renderLlmJudgeSummarySection(summary) {
  const lines = []
  const hasAnyJudge = modeNames(summary).some((mode) => {
    const judge = summary.byMode[mode]?.answerQuality?.llmJudge
    return judge && judge.scored > 0
  })

  lines.push('## LLM judge gates')
  lines.push('')
  lines.push(...renderLlmJudgeTable(summary))
  lines.push('')

  if (!hasAnyJudge) {
    lines.push('_No LLM judge data for this run. Set `AIDOC_AGENTIC_JUDGE_MODE=both` and provide judge profile env vars to enable LLM judging._')
    lines.push('')
  } else {
    lines.push('### LLM judge summary')
    lines.push('')
    for (const mode of modeNames(summary)) {
      const judge = summary.byMode[mode]?.answerQuality?.llmJudge || {}
      if (judge.scored > 0) {
        lines.push(`- **${mode}**: ${judge.scored} scored, pass rate ${fmtRate(judge.passRate)}, avg correctness ${fmtNumber(judge.correctness)}, avg faithfulness ${fmtNumber(judge.faithfulness)}, avg citation support ${fmtNumber(judge.citationSupport)}`)
      }
    }
    lines.push('')
  }

  return lines
}

function renderHoldoutGateTable(summary) {
  const holdout = summary?.bySplit?.holdout
  if (!holdout) return []
  const lines = []
  lines.push('## Holdout gates')
  lines.push('')
  lines.push(tableRow(['mode', 'search decision', 'deterministic pass', 'assertion coverage']))
  lines.push(tableRow(['---', '---', '---', '---']))
  for (const [mode, modeSummary] of Object.entries(holdout)) {
    lines.push(tableRow([
      mode,
      fmtRate(modeSummary.router?.searchDecisionAccuracy),
      fmtRate(modeSummary.answerQuality?.deterministicPassRate),
      fmtNumber(modeSummary.answerQuality?.assertionCoverage),
    ]))
  }
  lines.push('')
  return lines
}

function renderUsageTable(summary) {
  const lines = []
  lines.push('## Model token usage')
  lines.push('')
  lines.push(tableRow(['mode', 'scored', 'complete', 'prompt avg/p95', 'completion avg/p95', 'total avg/p95']))
  lines.push(tableRow(['---', '---', '---', '---', '---', '---']))
  for (const mode of modeNames(summary)) {
    const usage = summary.byMode[mode]?.usage || {}
    lines.push(tableRow([
      mode,
      fmtNumber(usage.scored),
      usage.scored > 0 ? (usage.complete ? 'yes' : 'no') : 'n/a',
      `${fmtNumber(usage.promptTokens?.avg)} / ${fmtNumber(usage.promptTokens?.p95)}`,
      `${fmtNumber(usage.completionTokens?.avg)} / ${fmtNumber(usage.completionTokens?.p95)}`,
      `${fmtNumber(usage.totalTokens?.avg)} / ${fmtNumber(usage.totalTokens?.p95)}`,
    ]))
  }
  lines.push('')
  return lines
}

function topFailures(perQuestion) {
  const failures = []
  for (const entry of perQuestion || []) {
    for (const [mode, modeEval] of Object.entries(entry.modes || {})) {
      const routerFailed = modeEval.routerEval?.scored && routerGatePassed(modeEval.routerEval) === false
      const qualityFailed = modeEval.answerQuality?.scored && modeEval.answerQuality.deterministicPass === false
      if (!routerFailed && !qualityFailed) continue

      const missing = modeEval.answerQuality?.requiredAssertions?.missing || []
      const forbidden = modeEval.answerQuality?.forbiddenAssertions?.violated || []
      const invalid = modeEval.answerQuality?.citationSupport?.invalidCitationIds
        || modeEval.answerQuality?.invalidCitationIds
        || modeEval.invalidCitationIds
        || []
      const citationFailed = modeEval.answerQuality?.citationSupport?.valid === false
      const parts = []
      if (modeEval.error) parts.push(`error: ${String(modeEval.error).slice(0, 200)}`)
      if (missing.length) parts.push(`missing assertions: ${missing.join(', ')}`)
      if (forbidden.length) parts.push(`forbidden violations: ${forbidden.join(', ')}`)
      if (invalid.length) parts.push(`invalid citations: ${invalid.join(', ')}`)
      if (citationFailed && invalid.length === 0) parts.push('citation support failed')
      if (modeEval.routerEval?.scored) {
        if (modeEval.routerEval.expectedDecision) {
          parts.push(`expected decision: ${modeEval.routerEval.expectedDecision}`)
        }
        if (Number.isFinite(modeEval.toolCallCount)) {
          parts.push(`actual tool calls: ${modeEval.toolCallCount}`)
        } else if (typeof modeEval.routerEval.actualToolCalled === 'boolean') {
          parts.push(`actual tool calls: ${modeEval.routerEval.actualToolCalled ? '>=1' : '0'}`)
        } else if (typeof modeEval.toolCalled === 'boolean') {
          parts.push(`actual tool calls: ${modeEval.toolCalled ? '>=1' : '0'}`)
        }
      }
      if (routerFailed) {
        parts.push('router gate failed')
      }

      failures.push(`- ${entry.id} (${mode}): ${parts.join('; ')}`)
    }
  }
  return failures.slice(0, 10)
}

function topLlmJudgeFailures(perQuestion) {
  const failures = []
  for (const entry of perQuestion || []) {
    for (const [mode, modeEval] of Object.entries(entry.modes || {})) {
      const judge = modeEval.answerQuality?.llmJudge
      if (!judge || judgePassValue(judge) !== false) continue

      const parts = []
      if (Number.isFinite(judge.correctness)) parts.push(`correctness ${judge.correctness}`)
      if (Number.isFinite(judge.faithfulness)) parts.push(`faithfulness ${judge.faithfulness}`)
      if (Number.isFinite(judge.citationSupport)) parts.push(`citation support ${judge.citationSupport}`)
      if (judge.reason) parts.push(String(judge.reason).slice(0, 240))

      failures.push(`- ${entry.id} (${mode}): ${parts.join('; ')}`)
    }
  }
  return failures.slice(0, 10)
}

function renderAdaptiveSections(summary) {
  const lines = []
  const ready = summary?.adaptiveReadiness
  if (ready && ready.scored > 0) {
    lines.push('## Adaptive readiness gates')
    lines.push('')
    lines.push(tableRow(['metric', 'value']))
    lines.push(tableRow(['---', '---']))
    lines.push(tableRow(['scored', fmtNumber(ready.scored)]))
    lines.push(tableRow(['initial label accuracy', fmtRate(ready.initialLabelAccuracy)]))
    lines.push(tableRow(['fallback action accuracy', fmtRate(ready.fallbackActionAccuracy)]))
    lines.push(tableRow(['final label accuracy', fmtRate(ready.finalLabelAccuracy)]))
    lines.push(tableRow(['confident-enough fast-path rate', fmtRate(ready.confidentEnoughFastPathRate)]))
    lines.push(tableRow(['judge calls / q (avg/max)', `${fmtNumber(ready.judgeCallsPerQuestion?.avg)} / ${fmtNumber(ready.judgeCallsPerQuestion?.max)}`]))
    lines.push(tableRow(['tool calls / q (avg/max)', `${fmtNumber(ready.toolCallsPerQuestion?.avg)} / ${fmtNumber(ready.toolCallsPerQuestion?.max)}`]))
    lines.push(tableRow(['searchNotes / q (avg/max)', `${fmtNumber(ready.searchNotesCallsPerQuestion?.avg)} / ${fmtNumber(ready.searchNotesCallsPerQuestion?.max)}`]))
    lines.push(tableRow(['repeated-search rate', fmtRate(ready.repeatedSearchRate)]))
    lines.push('')
    const buckets = ready.byExpectedInitialLabel || {}
    if (Object.keys(buckets).length) {
      lines.push(tableRow(['expected initial label', 'scored', 'initial acc', 'metric status']))
      lines.push(tableRow(['---', '---', '---', '---']))
      for (const [label, bucket] of Object.entries(buckets)) {
        lines.push(tableRow([label, fmtNumber(bucket.scored), fmtRate(bucket.initialLabelAccuracy), bucket.metricStatus]))
      }
      lines.push('')
    }
  }
  const outcome = summary?.adaptiveOutcome
  if (outcome && (outcome.joined > 0 || outcome.scored > 0)) {
    lines.push('## Adaptive outcome delta')
    lines.push('')
    lines.push(tableRow(['metric', 'value']))
    lines.push(tableRow(['---', '---']))
    lines.push(tableRow(['joined pairs', fmtNumber(outcome.joined)]))
    lines.push(tableRow(['scored pairs', fmtNumber(outcome.scored)]))
    lines.push(tableRow(['deterministic pass delta', fmtNumber(outcome.deterministicPassDelta)]))
    lines.push(tableRow(['assertion coverage delta', fmtNumber(outcome.assertionCoverageDelta)]))
    lines.push(tableRow(['citation support delta', fmtNumber(outcome.citationSupportDelta)]))
    lines.push(tableRow(['abstention correct delta', fmtNumber(outcome.abstentionCorrectDelta)]))
    lines.push(tableRow(['latency delta p50/p95 ms', `${fmtNumber(outcome.latencyDeltaMs?.p50)} / ${fmtNumber(outcome.latencyDeltaMs?.p95)}`]))
    lines.push('')
  }
  return lines
}

function renderAgenticSummaryMd({ generatedAt, perQuestion = [], summary } = {}) {
  const lines = []
  lines.push('# RAG Agentic Eval')
  lines.push('')
  if (generatedAt) lines.push(`> Generated on ${generatedAt}.`)
  lines.push(`> Fixture: ${perQuestion.length} questions.`)
  lines.push('')
  lines.push('## Headline')
  lines.push('')
  lines.push(tableRow(['mode', 'positive n', 'positive hit', 'positive tool', 'negative n', 'negative tool', 'p50/p95 ms']))
  lines.push(tableRow(['---', '---', '---', '---', '---', '---', '---']))
  for (const mode of modeNames(summary)) {
    const modeSummary = summary.byMode[mode]
    lines.push(tableRow([
      mode,
      fmtNumber(modeSummary.positive?.count),
      fmtRate(modeSummary.positive?.hitRate),
      fmtRate(modeSummary.positive?.toolCallRate),
      fmtNumber(modeSummary.negative?.count),
      fmtRate(modeSummary.negative?.toolCallRate),
      `${fmtNumber(modeSummary.positive?.latencyP50)} / ${fmtNumber(modeSummary.positive?.latencyP95)}`,
    ]))
  }
  lines.push('')
  lines.push('## Router / abstention gates')
  lines.push('')
  lines.push(...renderGateTable(summary, 'router'))
  lines.push('')
  lines.push('## Answer quality gates')
  lines.push('')
  lines.push(...renderGateTable(summary, 'answerQuality'))
  lines.push('')
  lines.push(...renderLlmJudgeSummarySection(summary))
  lines.push('')
  lines.push(...renderHoldoutGateTable(summary))
  lines.push(...renderUsageTable(summary))
  lines.push(...renderAdaptiveSections(summary))
  lines.push('## Top failures')
  lines.push('')
  const failures = topFailures(perQuestion)
  if (failures.length) {
    lines.push(...failures)
  } else {
    lines.push('_No deterministic gate failures._')
  }
  lines.push('')
  lines.push('## Top LLM judge failures')
  lines.push('')
  const llmJudgeFailures = topLlmJudgeFailures(perQuestion)
  if (llmJudgeFailures.length) {
    lines.push(...llmJudgeFailures)
  } else {
    lines.push('_No LLM judge failures._')
  }
  lines.push('')
  return lines.join('\n')
}

module.exports = {
  ABSTENTION_PATTERNS,
  normalizeText,
  normalizeAssertionText,
  evaluateRouterDecision,
  evaluateAnswerQuality,
  evaluateQuestionErrorResult,
  evaluateQuestionResult,
  aggregateAgenticGates,
  filterQuestionsForAgenticEval,
  makeForcedRagToolCalls,
  parseObjectiveFilter,
  parseSplitFilter,
  renderAgenticSummaryMd,
  evaluateAdaptiveReadiness,
  aggregateAdaptiveReadiness,
  evaluateAdaptiveOutcomeDelta,
  aggregateAdaptiveOutcomeDelta,
  buildAdaptiveOutcomeComparison,
  normalizeAgenticQuestionFixture,
}
