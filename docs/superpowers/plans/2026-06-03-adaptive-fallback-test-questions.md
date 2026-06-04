# Adaptive Fallback Test Questions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an empirical fallback-question diagnosis workflow that separates objective fallback question types from current system recovery ability, then best-effort appends only system-recovered fallback questions to `baseline-questions.json`.

**Architecture:** Diagnosis runs below the readiness gate. `query_mismatch` truth is established with oracle query terms (`oracleExpandedQueries`), while current second-search ability is measured separately through the real `standaloneQuery` + `expandQuery` path. `ranking_uncertain` truth requires the answer points to exist in the same initial candidate pool (`POOL_N=20`) before cross-encoder rerank; baseline additions are created only when the real system path reaches the threshold.

**Tech Stack:** Node.js CommonJS, `node:test` + `node:assert/strict`, existing LanceDB RAG retrieval modules, local bge-m3 embeddings through `scripts/eval-inference-helper.js`, existing chat generation profile env for system query expansion, Markdown/JSON eval artifacts.

---

## File Structure

- Create: `scripts/rag-diagnose-fallback-lib.js` — pure helpers for coverage, classification, candidate schema validation, answer-point preflight, config parsing, baseline rendering, and report rendering.
- Create: `scripts/rag-diagnose-fallback-lib.test.js` — deterministic tests for every classification branch and pure helper.
- Create: `docs/rag/eval/fallback-question-candidates.json` — draft candidate fixture with `oracleExpandedQueries`; oracle fields never get copied into baseline.
- Create: `scripts/rag-diagnose-fallback.js` — CLI that runs initial pool, oracle second-search, system second-search, same-pool cross-rerank, answer-point preflight, and artifact writing.
- Modify: `package.json` — add `eval:rag:fallback`.
- Modify after diagnosis: `docs/rag/eval/baseline-questions.json` — append only `system_recovered_query_mismatch` and `system_recovered_ranking_uncertain` additions.
- Create after diagnosis: `docs/rag/eval/latest-fallback-diagnosis.json` — full machine-readable diagnosis.
- Create after diagnosis: `docs/rag/eval/fallback-baseline-additions.json` — selected additions only.
- Create after diagnosis: `docs/rag/eval/adaptive-fallback-capability-report.md` — oracle/system gaps, ranking gaps, recall gaps, and discarded enough candidates.

---

## Task 1: Add Deterministic Diagnosis Library

**Files:**
- Create: `scripts/rag-diagnose-fallback-lib.js`
- Create: `scripts/rag-diagnose-fallback-lib.test.js`

- [ ] **Step 1: Write the failing tests**

