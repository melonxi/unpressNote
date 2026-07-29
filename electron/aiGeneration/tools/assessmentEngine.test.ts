const test = require('node:test')
const assert = require('node:assert/strict')

const { createEvidenceLedger } = require('./evidenceLedger')
const {
  assessEvidenceState,
  attachEvidenceState,
  deriveCompleteness,
  inferCompletenessIntent,
} = require('./assessmentEngine')
const { hashStable } = require('./evidenceContracts')

function strongTrace() {
  return {
    retriever: 'multi-query',
    candidates: [
      { rerankScore: 9, rerankSignals: { tokenOverlap: 0.5, headingOverlap: 0.3, exactPhrase: 1 } },
      { rerankScore: 3, rerankSignals: { tokenOverlap: 0.1, headingOverlap: 0.1, exactPhrase: 0 } },
    ],
  }
}

test('attachEvidenceState aggregates mapped evidence without an additional judge when readiness is known', async () => {
  const session = createEvidenceLedger({ sessionId: 'assessment-1', question: 'embeddingDim 是多少？' })
  const attempt = session.beginAttempt({ toolName: 'searchNotes', query: 'embeddingDim' })
  const evidence = session.mapEvidence([{
    noteId: 'n1',
    chunkId: 'c1',
    content: 'embeddingDim 是 1024。',
  }], { sourceTool: 'searchNotes', attemptId: attempt.attemptId })

  const result = await attachEvidenceState({ status: 'evidence_found', evidence }, {
    session,
    question: 'embeddingDim 是多少？',
    toolName: 'searchNotes',
    trace: strongTrace(),
    readiness: {
      finalLabel: 'enough',
      finalConfidence: 0.9,
      answerPolicy: 'answer_from_evidence',
      missingAspects: [],
      strategy: 'heuristic',
    },
    attempt,
    generate: async () => {
      throw new Error('known readiness must not invoke a judge')
    },
  })

  assert.equal(result.evidenceState.status, 'sufficient')
  assert.equal(result.evidenceState.answerPolicy, 'answer_from_evidence')
  assert.deepEqual(result.evidenceState.aspectCoverage[0].citationIds, [1])
  assert.equal(result.attempt.status, 'ok')
})

test('assessment caches same evidence version and treats semantic evidence as non-exhaustive', async () => {
  const session = createEvidenceLedger({ sessionId: 'assessment-cache', question: '所有相关笔记有哪些？' })
  const attempt = session.beginAttempt({ toolName: 'searchNotes', query: '所有相关笔记' })
  const evidence = session.mapEvidence([{ noteId: 'n1', chunkId: 'c1', content: '相关笔记片段' }])
  session.commitAttempt(attempt.attemptId, { evidence, trace: strongTrace() })

  const first = await assessEvidenceState({
    question: '所有相关笔记有哪些？',
    session,
    knownReadiness: { finalLabel: 'enough', answerPolicy: 'answer_from_evidence' },
  })
  const second = await assessEvidenceState({
    question: '所有相关笔记有哪些？',
    session,
    knownReadiness: { finalLabel: 'enough', answerPolicy: 'answer_from_evidence' },
  })

  assert.equal(first.completeness.required, true)
  assert.equal(first.completeness.proven, false)
  assert.equal(second.cacheHit, true)
})

test('completeness proof requires exhaustive non-truncated attempt with all results returned', () => {
  const question = '列出全部笔记标题'
  const proof = {
    kind: 'document-enumeration',
    intentHash: hashStable(question),
    subjectHash: hashStable({ titleContains: '', parentId: '' }),
    filtersHash: hashStable({ titleContains: '', parentId: '' }),
    scopeHash: 'scope',
    corpusRevision: 'revision-1',
    offset: 0,
  }
  const incomplete = deriveCompleteness({
    question,
    attempts: [{ status: 'ok', exhaustive: true, total: 3, returned: 2, truncated: true, proof }],
    scope: { scopeHash: 'scope' },
  })
  const complete = deriveCompleteness({
    question,
    attempts: [{ attemptId: 'list-1', status: 'ok', exhaustive: true, total: 3, returned: 3, truncated: false, proof }],
    scope: { scopeHash: 'scope' },
  })

  assert.equal(incomplete.proven, false)
  assert.equal(complete.proven, true)
  assert.deepEqual(complete.proofAttemptIds, ['list-1'])
})

