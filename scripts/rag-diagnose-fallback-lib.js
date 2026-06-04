const DEFAULT_CANDIDATES_PATH = 'docs/rag/eval/fallback-question-candidates.json'
const DEFAULT_DIAGNOSIS_JSON_PATH = 'docs/rag/eval/latest-fallback-diagnosis.json'
const DEFAULT_BASELINE_ADDITIONS_PATH = 'docs/rag/eval/fallback-baseline-additions.json'
const DEFAULT_CAPABILITY_REPORT_PATH = 'docs/rag/eval/adaptive-fallback-capability-report.md'

const SELECTED_CLASSIFICATIONS = new Set([
  'system_recovered_query_mismatch',
  'system_recovered_ranking_uncertain',
])
const ALLOWED_INTENDED_KINDS = new Set(['query_mismatch', 'ranking_uncertain'])
const ALLOWED_CATEGORIES = new Set(['C', 'F'])

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function normalizeForCoverage(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase()
}

function evidenceToText(value) {
  if (Array.isArray(value)) {
    return value.map((item) => item?.pageContent || item?.content || item?.text || '').join('\n')
  }
  return String(value || '')
}

function computePointCoverage(answerPoints, evidenceText) {
  const points = Array.isArray(answerPoints)
    ? answerPoints.filter((point) => typeof point === 'string' && point.trim())
    : []
  const normalizedEvidence = normalizeForCoverage(evidenceToText(evidenceText))
  const found = []
  const missing = []

  for (const point of points) {
    if (normalizedEvidence.includes(normalizeForCoverage(point))) found.push(point)
    else missing.push(point)
  }

  return {
    score: points.length === 0 ? null : found.length / points.length,
    found,
    missing,
  }
}

function finiteCoverage(covs, field) {
  const value = covs?.[field]
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${field} must be a finite number from 0 to 1`)
  }
  return value
}

function parseThreshold(value = '1') {
  const threshold = Number(value)
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1) {
    throw new Error('AIDOC_RAG_FALLBACK_THRESHOLD must be a finite number from 0 exclusive to 1 inclusive')
  }
  return threshold
}

function classifyFallback(covs, opts = {}) {
  const threshold = opts.threshold == null ? 1 : parseThreshold(String(opts.threshold))
  const initial = finiteCoverage(covs, 'cov_initial')
  const initialPool = finiteCoverage(covs, 'cov_initial_pool')
  const secondOracle = finiteCoverage(covs, 'cov_second_oracle')
  const secondSystem = finiteCoverage(covs, 'cov_second_system')
  const crossSystem = finiteCoverage(covs, 'cov_cross_system')

  if (initial >= threshold) return 'enough'
  if (secondOracle >= threshold) {
    return secondSystem >= threshold
      ? 'system_recovered_query_mismatch'
      : 'query_mismatch_capability_gap'
  }
  if (initialPool >= threshold) {
    return crossSystem >= threshold
      ? 'system_recovered_ranking_uncertain'
      : 'ranking_uncertain_capability_gap'
  }
  return 'retrieval_recall_gap'
}

function validateStringArray(value, message) {
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => typeof item !== 'string' || !item.trim())) {
    throw new Error(message)
  }
}

function validateFallbackCandidate(candidate, index) {
  const prefix = `Fallback candidate at index ${index}`
  if (!isPlainObject(candidate)) throw new Error(`${prefix} must be an object`)
  if (typeof candidate.id !== 'string' || !candidate.id.trim()) throw new Error(`${prefix} must have string id`)
  if (!ALLOWED_INTENDED_KINDS.has(candidate.intendedKind)) {
    throw new Error(`${prefix} intendedKind must be query_mismatch or ranking_uncertain`)
  }
  if (typeof candidate.question !== 'string' || !candidate.question.trim()) {
    throw new Error(`${prefix} must have string question`)
  }
  validateStringArray(candidate.oracleExpandedQueries, `${prefix} oracleExpandedQueries must be a non-empty string array`)
  validateStringArray(candidate.expectedNoteIds, `${prefix} expectedNoteIds must be a non-empty string array`)
  validateStringArray(candidate.expectedAnswerPoints, `${prefix} expectedAnswerPoints must be a non-empty string array`)
  if (!ALLOWED_CATEGORIES.has(candidate.category)) throw new Error(`${prefix} category must be C or F`)
}

function validateFallbackCandidates(candidates) {
  if (!Array.isArray(candidates)) throw new Error('fallback candidates fixture must be an array')
  const ids = new Set()
  candidates.forEach((candidate, index) => {
    validateFallbackCandidate(candidate, index)
    if (ids.has(candidate.id)) throw new Error(`duplicate fallback candidate id ${candidate.id}`)
    ids.add(candidate.id)
  })
}

function validateAnswerPointsExist(candidates, rowsByNoteId) {
  const failures = []
  for (const candidate of candidates) {
    const noteTexts = candidate.expectedNoteIds.flatMap((noteId) => rowsByNoteId.get(noteId) || [])
    const joined = noteTexts.join('\n')
    const missingAnswerPoints = candidate.expectedAnswerPoints
      .filter((point) => !normalizeForCoverage(joined).includes(normalizeForCoverage(point)))
    if (missingAnswerPoints.length > 0) {
      failures.push({
        id: candidate.id,
        noteIds: [...candidate.expectedNoteIds],
        missingAnswerPoints,
      })
    }
  }
  return failures
}

function rowsToNoteIdMap(rows) {
  const byNoteId = new Map()
  for (const row of (Array.isArray(rows) ? rows : [])) {
    const noteId = row?.noteId || row?.noteid || row?.metadata?.noteId || row?.metadata?.noteid
    if (!noteId) continue
    const text = row?.text || row?.pageContent || row?.content || ''
    const list = byNoteId.get(noteId) || []
    list.push(String(text))
    byNoteId.set(noteId, list)
  }
  return byNoteId
}

function parsePositiveInt(env, key, fallback) {
  const value = Number(env[key] || fallback)
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${key} must be a positive integer`)
  return value
}