Create `scripts/rag-diagnose-fallback-lib.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  classifyFallback,
  computePointCoverage,
  validateFallbackCandidates,
  validateAnswerPointsExist,
  resolveFallbackConfig,
  buildBaselineQuestion,
  renderCapabilityReport,
  rowsToNoteIdMap,
} = require('./rag-diagnose-fallback-lib')

test('classifyFallback discards initially complete evidence as enough', () => {
  assert.equal(classifyFallback({
    cov_initial: 1,
    cov_initial_pool: 1,
    cov_second_oracle: 1,
    cov_second_system: 1,
    cov_cross_system: 1,
  }), 'enough')
})

test('classifyFallback selects query_mismatch only when oracle and system both recover', () => {
  assert.equal(classifyFallback({
    cov_initial: 0.4,
    cov_initial_pool: 0.4,
    cov_second_oracle: 1,
    cov_second_system: 1,
    cov_cross_system: 0.4,
  }), 'system_recovered_query_mismatch')
})

test('classifyFallback reports query_mismatch capability gap when oracle recovers but system does not', () => {
  assert.equal(classifyFallback({
    cov_initial: 0.4,
    cov_initial_pool: 0.4,
    cov_second_oracle: 1,
    cov_second_system: 0.4,
    cov_cross_system: 0.4,
  }), 'query_mismatch_capability_gap')
})

test('classifyFallback selects ranking_uncertain only when pool contains answers and cross recovers', () => {
  assert.equal(classifyFallback({
    cov_initial: 0.4,
    cov_initial_pool: 1,
    cov_second_oracle: 0.4,
    cov_second_system: 0.4,
    cov_cross_system: 1,
  }), 'system_recovered_ranking_uncertain')
})

test('classifyFallback reports ranking capability gap when pool contains answers but cross does not recover', () => {
  assert.equal(classifyFallback({
    cov_initial: 0.4,
    cov_initial_pool: 1,
    cov_second_oracle: 0.4,
    cov_second_system: 0.4,
    cov_cross_system: 0.6,
  }), 'ranking_uncertain_capability_gap')
})

test('classifyFallback reports recall gap when initial pool does not contain answers', () => {
  assert.equal(classifyFallback({
    cov_initial: 0.4,
    cov_initial_pool: 0.4,
    cov_second_oracle: 0.4,
    cov_second_system: 0.4,
    cov_cross_system: 0.4,
  }), 'retrieval_recall_gap')
})

test('classifyFallback prefers query_mismatch when oracle second and cross both recover', () => {
  assert.equal(classifyFallback({
    cov_initial: 0.4,
    cov_initial_pool: 1,
    cov_second_oracle: 1,
    cov_second_system: 1,
    cov_cross_system: 1,
  }), 'system_recovered_query_mismatch')
})

test('classifyFallback uses threshold consistently for initial enough', () => {
  assert.equal(classifyFallback({
    cov_initial: 0.9,
    cov_initial_pool: 1,
    cov_second_oracle: 1,
    cov_second_system: 1,
    cov_cross_system: 1,
  }, { threshold: 0.8 }), 'enough')
})

test('computePointCoverage uses normalized substring matching', () => {
  const result = computePointCoverage(
    ['PointCov', 'expectedAnswerPoints', 'bge-m3'],
    'pointcov 来自 expectedanswerpoints；当前模型是 BGE-M3。',
  )

  assert.equal(result.score, 1)
  assert.deepEqual(result.found, ['PointCov', 'expectedAnswerPoints', 'bge-m3'])
  assert.deepEqual(result.missing, [])
})

test('validateFallbackCandidates requires oracleExpandedQueries and stable fields', () => {
  const candidate = {
    id: 'fallback-cand-qm-001',
    intendedKind: 'query_mismatch',
    question: '向量是多少维的？',
    oracleExpandedQueries: ['embeddingDim 是多少？'],
    expectedNoteIds: ['seed-rag-embedding-bge-m3'],
    expectedAnswerPoints: ['embeddingDim'],
    category: 'F',
  }

  assert.doesNotThrow(() => validateFallbackCandidates([candidate]))
  assert.throws(() => validateFallbackCandidates([{ ...candidate, oracleExpandedQueries: [] }]), /oracleExpandedQueries/)
  assert.throws(() => validateFallbackCandidates([{ ...candidate, expectedAnswerPoints: [] }]), /expectedAnswerPoints/)
})

test('validateAnswerPointsExist rejects candidates whose answer points are absent from expected notes', () => {
  const candidates = [{
    id: 'fallback-cand-qm-001',
    expectedNoteIds: ['n1'],
    expectedAnswerPoints: ['embeddingDim', 'index-profile.json'],
  }]
  const rowsByNoteId = new Map([
    ['n1', ['index-profile.json 会记录 embeddingDim。']],
  ])

  assert.deepEqual(validateAnswerPointsExist(candidates, rowsByNoteId), [])
  assert.deepEqual(validateAnswerPointsExist([{
    ...candidates[0],
    expectedAnswerPoints: ['missing-term'],
  }], rowsByNoteId), [{
    id: 'fallback-cand-qm-001',
    noteIds: ['n1'],
    missingAnswerPoints: ['missing-term'],
  }])
})

test('rowsToNoteIdMap groups chunk text by noteId across field-name variants', () => {
  const map = rowsToNoteIdMap([
    { noteId: 'n1', text: 'first' },
    { metadata: { noteid: 'n1' }, pageContent: 'second' },
    { noteId: 'n2', content: 'third' },
    { text: 'orphan with no note id' },
  ])

  assert.deepEqual(map.get('n1'), ['first', 'second'])
  assert.deepEqual(map.get('n2'), ['third'])
  assert.equal(map.size, 2)
})

test('resolveFallbackConfig applies pool and threshold defaults and requires chat model', () => {
  const config = resolveFallbackConfig({
    AIDOC_RAG_VECTOR_STORE: '/tmp/rag-store',
    AIDOC_AGENTIC_MODEL: 'deepseek-chat',
  })

  assert.equal(config.vectorStoreDirectory, '/tmp/rag-store')
  assert.equal(config.threshold, 1)
  assert.equal(config.k, 5)
  assert.equal(config.poolN, 20)
  assert.equal(config.chat.model, 'deepseek-chat')
})

test('resolveFallbackConfig rejects invalid numeric env', () => {
  assert.throws(() => resolveFallbackConfig({ AIDOC_AGENTIC_MODEL: 'm' }), /AIDOC_RAG_VECTOR_STORE/)
  assert.throws(() => resolveFallbackConfig({
    AIDOC_RAG_VECTOR_STORE: '/tmp/rag-store',
    AIDOC_AGENTIC_MODEL: 'm',
    AIDOC_RAG_FALLBACK_THRESHOLD: '1.5',
  }), /AIDOC_RAG_FALLBACK_THRESHOLD/)
  assert.throws(() => resolveFallbackConfig({
    AIDOC_RAG_VECTOR_STORE: '/tmp/rag-store',
    AIDOC_AGENTIC_MODEL: 'm',
    AIDOC_RAG_FALLBACK_POOL_N: '4',
  }), /AIDOC_RAG_FALLBACK_POOL_N/)
})

test('resolveFallbackConfig rejects poolN above the hybrid overfetch cap', () => {
  assert.throws(() => resolveFallbackConfig({
    AIDOC_RAG_VECTOR_STORE: '/tmp/rag-store',
    AIDOC_AGENTIC_MODEL: 'm',
    AIDOC_RAG_FALLBACK_POOL_N: '50',
  }), /must be <= 20/)

  assert.equal(resolveFallbackConfig({
    AIDOC_RAG_VECTOR_STORE: '/tmp/rag-store',
    AIDOC_AGENTIC_MODEL: 'm',
    AIDOC_RAG_FALLBACK_POOL_N: '12',
  }, { maxPoolN: 16 }).poolN, 12)
})

test('buildBaselineQuestion renders selected query_mismatch without oracle query leakage', () => {
  const candidate = {
    id: 'fallback-cand-qm-001',
    question: '向量是多少维的？',
    oracleExpandedQueries: ['embeddingDim 是多少？'],
    expectedNoteIds: ['seed-rag-embedding-bge-m3'],
    expectedAnswerPoints: ['embeddingDim'],
    category: 'F',
  }
  const diagnosis = {
    classification: 'system_recovered_query_mismatch',
    cov_initial: 0,
    cov_initial_pool: 0,
    cov_second_oracle: 1,
    cov_second_system: 1,
    cov_cross_system: 0,
  }

  const question = buildBaselineQuestion(candidate, diagnosis, { id: 'rag-092' })

  assert.equal(question.id, 'rag-092')
  assert.equal(question.adaptiveExpectation.initialLabel, 'query_mismatch')
  assert.equal(question.adaptiveExpectation.fallbackAction, 'second-search')
  assert.equal(question.expandedQueries, undefined)
  assert.match(question.adaptiveExpectation.rationale, /cov_second_oracle=1.00/)
  assert.match(question.adaptiveExpectation.rationale, /cov_second_system=1.00/)
  assert.deepEqual(question.answerJudge.requiredAssertions, ['embeddingDim'])
  assert.deepEqual(question.answerJudge.forbiddenAssertions, [])
  assert.equal(question.answerJudge.citationSupport, 'required')
})

test('buildBaselineQuestion returns null for capability gaps', () => {
  const question = buildBaselineQuestion({
    id: 'fallback-cand-qm-001',
    question: 'q',
    expectedNoteIds: ['n'],
    expectedAnswerPoints: ['p'],
    category: 'F',
    oracleExpandedQueries: ['p'],
  }, {
    classification: 'query_mismatch_capability_gap',
    cov_initial: 0,
    cov_initial_pool: 0,
    cov_second_oracle: 1,
    cov_second_system: 0,
    cov_cross_system: 0,
  })

  assert.equal(question, null)
})

test('renderCapabilityReport includes all non-selected buckets', () => {
  const markdown = renderCapabilityReport({
    generatedAt: '2026-06-04T00:00:00.000Z',
    threshold: 1,
    poolN: 20,
    diagnostics: [
      { id: 'a', question: 'qa', classification: 'system_recovered_query_mismatch', cov_initial: 0, cov_initial_pool: 0, cov_second_oracle: 1, cov_second_system: 1, cov_cross_system: 0 },
      { id: 'b', question: 'qb', classification: 'query_mismatch_capability_gap', cov_initial: 0, cov_initial_pool: 0, cov_second_oracle: 1, cov_second_system: 0, cov_cross_system: 0, missing_second_system: ['x'] },
      { id: 'c', question: 'qc', classification: 'ranking_uncertain_capability_gap', cov_initial: 0.25, cov_initial_pool: 1, cov_second_oracle: 0.25, cov_second_system: 0.25, cov_cross_system: 0.5 },
      { id: 'd', question: 'qd', classification: 'retrieval_recall_gap', cov_initial: 0, cov_initial_pool: 0, cov_second_oracle: 0, cov_second_system: 0, cov_cross_system: 0 },
    ],
  })

  assert.match(markdown, /Selected system-recovered fallback questions/)
  assert.match(markdown, /Query mismatch capability gaps/)
  assert.match(markdown, /Ranking capability gaps/)
  assert.match(markdown, /Retrieval recall gaps/)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test scripts/rag-diagnose-fallback-lib.test.js`

