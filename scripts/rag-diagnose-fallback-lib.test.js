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