test('document count completeness uses the exact total without fetching every title page', () => {
  const question = '一共有多少篇笔记？'
  const proof = {
    kind: 'document-enumeration',
    intentHash: hashStable(question),
    subjectHash: hashStable({ titleContains: '', parentId: '' }),
    filtersHash: hashStable({ titleContains: '', parentId: '' }),
    scopeHash: 'scope',
    corpusRevision: 'revision-1',
    offset: 0,
  }
  const count = deriveCompleteness({
    question,
    attempts: [{ attemptId: 'count-1', status: 'ok', exhaustive: true, total: 120, returned: 20, truncated: true, proof }],
    scope: { scopeHash: 'scope' },
    freshness: { tracked: true, status: 'stale' },
  })

  assert.equal(count.proven, true)
  assert.equal(count.reason, 'exhaustive_count_proof')
  assert.deepEqual(count.proofAttemptIds, ['count-1'])
})

test('completeness aggregates bound pages and rejects a scope-mismatched exhaustive attempt', () => {
  const question = '所有笔记有哪些？'
  const baseProof = {
    kind: 'document-enumeration',
    intentHash: hashStable(question),
    subjectHash: hashStable({ titleContains: '', parentId: '' }),
    filtersHash: hashStable({ titleContains: '', parentId: '' }),
    scopeHash: 'scope',
    corpusRevision: 'revision-1',
  }
  const complete = deriveCompleteness({
    question,
    attempts: [
      { attemptId: 'page-1', status: 'ok', exhaustive: true, total: 2, returned: 1, truncated: true, proof: { ...baseProof, offset: 0 } },
      { attemptId: 'page-2', status: 'ok', exhaustive: true, total: 2, returned: 1, truncated: false, proof: { ...baseProof, offset: 1 } },
    ],
    scope: { scopeHash: 'scope' },
  })
  const wrongScope = deriveCompleteness({
    question,
    attempts: [{
      attemptId: 'other-scope',
      status: 'ok',
      exhaustive: true,
      total: 1,
      returned: 1,
      truncated: false,
      proof: { ...baseProof, scopeHash: 'other-scope', offset: 0 },
    }],
    scope: { scopeHash: 'scope' },
  })

  assert.equal(complete.proven, true)
  assert.deepEqual(complete.proofAttemptIds, ['page-1', 'page-2'])
  assert.equal(wrongScope.proven, false)
})

// 修复对象：「有没有写过 X」推不出关键词锚点，旧实现里 kind 为 null、
// 证明从结构上永远不成立，模型做了穷尽扫描仍被整段替换。
// 现在证明只看台账：跑完的穷尽扫描即是证明，扫的关键词记入 proofScans 交给守卫展示。
test('an exhaustive zero-match scan proves completeness for an existence question', () => {
  const completeness = deriveCompleteness({
    question: '我的笔记里有没有写过 Kubernetes NetworkPolicy 的配置示例？',
    attempts: [{
      attemptId: 'scan-1',
      toolName: 'searchExact',
      query: 'NetworkPolicy',
      status: 'no_evidence',
      exhaustive: true,
      total: 0,
      returned: 0,
      truncated: false,
      proof: {
        kind: 'exact-literal',
        intentHash: hashStable('anything'),
        subjectHash: hashStable('networkpolicy'),
        filtersHash: hashStable({ caseSensitive: false }),
        scopeHash: 'scope',
        corpusRevision: 'revision-1',
        offset: 0,
      },
    }],
    scope: { scopeHash: 'scope' },
  })

  assert.equal(completeness.required, true)
  assert.equal(completeness.proven, true)
  assert.deepEqual(completeness.proofAttemptIds, ['scan-1'])
  assert.deepEqual(completeness.proofScans, [{ toolName: 'searchExact', query: 'NetworkPolicy', total: 0 }])
})