Expected: FAIL with `Cannot find module './rag-diagnose-fallback-lib'`.

- [ ] **Step 3: Implement the library**

Create `scripts/rag-diagnose-fallback-lib.js`:

```js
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test scripts/rag-diagnose-fallback-lib.test.js`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/rag-diagnose-fallback-lib.js scripts/rag-diagnose-fallback-lib.test.js
git commit -m "test: add empirical fallback diagnosis helpers"
```

---

## Task 2: Add Oracle Candidate Fixture

**Files:**
- Create: `docs/rag/eval/fallback-question-candidates.json`

- [ ] **Step 1: Create the candidate fixture**

Create `docs/rag/eval/fallback-question-candidates.json`:

```json
[
  {
    "id": "fallback-cand-qm-001",
    "intendedKind": "query_mismatch",
    "question": "向量那块默认是多少维来着？",
    "oracleExpandedQueries": ["bge-m3 默认 embedding 维度是多少？", "embeddingDim 向量维度"],
    "expectedNoteIds": ["seed-rag-embedding-bge-m3", "seed-rag-lancedb-index-profile"],
    "expectedAnswerPoints": ["bge-m3", "embeddingDim"],
    "category": "F",
    "evalSplit": "holdout"
  },
  {
    "id": "fallback-cand-qm-002",
    "intendedKind": "query_mismatch",
    "question": "别拿旧库凑数这事，系统靠哪几个字段发现？",
    "oracleExpandedQueries": ["index-profile.json 校验 embeddingModel embeddingDim", "embedding 配置漂移拒绝复用旧索引"],
    "expectedNoteIds": ["seed-rag-lancedb-index-profile"],
    "expectedAnswerPoints": ["index-profile.json", "embeddingModel", "embeddingDim"],
    "category": "F",
    "evalSplit": "holdout"
  },
  {
    "id": "fallback-cand-qm-003",
    "intendedKind": "query_mismatch",
    "question": "那张向量表到底叫啥，里面记了哪些定位信息？",
    "oracleExpandedQueries": ["rag_vectors 保存 noteid chunkid", "LanceDB RAG 表 rag_vectors 字段"],
    "expectedNoteIds": ["seed-rag-lancedb-index-profile"],
    "expectedAnswerPoints": ["rag_vectors", "noteid", "chunkid"],
    "category": "F",
    "evalSplit": "holdout"
  },
  {
    "id": "fallback-cand-qm-004",
    "intendedKind": "query_mismatch",
    "question": "代码词和配置词不想被语义搜索漏掉，靠哪一路补？",
    "oracleExpandedQueries": ["keyword retriever 处理表名 模型名 配置项", "RRF 合并 vector retriever 和 keyword retriever"],
    "expectedNoteIds": ["seed-rag-hybrid-rrf"],
    "expectedAnswerPoints": ["keyword retriever", "配置项", "RRF"],
    "category": "F",
    "evalSplit": "holdout"
  },
  {
    "id": "fallback-cand-qm-005",
    "intendedKind": "query_mismatch",
    "question": "答案要能点回原文这件事，设计里是哪几个标识兜住？",
    "oracleExpandedQueries": ["citation noteId chunkId 回指 核验", "答案引用 noteId chunkId"],
    "expectedNoteIds": ["seed-rag-citation-next"],
    "expectedAnswerPoints": ["noteId", "chunkId", "核验"],
    "category": "F",
    "evalSplit": "holdout"
  },
  {
    "id": "fallback-cand-qm-006",
    "intendedKind": "query_mismatch",
    "question": "没改过的内容不要重复算，这个是用什么判断的？",
    "oracleExpandedQueries": ["contentHash 判断 chunk 是否变化", "Cached chunks 避免重复计算 embedding"],
    "expectedNoteIds": ["seed-rag-cache-ui-next"],
    "expectedAnswerPoints": ["contentHash", "Cached chunks"],
    "category": "F",
    "evalSplit": "holdout"
  },
  {
    "id": "fallback-cand-qm-007",
    "intendedKind": "query_mismatch",
    "question": "找小片段、讲大上下文，这句话在那篇里具体怎么拆工？",
    "oracleExpandedQueries": ["small-to-big 小 chunk 负责找准 大上下文负责讲全", "邻块回填 大上下文"],
    "expectedNoteIds": ["seed-rag-parent-child-context"],
    "expectedAnswerPoints": ["小 chunk 负责找准", "大上下文负责讲全", "邻块"],
    "category": "F",
    "evalSplit": "holdout"
  },
  {
    "id": "fallback-cand-qm-008",
    "intendedKind": "query_mismatch",
    "question": "看检索有没有真的够答，除了命中来源还看哪个点覆盖数？",
    "oracleExpandedQueries": ["PointCov expectedAnswerPoints answer readiness", "答案要点覆盖 expectedAnswerPoints"],
    "expectedNoteIds": ["seed-rag-golden-questions"],
    "expectedAnswerPoints": ["PointCov", "expectedAnswerPoints"],
    "category": "F",
    "evalSplit": "holdout"
  },
  {
    "id": "fallback-cand-rank-001",
    "intendedKind": "ranking_uncertain",
    "question": "如果一段回答既要说明答案可信，又要说明评估指标可信，citation 和 golden set 各自给什么证据？",
    "oracleExpandedQueries": ["citation noteId chunkId", "golden questions PointCov expectedAnswerPoints"],
    "expectedNoteIds": ["seed-rag-citation-next", "seed-rag-golden-questions"],
    "expectedAnswerPoints": ["noteId", "chunkId", "PointCov", "expectedAnswerPoints"],
    "category": "C",
    "evalSplit": "holdout"
  },
  {
    "id": "fallback-cand-rank-002",
    "intendedKind": "ranking_uncertain",
    "question": "要同时讲向量模型配置、索引防漂移、以及配置词检索，哪几条证据容易被排错顺序？",
    "oracleExpandedQueries": ["bge-m3 embedding 配置", "index-profile.json embeddingModel embeddingDim", "keyword retriever RRF 配置项"],
    "expectedNoteIds": ["seed-rag-embedding-bge-m3", "seed-rag-lancedb-index-profile", "seed-rag-hybrid-rrf"],
    "expectedAnswerPoints": ["bge-m3", "index-profile.json", "embeddingDim", "keyword retriever"],
    "category": "C",
    "evalSplit": "holdout"
  },
  {
    "id": "fallback-cand-rank-003",
    "intendedKind": "ranking_uncertain",
    "question": "把重建为什么发生和用户怎么知道没卡住放一起讲，需要哪两类证据？",
    "oracleExpandedQueries": ["embeddingModel embeddingDim ragVectorStore 重建", "索引状态 进度 重建按钮"],
    "expectedNoteIds": ["seed-rag-lancedb-index-profile", "seed-rag-cache-ui-next"],
    "expectedAnswerPoints": ["embeddingModel", "embeddingDim", "索引状态", "重建按钮"],
    "category": "C",
    "evalSplit": "holdout"
  },
  {
    "id": "fallback-cand-rank-004",
    "intendedKind": "ranking_uncertain",
    "question": "检索先找准、生成再讲全，这个端到端说法分别落在 hybrid 和 small-to-big 的哪些机制？",
    "oracleExpandedQueries": ["vector retriever keyword retriever RRF", "small-to-big 小 chunk 负责找准 大上下文负责讲全"],
    "expectedNoteIds": ["seed-rag-hybrid-rrf", "seed-rag-parent-child-context"],
    "expectedAnswerPoints": ["vector retriever", "keyword retriever", "RRF", "大上下文负责讲全"],
    "category": "C",
    "evalSplit": "holdout"
  },
  {
    "id": "fallback-cand-rank-005",
    "intendedKind": "ranking_uncertain",
    "question": "如果问“证据覆盖不全时怎么办”，PointCov 和邻块回填分别说明哪一半？",
    "oracleExpandedQueries": ["PointCov expectedAnswerPoints", "small-to-big 邻块回填 大上下文负责讲全"],
    "expectedNoteIds": ["seed-rag-golden-questions", "seed-rag-parent-child-context"],
    "expectedAnswerPoints": ["PointCov", "expectedAnswerPoints", "邻块回填", "大上下文负责讲全"],
    "category": "C",
    "evalSplit": "holdout"
  },
  {
    "id": "fallback-cand-rank-006",
    "intendedKind": "ranking_uncertain",
    "question": "既要解释引用能核验，又要解释索引不会漂移，这两条可信度证据分别是什么？",
    "oracleExpandedQueries": ["citation noteId chunkId 核验", "index-profile.json embeddingModel embeddingDim"],
    "expectedNoteIds": ["seed-rag-citation-next", "seed-rag-lancedb-index-profile"],
    "expectedAnswerPoints": ["noteId", "chunkId", "index-profile.json", "embeddingModel"],
    "category": "C",
    "evalSplit": "holdout"
  }
]
```

- [ ] **Step 2: Validate candidate schema**

Run:

```bash
node - <<'NODE'
const fs = require('node:fs')
const { validateFallbackCandidates } = require('./scripts/rag-diagnose-fallback-lib')
const candidates = JSON.parse(fs.readFileSync('docs/rag/eval/fallback-question-candidates.json', 'utf8'))
validateFallbackCandidates(candidates)
console.log(`fallback candidates: ${candidates.length}`)
NODE
```

Expected: prints `fallback candidates: 14`.

- [ ] **Step 3: Preflight answer points against the notes (cheap, no embedding load)**

This runs before the expensive Task 4 diagnosis so unfit candidates fail in seconds (just reading the table + substring match), instead of only after the embedding model loads. Reuses the same `rowsToNoteIdMap` + `validateAnswerPointsExist` the CLI uses, so preflight and diagnosis agree.

Run:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
node - <<'NODE'
const fs = require('node:fs')
const { configureQuietNativeLogging } = require('./scripts/rag-eval-native-logging')
configureQuietNativeLogging(process.env)
const lancedb = require('@lancedb/lancedb')
const { RAG_TABLE_NAME } = require('./electron/embedding/ragVectorIndex')
const { rowsToNoteIdMap, validateAnswerPointsExist } = require('./scripts/rag-diagnose-fallback-lib')

;(async () => {
  const dir = process.env.AIDOC_RAG_VECTOR_STORE
  if (!dir) throw new Error('AIDOC_RAG_VECTOR_STORE is required')
  const db = await lancedb.connect(dir)
  const table = await db.openTable(RAG_TABLE_NAME)
  const count = await table.countRows()
  const rows = count > 0 ? await table.query().limit(count).toArray() : []
  const candidates = JSON.parse(fs.readFileSync('docs/rag/eval/fallback-question-candidates.json', 'utf8'))
  const failures = validateAnswerPointsExist(candidates, rowsToNoteIdMap(rows))
  if (failures.length > 0) {
    console.error(`answer point preflight failures:\n${JSON.stringify(failures, null, 2)}`)
    process.exit(1)
  }
  console.log(`answer point preflight OK for ${candidates.length} candidates`)
})().catch((error) => { console.error(error.message); process.exit(1) })
NODE
```

