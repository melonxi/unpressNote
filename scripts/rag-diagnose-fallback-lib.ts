const DEFAULT_CANDIDATES_PATH = 'docs/rag/eval/fallback-question-candidates.json'
const DEFAULT_DIAGNOSIS_JSON_PATH = 'docs/rag/eval/latest-fallback-diagnosis.json'
const DEFAULT_BASELINE_ADDITIONS_PATH = 'docs/rag/eval/fallback-baseline-additions.json'
const DEFAULT_CAPABILITY_REPORT_PATH = 'docs/rag/eval/adaptive-fallback-capability-report.md'

type UnknownRecord = Record<string, unknown>
type FallbackClassification =
  | 'enough'
  | 'system_recovered_query_mismatch'
  | 'query_mismatch_capability_gap'
  | 'system_recovered_ranking_uncertain'
  | 'ranking_uncertain_capability_gap'
  | 'retrieval_recall_gap'

interface CoverageValues {
  cov_initial: number
  cov_initial_pool: number
  cov_second_oracle: number
  cov_second_system: number
  cov_cross_system: number
}

export interface FallbackCandidate {
  id: string
  question: string
  expectedNoteIds: string[]
  expectedAnswerPoints: string[]
  intendedKind?: string
  oracleExpandedQueries?: string[]
  category?: string
  baselineId?: string
  expectedChunkIds?: string[]
  mustCite?: boolean
  evalSplit?: string
  evalObjectives?: string[]
}

export interface FallbackDiagnosis extends CoverageValues {
  id?: string
  question?: string
  classification: string
}

export interface FallbackConfig {
  vectorStoreDirectory: string
  candidatesPath: string
  diagnosisJsonPath: string
  baselineAdditionsPath: string
  capabilityReportPath: string
  threshold: number
  k: number
  poolN: number
  chat: {
    profileType: string
    baseUrl: string | undefined
    apiKey: string | undefined
    model: string
  }
}

interface BaselineQuestion {
  id: string
  question: string
  expectedNoteIds: string[]
  expectedChunkIds: string[]
  mustCite: boolean
  expectedAnswerPoints: string[]
  category: string | undefined
  evalSplit: string
  evalObjectives: string[]
  adaptiveExpectation: {
    initialLabel: 'query_mismatch' | 'ranking_uncertain' | null
    fallbackAction: 'second-search' | 'cross-rerank' | 'none'
    finalLabel: 'enough'
    shouldAnswerFromNotes: boolean
    rationale: string
  }
  answerJudge: {
    requiredAssertions: string[]
    forbiddenAssertions: string[]
    citationSupport: 'required'
  }
}

interface FallbackCandidateValidation extends FallbackCandidate {
  intendedKind: 'query_mismatch' | 'ranking_uncertain'
  oracleExpandedQueries: string[]
  category: 'C' | 'F'
}

interface PointCoverage {
  score: number | null
  found: string[]
  missing: string[]
}

type Environment = NodeJS.ProcessEnv | Record<string, string | undefined>

const SELECTED_CLASSIFICATIONS = new Set<FallbackClassification>([
  'system_recovered_query_mismatch',
  'system_recovered_ranking_uncertain',
])
const ALLOWED_INTENDED_KINDS = new Set(['query_mismatch', 'ranking_uncertain'])
const ALLOWED_CATEGORIES = new Set(['C', 'F'])

function isPlainObject(value: unknown): value is UnknownRecord {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function stringField(value: UnknownRecord, fields: string[]): string {
  for (const field of fields) {
    const candidate = value[field]
    if (typeof candidate === 'string') return candidate
  }
  return ''
}

export function normalizeForCoverage(value: unknown): string {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase()
}

function evidenceToText(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map((item) => (isPlainObject(item) ? stringField(item, ['pageContent', 'content', 'text']) : '')).join('\n')
  }
  return String(value || '')
}