test('stale catalog revisions downgrade facts and invalidate otherwise exhaustive proof', async () => {
  const question = '所有包含 API_KEY 的笔记有哪些？'
  const session = createEvidenceLedger({
    question,
    scope: { kind: 'document_set', documentIds: ['n1'] },
    catalog: [{
      id: 'n1',
      sourceRevision: '2',
      indexRevision: '1',
      freshnessStatus: 'stale',
    }],
  })
  const attempt = session.beginAttempt({
    toolName: 'searchExact',
    query: 'API_KEY',
    proof: {
      kind: 'exact-literal',
      intentHash: hashStable(question),
      subjectHash: hashStable('api_key'),
      filtersHash: hashStable({ caseSensitive: false }),
      scopeHash: session.scope.scopeHash,
      corpusRevision: session.scope.corpusRevision || 'revision',
      offset: 0,
    },
  })
  const evidence = session.mapEvidence([
    { noteId: 'n1', chunkId: 'c1', content: 'API_KEY=old' },
  ], { sourceTool: 'searchExact', attemptId: attempt.attemptId })
  session.commitAttempt(attempt.attemptId, {
    evidence,
    total: 1,
    returned: 1,
    truncated: false,
    exhaustive: true,
  })

  const state = await assessEvidenceState({
    question,
    session,
    knownReadiness: {
      finalLabel: 'enough',
      finalConfidence: 0.95,
      answerPolicy: 'answer_from_evidence',
    },
  })

  assert.equal(state.status, 'partial')
  assert.equal(state.answerPolicy, 'answer_supported_parts_only')
  assert.equal(state.confidence, 0.5)
  assert.equal(state.completeness.proven, false)
  assert.equal(state.completeness.reason, 'unverified_index_freshness')
  assert.deepEqual(state.freshness.unverifiedEvidenceDocumentIds, ['n1'])
})

test('completeness intent only reports whether the question asks about existence or totality', () => {
  assert.deepEqual(
    inferCompletenessIntent('知识库中的 API_KEY 是否不存在？'),
    { required: true, coverage: 'items' },
  )
  assert.deepEqual(
    inferCompletenessIntent('一共有多少篇笔记？'),
    { required: true, coverage: 'count' },
  )
  assert.deepEqual(inferCompletenessIntent('embeddingDim 是多少？'), { required: false })
})

test('personal-note existence questions require completeness even without an explicit denial', () => {
  const intent = inferCompletenessIntent('我的笔记里有没有写过 Postgres VACUUM 参数怎么调？')
  assert.equal(intent.required, true)
})

test('a completed title-filter enumeration proves completeness from the ledger alone', () => {
  const question = '按笔记标题盘点所有标题含 Claude Code 的笔记：一共几篇、分别是什么？'
  const proof = {
    kind: 'document-enumeration',
    intentHash: hashStable(question),
    subjectHash: hashStable({ titleContains: 'claude code', parentId: '' }),
    filtersHash: hashStable({ titleContains: 'claude code', parentId: '' }),
    scopeHash: 'scope',
    corpusRevision: 'revision-1',
    offset: 0,
  }
  const completeness = deriveCompleteness({
    question,
    attempts: [{
      attemptId: 'titles-1',
      toolName: 'listDocuments',
      query: 'claude code',
      status: 'ok',
      exhaustive: true,
      total: 7,
      returned: 7,
      truncated: false,
      proof,
    }],
    scope: { scopeHash: 'scope' },
  })

  assert.equal(inferCompletenessIntent(question).coverage, 'items')
  assert.equal(completeness.proven, true)
  assert.equal(completeness.proofKind, 'document-enumeration')
  assert.deepEqual(completeness.proofScans, [{ toolName: 'listDocuments', query: 'claude code', total: 7 }])
})

test('assessment exposes task budget exhaustion as a stop reason', async () => {
  const session = createEvidenceLedger({
    question: 'embeddingDim 是多少？',
    budgetProfile: { id: 'lookup', reason: '普通查找' },
    budgets: { maxToolCalls: 1, maxConsecutiveNoProgress: 2 },
  })
  assert.equal(session.consumeAccess({ toolName: 'searchKnowledge', retrievalAttempts: 1 }).ok, true)
  const attempt = session.beginAttempt({ toolName: 'searchKnowledge', query: 'embeddingDim' })
  session.commitAttempt(attempt.attemptId, { evidence: [], returned: 0 })

  const state = await assessEvidenceState({
    question: 'embeddingDim 是多少？',
    session,
    knownReadiness: { finalLabel: 'no_evidence', answerPolicy: 'abstain_no_evidence' },
  })

  assert.equal(state.stopReason, 'budget_exhausted')
  assert.equal(state.budgetExhaustedReason, 'tool_calls')
  assert.equal(state.budget.profile.id, 'lookup')
  assert.match(state.missingAspects.join(' '), /预算/)
})