Expected: prints `answer point preflight OK for 14 candidates`. If it lists failures, rewrite those candidates' `expectedAnswerPoints` to stable terms that appear verbatim in the listed notes (spec decision 2) and re-run before committing.

- [ ] **Step 4: Commit**

```bash
git add docs/rag/eval/fallback-question-candidates.json
git commit -m "test: add oracle fallback question candidates"
```

---

## Task 3: Add Retrieval-Layer Diagnosis CLI

**Files:**
- Create: `scripts/rag-diagnose-fallback.js`
- Modify: `package.json`

- [ ] **Step 1: Create the CLI**

Create `scripts/rag-diagnose-fallback.js`:

```js
#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')

const { configureQuietNativeLogging } = require('./rag-eval-native-logging')
configureQuietNativeLogging(process.env)

const lancedb = require('@lancedb/lancedb')

const { createShutdownGuard } = require('./eval-shutdown-guard')
const { setupEvalInferenceClient } = require('./eval-inference-helper')
const { RAG_TABLE_NAME } = require('../electron/embedding/ragVectorIndex')
const { assertEvalProfileMatchesIndex } = require('./rag-eval-retrieval-lib')
const { buildKeywordIndex } = require('../electron/rag/retrieval/keywordRetriever')
const { retrieveHybridCandidates, HYBRID_OVERFETCH } = require('../electron/rag/retrieval/hybridRetriever')
const { retrieveMultiQuery } = require('../electron/rag/retrieval/multiQueryRetriever')
const { rerankCandidates } = require('../electron/rag/retrieval/reranker')
const { createHeuristicStrategy } = require('../electron/rag/retrieval/rerankStrategy')
const { createCrossEncoderStrategy } = require('../electron/rag/retrieval/crossEncoderReranker')
const { createCrossEncoderScoreFn } = require('../electron/rag/retrieval/crossEncoderModel')
const { generateChatCompletion } = require('../electron/aiGeneration/generationClient')
const { buildChatProfile } = require('./rag-eval-agentic')

const {
  classifyFallback,
  computePointCoverage,
  validateFallbackCandidates,
  validateAnswerPointsExist,
  resolveFallbackConfig,
  buildBaselineQuestion,
  renderCapabilityReport,
  rowsToNoteIdMap,
} = require('./rag-diagnose-fallback-lib')

const shutdownGuard = createShutdownGuard()

function resolvePath(filePath) {
  return path.isAbsolute(filePath) ? filePath : path.join(process.cwd(), filePath)
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(resolvePath(filePath), 'utf8'))
}

function ensureParent(filePath) {
  const absolute = resolvePath(filePath)
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  return absolute
}

function writeJson(filePath, value) {
  const absolute = ensureParent(filePath)
  fs.writeFileSync(absolute, `${JSON.stringify(value, null, 2)}\n`)
  return absolute
}

function writeText(filePath, value) {
  const absolute = ensureParent(filePath)
  fs.writeFileSync(absolute, value)
  return absolute
}

function candidateText(candidates) {
  return candidates.map((candidate) => candidate?.pageContent || '').join('\n')
}

function coverageFor(candidate, candidates) {
  return computePointCoverage(candidate.expectedAnswerPoints, candidateText(candidates))
}

function summarizeCandidates(candidates, limit) {
  return candidates.slice(0, limit).map((candidate, index) => ({
    rank: index + 1,
    noteId: candidate.metadata?.noteId || candidate.metadata?.noteid || null,
    chunkId: candidate.metadata?.chunkId || candidate.metadata?.chunkid || null,
    rerankScore: candidate.rerank?.score ?? null,
    rrfScore: candidate.rrfScore ?? null,
    preview: String(candidate.pageContent || '').replace(/\s+/g, ' ').trim().slice(0, 180),
  }))
}

async function loadQueryDeps() {
  const standaloneMod = await import('../src/rag/query/standalone.js')
  const expandMod = await import('../src/rag/query/expand.js')
  return {
    standaloneQuery: standaloneMod.standaloneQuery,
    expandQuery: expandMod.expandQuery,
  }
}

async function buildRowsByNoteId(table) {
  const count = await table.countRows()
  const rows = count > 0 ? await table.query().limit(count).toArray() : []
  return rowsToNoteIdMap(rows)
}

async function systemQueriesFor(candidate, { deps, chatProfile }) {
  const generate = async ({ messages }) => {
    const result = await generateChatCompletion({ profile: chatProfile, messages })
    return { text: result.text || '' }
  }

  let rewritten = candidate.question
  const standalone = await deps.standaloneQuery({
    question: candidate.question,
    history: candidate.dialogHistory || [],
    generate,
  })
  if (standalone?.rewritten) rewritten = standalone.rewritten.trim() || rewritten

  const expansion = await deps.expandQuery({ question: rewritten, generate })
  const queries = Array.isArray(expansion?.queries) && expansion.queries.length > 0
    ? expansion.queries
    : [rewritten]

  return {
    rewrittenQuery: rewritten,
    queries,
    rewriteError: standalone?.error || null,
    expandError: expansion?.error || null,
  }
}

async function initialPoolFor(candidate, { config, table, embeddings, keywordIndex }) {
  const result = await retrieveHybridCandidates({
    query: candidate.question,
    k: config.poolN,
    noteId: null,
    table,
    embeddings,
    keywordIndex,
    questionId: candidate.id,
    rerank: false,
  })
  const heuristicTopK = rerankCandidates({
    query: candidate.question,
    candidates: result.candidates,
    k: config.k,
  })
  return {
    pool: result.candidates,
    heuristicTopK,
    trace: result.trace,
  }
}

async function runHeuristicQuerySet(candidate, queries, { config, table, embeddings, keywordIndex }) {
  const result = await retrieveMultiQuery({
    queries,
    k: config.k,
    noteId: null,
    table,
    embeddings,
    keywordIndex,
    questionId: candidate.id,
    rerankStrategy: createHeuristicStrategy(),
  })
  return result.candidates
}

async function diagnoseCandidate(candidate, deps) {
  const initial = await initialPoolFor(candidate, deps)
  const system = await systemQueriesFor(candidate, {
    deps: deps.queryDeps,
    chatProfile: deps.chatProfile,
  })
  const oracleCandidates = await runHeuristicQuerySet(
    candidate,
    [candidate.question, ...candidate.oracleExpandedQueries],
    deps,
  )
  const systemCandidates = await runHeuristicQuerySet(candidate, system.queries, deps)
  const crossCandidates = await deps.crossEncoderStrategy.rerank({
    query: candidate.question,
    candidates: initial.pool,
    k: deps.config.k,
  })

  const covInitial = coverageFor(candidate, initial.heuristicTopK)
  const covInitialPool = coverageFor(candidate, initial.pool)
  const covSecondOracle = coverageFor(candidate, oracleCandidates)
  const covSecondSystem = coverageFor(candidate, systemCandidates)
  const covCrossSystem = coverageFor(candidate, crossCandidates)

  const covs = {
    cov_initial: covInitial.score,
    cov_initial_pool: covInitialPool.score,
    cov_second_oracle: covSecondOracle.score,
    cov_second_system: covSecondSystem.score,
    cov_cross_system: covCrossSystem.score,
  }
  const classification = classifyFallback(covs, { threshold: deps.config.threshold })

  return {
    id: candidate.id,
    intendedKind: candidate.intendedKind,
    question: candidate.question,
    expectedNoteIds: candidate.expectedNoteIds,
    expectedAnswerPoints: candidate.expectedAnswerPoints,
    oracleExpandedQueries: candidate.oracleExpandedQueries,
    systemQueries: system.queries,
    rewrittenQuery: system.rewrittenQuery,
    rewriteError: system.rewriteError,
    expandError: system.expandError,
    classification,
    ...covs,
    found_initial: covInitial.found,
    found_initial_pool: covInitialPool.found,
    found_second_oracle: covSecondOracle.found,
    found_second_system: covSecondSystem.found,
    found_cross_system: covCrossSystem.found,
    missing_initial: covInitial.missing,
    missing_initial_pool: covInitialPool.missing,
    missing_second_oracle: covSecondOracle.missing,
    missing_second_system: covSecondSystem.missing,
    missing_cross_system: covCrossSystem.missing,
    top_initial: summarizeCandidates(initial.heuristicTopK, deps.config.k),
    top_initial_pool: summarizeCandidates(initial.pool, deps.config.poolN),
    top_second_oracle: summarizeCandidates(oracleCandidates, deps.config.k),
    top_second_system: summarizeCandidates(systemCandidates, deps.config.k),
    top_cross_system: summarizeCandidates(crossCandidates, deps.config.k),
  }
}

function countByClassification(diagnostics, classification) {
  return diagnostics.filter((item) => item.classification === classification).length
}

async function main() {
  const config = resolveFallbackConfig(process.env, { maxPoolN: HYBRID_OVERFETCH })
  const candidates = readJson(config.candidatesPath)
  validateFallbackCandidates(candidates)

  const { embeddings, shutdown, manifest } = await setupEvalInferenceClient()
  shutdownGuard.setShutdown(shutdown)

  const embedding = {
    interfaceType: 'transformers',
    model: 'bge-m3',
    dtype: manifest.embed.dtype,
    revision: manifest.embed.revision,
  }
  const probeVector = await embeddings.embedQuery('rag fallback diagnosis probe')
  assertEvalProfileMatchesIndex({
    vectorStoreDirectory: config.vectorStoreDirectory,
    embedding,
    embeddingDim: probeVector.length,
  })

  const db = await lancedb.connect(config.vectorStoreDirectory)
  const tableNames = await db.tableNames()
  if (!tableNames.includes(RAG_TABLE_NAME)) {
    throw new Error(`RAG vector table ${RAG_TABLE_NAME} was not found in ${config.vectorStoreDirectory}`)
  }
  const table = await db.openTable(RAG_TABLE_NAME)
  const rowsByNoteId = await buildRowsByNoteId(table)
  const answerPointFailures = validateAnswerPointsExist(candidates, rowsByNoteId)
  if (answerPointFailures.length > 0) {
    throw new Error(`Fallback candidate answer point preflight failed:\n${JSON.stringify(answerPointFailures, null, 2)}`)
  }

  const keywordIndex = await buildKeywordIndex({ table })
  const scoreFn = createCrossEncoderScoreFn({ inferenceClient: null })
  const crossEncoderStrategy = createCrossEncoderStrategy({ scoreFn })
  const queryDeps = await loadQueryDeps()
  const chatProfile = buildChatProfile(config.chat.profileType, {
    baseUrl: config.chat.baseUrl,
    apiKey: config.chat.apiKey,
    model: config.chat.model,
  })

  const deps = { config, table, embeddings, keywordIndex, crossEncoderStrategy, queryDeps, chatProfile }
  const diagnostics = []
  for (const candidate of candidates) {
    const diagnosis = await diagnoseCandidate(candidate, deps)
    diagnostics.push(diagnosis)
    console.log(`${diagnosis.id} ${diagnosis.classification} initial=${diagnosis.cov_initial.toFixed(2)} pool=${diagnosis.cov_initial_pool.toFixed(2)} oracle=${diagnosis.cov_second_oracle.toFixed(2)} system=${diagnosis.cov_second_system.toFixed(2)} cross=${diagnosis.cov_cross_system.toFixed(2)}`)
  }

  const generatedAt = new Date().toISOString()
  const report = {
    generatedAt,
    config: {
      k: config.k,
      poolN: config.poolN,
      threshold: config.threshold,
      vectorStoreDirectory: config.vectorStoreDirectory,
      candidatesPath: config.candidatesPath,
    },
    summary: {
      candidates: diagnostics.length,
      system_recovered_query_mismatch: countByClassification(diagnostics, 'system_recovered_query_mismatch'),
      query_mismatch_capability_gap: countByClassification(diagnostics, 'query_mismatch_capability_gap'),
      system_recovered_ranking_uncertain: countByClassification(diagnostics, 'system_recovered_ranking_uncertain'),
      ranking_uncertain_capability_gap: countByClassification(diagnostics, 'ranking_uncertain_capability_gap'),
      retrieval_recall_gap: countByClassification(diagnostics, 'retrieval_recall_gap'),
      enough: countByClassification(diagnostics, 'enough'),
    },
    results: diagnostics,
  }

  const baselineAdditions = diagnostics
    .map((diagnosis) => {
      const candidate = candidates.find((item) => item.id === diagnosis.id)
      return buildBaselineQuestion(candidate, diagnosis)
    })
    .filter(Boolean)

  writeJson(config.diagnosisJsonPath, report)
  writeJson(config.baselineAdditionsPath, baselineAdditions)
  writeText(config.capabilityReportPath, renderCapabilityReport({
    generatedAt,
    threshold: config.threshold,
    poolN: config.poolN,
    diagnostics,
  }))

  console.log(`Diagnosis JSON: ${config.diagnosisJsonPath}`)
  console.log(`Baseline additions: ${config.baselineAdditionsPath}`)
  console.log(`Capability report: ${config.capabilityReportPath}`)
  console.log(`Selected additions: ${baselineAdditions.length}`)

  await shutdownGuard.shutdownOnce()
}

main().catch(async (error) => {
  await shutdownGuard.shutdownOnce()
  console.error(error.message)
  process.exit(1)
})
```