function resolveFallbackConfig(env = process.env, { maxPoolN = 20 } = {}) {
  if (!env.AIDOC_RAG_VECTOR_STORE) {
    throw new Error('AIDOC_RAG_VECTOR_STORE is required for fallback diagnosis')
  }
  if (!env.AIDOC_AGENTIC_MODEL) {
    throw new Error('AIDOC_AGENTIC_MODEL is required to measure cov_second_system')
  }

  const k = parsePositiveInt(env, 'AIDOC_RAG_FALLBACK_K', '5')
  const poolN = parsePositiveInt(env, 'AIDOC_RAG_FALLBACK_POOL_N', '20')
  if (poolN <= k) throw new Error('AIDOC_RAG_FALLBACK_POOL_N must be greater than AIDOC_RAG_FALLBACK_K')
  if (poolN > maxPoolN) {
    throw new Error(`AIDOC_RAG_FALLBACK_POOL_N must be <= ${maxPoolN} (hybrid retriever overfetch cap); larger values would make cov_initial_pool report a pool the retriever never actually returns`)
  }

  return {
    vectorStoreDirectory: env.AIDOC_RAG_VECTOR_STORE,
    candidatesPath: env.AIDOC_RAG_FALLBACK_CANDIDATES || DEFAULT_CANDIDATES_PATH,
    diagnosisJsonPath: env.AIDOC_RAG_FALLBACK_DIAGNOSIS_JSON || DEFAULT_DIAGNOSIS_JSON_PATH,
    baselineAdditionsPath: env.AIDOC_RAG_FALLBACK_BASELINE_ADDITIONS || DEFAULT_BASELINE_ADDITIONS_PATH,
    capabilityReportPath: env.AIDOC_RAG_FALLBACK_CAPABILITY_REPORT || DEFAULT_CAPABILITY_REPORT_PATH,
    threshold: parseThreshold(env.AIDOC_RAG_FALLBACK_THRESHOLD || '1'),
    k,
    poolN,
    chat: {
      profileType: env.AIDOC_AGENTIC_PROFILE_TYPE || 'openaiCompatible',
      baseUrl: env.AIDOC_AGENTIC_BASE_URL,
      apiKey: env.AIDOC_AGENTIC_API_KEY,
      model: env.AIDOC_AGENTIC_MODEL,
    },
  }
}

function formatCov(value) {
  return Number(value).toFixed(2)
}