export function computePointCoverage(answerPoints: unknown, evidenceText: unknown): PointCoverage {
  const points = Array.isArray(answerPoints)
    ? answerPoints.filter((point): point is string => typeof point === 'string' && Boolean(point.trim()))
    : []
  const normalizedEvidence = normalizeForCoverage(evidenceToText(evidenceText))
  const found: string[] = []
  const missing: string[] = []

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

function finiteCoverage(covs: CoverageValues, field: keyof CoverageValues): number {
  const value = covs[field]
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${field} must be a finite number from 0 to 1`)
  }
  return value
}

function parseThreshold(value = '1'): number {
  const threshold = Number(value)
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1) {
    throw new Error('AIDOC_RAG_FALLBACK_THRESHOLD must be a finite number from 0 exclusive to 1 inclusive')
  }
  return threshold
}

export function classifyFallback(covs: CoverageValues, opts: { threshold?: number | string } = {}): FallbackClassification {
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

function validateStringArray(value: unknown, message: string): asserts value is string[] {
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => typeof item !== 'string' || !item.trim())) {
    throw new Error(message)
  }
}

function validateFallbackCandidate(candidate: unknown, index: number): asserts candidate is FallbackCandidateValidation {
  const prefix = `Fallback candidate at index ${index}`
  if (!isPlainObject(candidate)) throw new Error(`${prefix} must be an object`)
  if (typeof candidate.id !== 'string' || !candidate.id.trim()) throw new Error(`${prefix} must have string id`)
  if (typeof candidate.intendedKind !== 'string' || !ALLOWED_INTENDED_KINDS.has(candidate.intendedKind)) {
    throw new Error(`${prefix} intendedKind must be query_mismatch or ranking_uncertain`)
  }
  if (typeof candidate.question !== 'string' || !candidate.question.trim()) {
    throw new Error(`${prefix} must have string question`)
  }
  validateStringArray(candidate.oracleExpandedQueries, `${prefix} oracleExpandedQueries must be a non-empty string array`)
  validateStringArray(candidate.expectedNoteIds, `${prefix} expectedNoteIds must be a non-empty string array`)
  validateStringArray(candidate.expectedAnswerPoints, `${prefix} expectedAnswerPoints must be a non-empty string array`)
  if (typeof candidate.category !== 'string' || !ALLOWED_CATEGORIES.has(candidate.category)) {
    throw new Error(`${prefix} category must be C or F`)
  }
}

export function validateFallbackCandidates(candidates: unknown): asserts candidates is FallbackCandidateValidation[] {
  if (!Array.isArray(candidates)) throw new Error('fallback candidates fixture must be an array')
  const ids = new Set<string>()
  candidates.forEach((candidate, index) => {
    validateFallbackCandidate(candidate, index)
    if (ids.has(candidate.id)) throw new Error(`duplicate fallback candidate id ${candidate.id}`)
    ids.add(candidate.id)
  })
}

export function validateAnswerPointsExist(
  candidates: Array<Pick<FallbackCandidate, 'id' | 'expectedNoteIds' | 'expectedAnswerPoints'>>,
  rowsByNoteId: Map<string, string[]>,
): Array<{ id: string; noteIds: string[]; missingAnswerPoints: string[] }> {
  const failures: Array<{ id: string; noteIds: string[]; missingAnswerPoints: string[] }> = []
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

export function rowsToNoteIdMap(rows: unknown): Map<string, string[]> {
  const byNoteId = new Map<string, string[]>()
  for (const row of (Array.isArray(rows) ? rows : [])) {
    if (!isPlainObject(row)) continue
    const metadata = isPlainObject(row.metadata) ? row.metadata : {}
    const noteId = stringField(row, ['noteId', 'noteid']) || stringField(metadata, ['noteId', 'noteid'])
    if (!noteId) continue
    const text = stringField(row, ['text', 'pageContent', 'content'])
    const list = byNoteId.get(noteId) || []
    list.push(text)
    byNoteId.set(noteId, list)
  }
  return byNoteId
}

function parsePositiveInt(env: Environment, key: string, fallback: string): number {
  const value = Number(env[key] || fallback)
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${key} must be a positive integer`)
  return value
}

export function resolveFallbackConfig(env: Environment = process.env, { maxPoolN = 20 }: { maxPoolN?: number } = {}): FallbackConfig {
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

function formatCov(value: number): string {
  return Number(value).toFixed(2)
}

function initialLabelFor(classification: string): 'query_mismatch' | 'ranking_uncertain' | null {
  if (classification === 'system_recovered_query_mismatch') return 'query_mismatch'
  if (classification === 'system_recovered_ranking_uncertain') return 'ranking_uncertain'
  return null
}

function fallbackActionFor(classification: string): 'second-search' | 'cross-rerank' | 'none' {
  if (classification === 'system_recovered_query_mismatch') return 'second-search'
  if (classification === 'system_recovered_ranking_uncertain') return 'cross-rerank'
  return 'none'
}

export function buildBaselineQuestion(
  candidate: FallbackCandidate,
  diagnosis: FallbackDiagnosis,
  opts: { id?: string } = {},
): BaselineQuestion | null {
  if (!SELECTED_CLASSIFICATIONS.has(diagnosis.classification as FallbackClassification)) return null
  const initialLabel = initialLabelFor(diagnosis.classification)
  return {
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
}

function rowLine(item: FallbackDiagnosis): string {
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

function renderTable(title: string, rows: FallbackDiagnosis[]): string[] {
  const lines = [
    `## ${title}`,
    `## ${title}`,
    '',
    '| id | classification | initial | pool | oracle second | system second | system cross | question |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |',
  ]
  for (const row of rows) lines.push(`| ${rowLine(row)} |`)
  lines.push('')
  return lines
}

export function renderCapabilityReport({
  generatedAt,
  threshold,
  poolN,
  diagnostics,
}: {
  generatedAt: string
  threshold: number
  poolN: number
  diagnostics: FallbackDiagnosis[]
}): string {
  const selected = diagnostics.filter((item) => SELECTED_CLASSIFICATIONS.has(item.classification as FallbackClassification))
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

export { SELECTED_CLASSIFICATIONS }