- [ ] **Step 2: Add package script**

In `package.json`, add this script next to the RAG eval scripts:

```json
"eval:rag:fallback": "node scripts/rag-diagnose-fallback.js",
```

- [ ] **Step 3: Run deterministic tests**

Run: `node --test scripts/rag-diagnose-fallback-lib.test.js`

Expected: PASS.

- [ ] **Step 4: Run CLI without env to verify guardrails**

Run: `npm run eval:rag:fallback`

Expected: FAIL with `AIDOC_RAG_VECTOR_STORE is required for fallback diagnosis`.

- [ ] **Step 5: Commit**

```bash
git add package.json scripts/rag-diagnose-fallback.js
git commit -m "feat: add empirical fallback diagnosis cli"
```

---

## Task 4: Run Diagnosis and Write Artifacts

**Files:**
- Create: `docs/rag/eval/latest-fallback-diagnosis.json`
- Create: `docs/rag/eval/fallback-baseline-additions.json`
- Create: `docs/rag/eval/adaptive-fallback-capability-report.md`

- [ ] **Step 1: Run full diagnosis**

Run:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
AIDOC_AGENTIC_PROFILE_TYPE=openaiCompatible \
AIDOC_AGENTIC_BASE_URL="$AIDOC_AGENTIC_BASE_URL" \
AIDOC_AGENTIC_API_KEY="$AIDOC_AGENTIC_API_KEY" \
AIDOC_AGENTIC_MODEL="$AIDOC_AGENTIC_MODEL" \
npm run eval:rag:fallback
```

Expected:
- `docs/rag/eval/latest-fallback-diagnosis.json` exists.
- `docs/rag/eval/fallback-baseline-additions.json` exists.
- `docs/rag/eval/adaptive-fallback-capability-report.md` exists.
- The terminal prints `initial`, `pool`, `oracle`, `system`, and `cross` coverage per candidate.

- [ ] **Step 2: Inspect classification invariants**

Run:

```bash
node - <<'NODE'
const fs = require('node:fs')
const report = JSON.parse(fs.readFileSync('docs/rag/eval/latest-fallback-diagnosis.json', 'utf8'))
const threshold = report.config.threshold
const VALID = new Set([
  'enough',
  'system_recovered_query_mismatch',
  'query_mismatch_capability_gap',
  'system_recovered_ranking_uncertain',
  'ranking_uncertain_capability_gap',
  'retrieval_recall_gap',
])
const ok = (cond, id, label) => { if (!cond) throw new Error(`${id} invalid ${label}`) }
for (const r of report.results) {
  const c = r.classification
  if (!VALID.has(c)) throw new Error(`${r.id} unknown classification ${c}`)
  if (c === 'enough') ok(r.cov_initial >= threshold, r.id, c)
  if (c === 'system_recovered_query_mismatch') ok(r.cov_initial < threshold && r.cov_second_oracle >= threshold && r.cov_second_system >= threshold, r.id, c)
  if (c === 'query_mismatch_capability_gap') ok(r.cov_initial < threshold && r.cov_second_oracle >= threshold && r.cov_second_system < threshold, r.id, c)
  if (c === 'system_recovered_ranking_uncertain') ok(r.cov_initial < threshold && r.cov_second_oracle < threshold && r.cov_initial_pool >= threshold && r.cov_cross_system >= threshold, r.id, c)
  if (c === 'ranking_uncertain_capability_gap') ok(r.cov_initial < threshold && r.cov_second_oracle < threshold && r.cov_initial_pool >= threshold && r.cov_cross_system < threshold, r.id, c)
  if (c === 'retrieval_recall_gap') ok(r.cov_initial < threshold && r.cov_second_oracle < threshold && r.cov_initial_pool < threshold, r.id, c)
}
console.log(report.summary)
NODE
```

Expected: prints summary without throwing.

- [ ] **Step 3: If threshold 1.0 is too strict, rerun with 0.8 and keep the threshold in artifacts**

Run only when manual inspection shows answer points are present and a stable term wording accounts for a miss:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
AIDOC_AGENTIC_PROFILE_TYPE=openaiCompatible \
AIDOC_AGENTIC_BASE_URL="$AIDOC_AGENTIC_BASE_URL" \
AIDOC_AGENTIC_API_KEY="$AIDOC_AGENTIC_API_KEY" \
AIDOC_AGENTIC_MODEL="$AIDOC_AGENTIC_MODEL" \
AIDOC_RAG_FALLBACK_THRESHOLD=0.8 \
npm run eval:rag:fallback
```