function initialLabelFor(classification) {
  if (classification === 'system_recovered_query_mismatch') return 'query_mismatch'
  if (classification === 'system_recovered_ranking_uncertain') return 'ranking_uncertain'
  return null
}

function fallbackActionFor(classification) {
  if (classification === 'system_recovered_query_mismatch') return 'second-search'
  if (classification === 'system_recovered_ranking_uncertain') return 'cross-rerank'
  return 'none'
}

function buildBaselineQuestion(candidate, diagnosis, opts = {}) {
  if (!SELECTED_CLASSIFICATIONS.has(diagnosis.classification)) return null
  const initialLabel = initialLabelFor(diagnosis.classification)
  const question = {
    id: opts.id || candidate.baselineId || candidate.id,
    question: candidate.question,
    expectedNoteIds: [...candidate.expectedNoteIds],
    expectedChunkIds: Array.isArray(candidate.expectedChunkIds) ? [...candidate.expectedChunkIds] : [],
    mustCite: candidate.mustCite !== false,
    expectedAnswerPoints: [...candidate.expectedAnswerPoints],
    category: candidate.category,
    evalSplit: candidate.evalSplit || 'holdout',
    evalObjectives: candidate.evalObjectives || [
      'retrieval-recall',
      'adaptive-readiness',
      'adaptive-outcome',
      'answer-quality',
      'citation-support',
    ],
    adaptiveExpectation: {
      initialLabel,
      fallbackAction: fallbackActionFor(diagnosis.classification),
      finalLabel: 'enough',
      shouldAnswerFromNotes: true,
      rationale: [
        `Empirical fallback fixture: cov_initial=${formatCov(diagnosis.cov_initial)}`,
        `cov_initial_pool=${formatCov(diagnosis.cov_initial_pool)}`,
        `cov_second_oracle=${formatCov(diagnosis.cov_second_oracle)}`,
        `cov_second_system=${formatCov(diagnosis.cov_second_system)}`,
        `cov_cross_system=${formatCov(diagnosis.cov_cross_system)}`,
      ].join('; '),
    },
    answerJudge: {
      requiredAssertions: [...candidate.expectedAnswerPoints],
      forbiddenAssertions: [],
      citationSupport: 'required',
    },
  }
  return question
}

function rowLine(item) {
  return [
    item.id,
    item.classification,
    formatCov(item.cov_initial),
    formatCov(item.cov_initial_pool),
    formatCov(item.cov_second_oracle),
    formatCov(item.cov_second_system),
    formatCov(item.cov_cross_system),
    item.question,
  ].join(' | ')
}

function renderTable(title, rows) {
  const lines = [
    `## ${title}`,
    '',
    '| id | classification | initial | pool | oracle second | system second | system cross | question |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |',
  ]
  for (const row of rows) lines.push(`| ${rowLine(row)} |`)
  lines.push('')
  return lines
}

function renderCapabilityReport({ generatedAt, threshold, poolN, diagnostics }) {
  const selected = diagnostics.filter((item) => SELECTED_CLASSIFICATIONS.has(item.classification))
  const queryGaps = diagnostics.filter((item) => item.classification === 'query_mismatch_capability_gap')
  const rankingGaps = diagnostics.filter((item) => item.classification === 'ranking_uncertain_capability_gap')
  const recallGaps = diagnostics.filter((item) => item.classification === 'retrieval_recall_gap')
  const enough = diagnostics.filter((item) => item.classification === 'enough')

  const lines = [
    '# Adaptive Fallback Capability Report',
    '',
    `Generated: ${generatedAt}`,
    `Threshold: ${formatCov(threshold)}`,
    `PoolN: ${poolN}`,
    '',
    ...renderTable('Selected system-recovered fallback questions', selected),
    ...renderTable('Query mismatch capability gaps', queryGaps),
    ...renderTable('Ranking capability gaps', rankingGaps),
    ...renderTable('Retrieval recall gaps', recallGaps),
    ...renderTable('Discarded enough candidates', enough),
  ]
  return `${lines.join('\n')}\n`
}

module.exports = {
  SELECTED_CLASSIFICATIONS,
  normalizeForCoverage,
  computePointCoverage,
  classifyFallback,
  validateFallbackCandidates,
  validateAnswerPointsExist,
  rowsToNoteIdMap,
  resolveFallbackConfig,
  buildBaselineQuestion,
  renderCapabilityReport,
}
