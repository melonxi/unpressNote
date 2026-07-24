const test = require('node:test')
const assert = require('node:assert/strict')

const { createEvidenceLedger } = require('./evidenceLedger')
const {
  assessEvidenceState,
  attachEvidenceState,
  deriveCompleteness,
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

test('completeness aggregates bound pages but rejects unrelated exhaustive attempts', () => {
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
  const unrelated = deriveCompleteness({
    question,
    attempts: [{
      attemptId: 'other-query',
      status: 'ok',
      exhaustive: true,
      total: 1,
      returned: 1,
      truncated: false,
      proof: { ...baseProof, intentHash: hashStable('所有归档笔记有哪些？'), offset: 0 },
    }],
    scope: { scopeHash: 'scope' },
  })

  assert.equal(complete.proven, true)
  assert.deepEqual(complete.proofAttemptIds, ['page-1', 'page-2'])
  assert.equal(unrelated.proven, false)
})