Expected:
- `docs/rag/eval/latest-fallback-diagnosis.json.config.threshold` is `0.8`.
- Selected additions still satisfy their classification invariants at `0.8`.

- [ ] **Step 4: Validate generated additions**

Run:

```bash
node - <<'NODE'
const fs = require('node:fs')
const { validateQuestions } = require('./scripts/rag-eval-retrieval-lib')
const additions = JSON.parse(fs.readFileSync('docs/rag/eval/fallback-baseline-additions.json', 'utf8'))
validateQuestions(additions)
for (const question of additions) {
  if (question.expandedQueries !== undefined) throw new Error(`${question.id} leaked expandedQueries`)
  if (!question.adaptiveExpectation.rationale.includes('cov_second_oracle=')) {
    throw new Error(`${question.id} missing oracle coverage in rationale`)
  }
}
console.log(`fallback baseline additions: ${additions.length}`)
NODE
```

Expected: validation passes and prints the selected addition count. `0` is acceptable when all true fallback candidates are current capability gaps.

- [ ] **Step 5: Commit artifacts**

```bash
git add docs/rag/eval/latest-fallback-diagnosis.json docs/rag/eval/fallback-baseline-additions.json docs/rag/eval/adaptive-fallback-capability-report.md
git commit -m "test: record empirical fallback diagnosis"
```

---

## Task 5: Merge Selected Additions Into Baseline

Skip this task when `docs/rag/eval/fallback-baseline-additions.json` is an empty array.

**Files:**
- Modify: `docs/rag/eval/baseline-questions.json`

- [ ] **Step 1: Append selected additions with sequential IDs**

Run:

```bash
node - <<'NODE'
const fs = require('node:fs')

const baselinePath = 'docs/rag/eval/baseline-questions.json'
const additionsPath = 'docs/rag/eval/fallback-baseline-additions.json'
const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'))
const additions = JSON.parse(fs.readFileSync(additionsPath, 'utf8'))

if (additions.length === 0) {
  console.log('no fallback additions selected; baseline unchanged')
  process.exit(0)
}

const maxId = baseline.reduce((max, question) => {
  const match = /^rag-(\d+)$/.exec(question.id)
  return match ? Math.max(max, Number(match[1])) : max
}, 0)

const renumbered = additions.map((question, index) => ({
  ...question,
  id: `rag-${String(maxId + index + 1).padStart(3, '0')}`,
}))

fs.writeFileSync(baselinePath, `${JSON.stringify([...baseline, ...renumbered], null, 2)}\n`)
console.log(`appended ${renumbered.length} fallback questions starting at rag-${String(maxId + 1).padStart(3, '0')}`)
NODE
```

Expected:
- If additions are empty, prints `no fallback additions selected; baseline unchanged`.
- Otherwise appends selected questions starting at the next sequential `rag-###`.

- [ ] **Step 2: Validate baseline fixture**

Run:

```bash
node --test scripts/rag-eval-baseline.test.js
```

Expected: PASS.

- [ ] **Step 3: Inspect adaptive counts**

Run:

```bash
node - <<'NODE'
const fs = require('node:fs')
const questions = JSON.parse(fs.readFileSync('docs/rag/eval/baseline-questions.json', 'utf8'))
const counts = questions.filter((q) => q.adaptiveExpectation).reduce((acc, q) => {
  const label = q.adaptiveExpectation.initialLabel
  acc[label] = (acc[label] || 0) + 1
  return acc
}, {})
console.log(counts)
NODE
```

Expected: prints adaptive label counts. `query_mismatch` and `ranking_uncertain` only increase if system-recovered candidates existed.

- [ ] **Step 4: Commit baseline if changed**

```bash
git add docs/rag/eval/baseline-questions.json
git commit -m "test: add system-recovered adaptive fallback questions"
```

---

## Task 6: Final Verification

**Files:**
- No source edits.

- [ ] **Step 1: Run deterministic tests**

Run:

```bash
node --test scripts/rag-diagnose-fallback-lib.test.js scripts/rag-eval-baseline.test.js scripts/rag-eval-retrieval-lib.test.js
```

Expected: PASS.

- [ ] **Step 2: Run retrieval smoke for selected additions when non-empty**

Run:

```bash
node - <<'NODE'
const fs = require('node:fs')
const additions = JSON.parse(fs.readFileSync('docs/rag/eval/fallback-baseline-additions.json', 'utf8'))
if (additions.length === 0) {
  console.log('skip retrieval smoke: no selected additions')
  process.exit(0)
}
NODE
```

If the command does not exit early, run:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
AIDOC_RAG_EVAL_QUESTIONS=docs/rag/eval/fallback-baseline-additions.json \
AIDOC_RAG_EVAL_RETRIEVERS=hybrid-rerank,hybrid-cross-rerank \
AIDOC_RAG_EVAL_REPORT=docs/rag/eval/latest-fallback-additions-retrieval-smoke.json \
AIDOC_RAG_EVAL_SUMMARY_MD=docs/rag/eval/latest-fallback-additions-retrieval-smoke.md \
npm run eval:rag:retrieval
```

Expected:
- Smoke artifacts are created when additions are non-empty.
- Empty additions skip smoke without failing; the capability report is the primary deliverable in that case.

- [ ] **Step 3: Scan for stale single-metric wording**

Run:

```bash
node - <<'NODE'
const fs = require('node:fs')
const files = [
  'docs/superpowers/specs/2026-06-03-adaptive-fallback-test-questions-design.md',
  'docs/superpowers/plans/2026-06-03-adaptive-fallback-test-questions.md',
]
const forbidden = [
  new RegExp('cov_' + 'second(?!_oracle|_system)'),
  new RegExp('cov_' + 'cross(?!_system)'),
  new RegExp('cov_initial < ' + '1'),
  new RegExp('expanded' + 'Queries.*oracle'),
]
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8')
  for (const pattern of forbidden) {
    if (pattern.test(text)) {
      throw new Error(`${file} contains stale pattern ${pattern}`)
    }
  }
}
console.log('no stale single-metric wording')
NODE
```

Expected: prints `no stale single-metric wording`.

---

## Self-Review Checklist

- Spec coverage:
  - Threshold bug fixed by using `THRESHOLD` for initial enough and fallback entry.
  - Oracle/system split implemented through `cov_second_oracle` and `cov_second_system`.
  - `POOL_N=20` same-pool cross-rerank implemented through `cov_initial_pool` and `cov_cross_system`.
  - Answer-point preflight prevents impossible candidates.
  - Baseline additions are best-effort and exclude oracle query leakage.
- Placeholder scan:
  - No marker text left for unfinished sections.
  - Every command has expected output.
- Type consistency:
  - Classifications are `enough`, `system_recovered_query_mismatch`, `query_mismatch_capability_gap`, `system_recovered_ranking_uncertain`, `ranking_uncertain_capability_gap`, and `retrieval_recall_gap`.
  - Coverage keys are `cov_initial`, `cov_initial_pool`, `cov_second_oracle`, `cov_second_system`, and `cov_cross_system`.
- Interface verification (2026-06-04): `crossEncoderStrategy.rerank({query,candidates,k})`, `retrieveHybridCandidates` (`questionId`/`rerank`), `retrieveMultiQuery` (`rerankStrategy`), `rerankCandidates`, `createHeuristicStrategy`, `manifest.embed.dtype/revision`, and the `buildChatProfile` export all match the current modules.
- Answer-point preflight: Task 2 Step 3 rejects unfit candidates cheaply (table read + substring) before the expensive Task 4 diagnosis; `rowsToNoteIdMap` is shared by preflight and CLI.
- ranking_uncertain expectation: with oracle-second evaluated before the pool/cross branch (per spec), candidates that any query rewrite can recover land in query_mismatch; genuine ranking_uncertain additions may be zero, which is acceptable best-effort.
- answerJudge generation: `buildBaselineQuestion` emits an `answerJudge` (`requiredAssertions = expectedAnswerPoints`, `citationSupport = required`) so additions actually score under answer-quality / citation-support instead of silently returning `scored:false` (evaluator requires `answerJudge`).
- POOL_N cap: `resolveFallbackConfig` rejects `poolN > maxPoolN`; the CLI injects `maxPoolN = HYBRID_OVERFETCH`, so `cov_initial_pool` never reports a pool the hybrid retriever (each leg fixed at `HYBRID_OVERFETCH`) never returns.
- Task 4 invariant check validates all six classifications and throws on any unknown classification.
