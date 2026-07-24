const test = require('node:test')
const assert = require('node:assert/strict')

const {
  READINESS_LABELS,
  deriveAnswerPolicy,
  parseEvidenceReadiness,
  classifyEvidenceDeterministically,
  hasConfidentEnoughEvidence,
  buildEvidenceReadinessPrompt,
  countDistinctNotes,
} = require('./evidenceReadiness')
const { calibrationFingerprintEnvKey } = require('./readinessThresholds')

function traceWithScores(scores, { retriever = 'multi-query', noteIds = null } = {}) {
  return {
    retriever,
    candidates: scores.map((score, index) => ({
      rank: index + 1,
      rerankScore: score,
      rerankSignals: {
        tokenOverlap: index === 0 ? 0.45 : 0.25,
        headingOverlap: index === 0 ? 0.25 : 0.1,
        exactPhrase: index === 0 ? 1 : 0,
      },
      sourceRanks: { vector: index + 1, keyword: index + 2 },
      noteId: noteIds ? noteIds[index] : `n${index + 1}`,
      chunkId: `c${index + 1}`,
      headingPath: ['RAG'],
    })),
  }
}

test('READINESS_LABELS exposes exactly the four V1 labels', () => {
  assert.deepEqual(READINESS_LABELS, ['enough', 'query_mismatch', 'ranking_uncertain', 'no_evidence'])
})

test('deriveAnswerPolicy is deterministic from final label and evidence count', () => {
  assert.equal(deriveAnswerPolicy({ finalLabel: 'enough', evidenceCount: 2 }), 'answer_from_evidence')
  assert.equal(deriveAnswerPolicy({ finalLabel: 'query_mismatch', evidenceCount: 2 }), 'answer_supported_parts_only')
  assert.equal(deriveAnswerPolicy({ finalLabel: 'ranking_uncertain', evidenceCount: 1 }), 'answer_supported_parts_only')
  assert.equal(deriveAnswerPolicy({ finalLabel: 'no_evidence', evidenceCount: 4 }), 'abstain_no_evidence')
  assert.equal(deriveAnswerPolicy({ finalLabel: 'enough', evidenceCount: 0 }), 'abstain_no_evidence')
})

test('parseEvidenceReadiness accepts valid JSON and ignores model-provided answerPolicy', () => {
  const parsed = parseEvidenceReadiness(JSON.stringify({
    label: 'query_mismatch',
    confidence: 2,
    reason: 'missing exact entity',
    missingAspects: ['embeddingDim'],
    followUpQueries: ['embeddingDim rag_vectors', '', 'index profile', 'extra query'],
    answerPolicy: 'answer_from_evidence',
  }))

  assert.equal(parsed.label, 'query_mismatch')
  assert.equal(parsed.confidence, 1)
  assert.equal(parsed.reason, 'missing exact entity')
  assert.deepEqual(parsed.missingAspects, ['embeddingDim'])
  assert.deepEqual(parsed.followUpQueries, ['embeddingDim rag_vectors', 'index profile', 'extra query'])
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'answerPolicy'), false)
})

test('parseEvidenceReadiness rejects unknown labels including deferred local_context_missing', () => {
  const fallback = { label: 'no_evidence', confidence: 0, reason: 'fallback', missingAspects: [], followUpQueries: [] }
  const parsed = parseEvidenceReadiness('{"label":"local_context_missing"}', fallback)

  assert.equal(parsed.label, 'no_evidence')
  assert.equal(parsed.reason, 'readiness judge parse failed')
  assert.match(parsed.parseError, /label/)
})

test('classifyEvidenceDeterministically returns final no_evidence for empty evidence', () => {
  const result = classifyEvidenceDeterministically({
    question: '我的笔记里有没有 X?',
    rewrittenQuery: '我的笔记里有没有 X?',
    evidence: [],
    trace: null,
  })

  assert.equal(result.label, 'no_evidence')
  assert.equal(result.final, true)
  assert.equal(result.reason, 'empty evidence')
})

test('hasConfidentEnoughEvidence passes only when evidence and trace thresholds are strong', () => {
  const strong = hasConfidentEnoughEvidence({
    rewrittenQuery: 'RAG embeddingModel embeddingDim',
    evidence: [
      { content: 'RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。' },
      { content: 'index-profile.json 会校验 embeddingModel 和 embeddingDim。' },
    ],
    trace: traceWithScores([9, 3]),
  })
  const weak = hasConfidentEnoughEvidence({
    rewrittenQuery: 'RAG embeddingModel embeddingDim',
    evidence: [{ content: 'RAG 这里有一些相关内容。' }],
    trace: traceWithScores([3.1, 3.0]),
  })

  assert.equal(strong, true)
  assert.equal(weak, false)
})

test('classifyEvidenceDeterministically returns final enough for confident evidence', () => {
  const result = classifyEvidenceDeterministically({
    question: 'RAG embeddingModel 和 embeddingDim 是什么？',
    rewrittenQuery: 'RAG embeddingModel embeddingDim',
    evidence: [
      { content: 'RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。' },
      { content: 'index-profile.json 会校验 embeddingModel 和 embeddingDim。' },
    ],
    trace: traceWithScores([9, 3]),
  })

  assert.equal(result.label, 'enough')
  assert.equal(result.final, true)
  assert.equal(result.reason, 'confident evidence')
})

test('hasConfidentEnoughEvidence uses strategy-specific score scale from trace.retriever', () => {
  const evidence = [
    { content: 'RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。', noteId: 'n1' },
    { content: 'index-profile.json 会校验 embeddingModel 和 embeddingDim。', noteId: 'n1' },
  ]
  const rewrittenQuery = 'RAG embeddingModel embeddingDim'
  // Score 0.8 is far below heuristic 5.0 but above cross-encoder bootstrap 0.0.
  // CE candidates only carry crossEncoderScore (no lexical features).
  const ceTrace = {
    retriever: 'multi-query-cross-encoder',
    candidates: [
      {
        rank: 1,
        rerankScore: 0.8,
        rerankSignals: { crossEncoderScore: 0.8 },
        noteId: 'n1',
        chunkId: 'c1',
      },
      {
        rank: 2,
        rerankScore: 0.2,
        rerankSignals: { crossEncoderScore: 0.2 },
        noteId: 'n1',
        chunkId: 'c2',
      },
    ],
  }
  const heuristicTrace = traceWithScores([0.8, 0.2], {
    retriever: 'multi-query',
    noteIds: ['n1', 'n1'],
  })

  assert.equal(hasConfidentEnoughEvidence({ rewrittenQuery, evidence, trace: ceTrace }), true)
  assert.equal(hasConfidentEnoughEvidence({ rewrittenQuery, evidence, trace: heuristicTrace }), false)
})

test('hasConfidentEnoughEvidence disables fast path when adopted fingerprint is stale', () => {
  const key = calibrationFingerprintEnvKey('cross-encoder')
  const previous = process.env[key]
  process.env[key] = 'stale-fingerprint'
  try {
    const evidence = [
      { content: 'RAG embeddingModel embeddingDim', noteId: 'n1' },
      { content: 'embeddingDim 1024', noteId: 'n1' },
    ]
    const trace = {
      retriever: 'hybrid-cross-encoder',
      candidates: [
        { rerankScore: 0.8, rerankSignals: { crossEncoderScore: 0.8 } },
        { rerankScore: 0.2, rerankSignals: { crossEncoderScore: 0.2 } },
      ],
    }
    assert.equal(hasConfidentEnoughEvidence({
      rewrittenQuery: 'RAG embeddingModel embeddingDim',
      evidence,
      trace,
    }), false)
  } finally {
    if (previous == null) delete process.env[key]
    else process.env[key] = previous
  }
})

test('classifyEvidenceDeterministically does not require natural Chinese paraphrases to match verbatim', () => {
  const result = classifyEvidenceDeterministically({
    question: '这种合并排名的方法叫什么？',
    rewrittenQuery: '合并排名 方法 融合排名',
    evidence: [
      { content: 'hybrid retrieval 的两个候选列表通过 RRF，也就是 reciprocal rank fusion 合并。RRF 会把来自多路检索的排名融合。' },
      { content: 'keyword retriever 负责表名、模型名、配置项、代码 token 等精确术语。' },
    ],
    trace: {
      retriever: 'multi-query',
      candidates: [
        {
          rank: 1,
          rerankScore: 7,
          rerankSignals: { tokenOverlap: 0.25, headingOverlap: 0.08, exactPhrase: 0 },
          sourceRanks: { q0: 1, q1: 2 },
        },
        {
          rank: 2,
          rerankScore: 5.9,
          rerankSignals: { tokenOverlap: 0.1, headingOverlap: 0, exactPhrase: 0 },
          sourceRanks: { q0: 2 },
        },
      ],
    },
  })

  assert.equal(result.label, 'enough')
  assert.equal(result.final, true)
  assert.equal(result.reason, 'confident evidence')
})

test('classifyEvidenceDeterministically suggests query_mismatch when strong query terms are absent', () => {
  const result = classifyEvidenceDeterministically({
    question: 'embeddingDim 是多少？',
    rewrittenQuery: 'embeddingDim rag_vectors',
    evidence: [
      { content: '这段只讨论 citation 格式。' },
      { content: '这段只讨论答案引用。' },
    ],
    trace: traceWithScores([4, 3]),
  })

  assert.equal(result.label, 'query_mismatch')
  assert.equal(result.final, false)
})

test('classifyEvidenceDeterministically suggests ranking_uncertain for close heuristic scores', () => {
  const result = classifyEvidenceDeterministically({
    question: '哪条机制防止复用旧索引？',
    rewrittenQuery: '拒绝复用旧索引 index-profile.json',
    evidence: [
      { content: 'index-profile.json 记录 embeddingModel。' },
      { content: '旧索引不能混用。' },
    ],
    trace: traceWithScores([4.1, 4.0]),
  })

  assert.equal(result.label, 'ranking_uncertain')
  assert.equal(result.final, false)
})

test('buildEvidenceReadinessPrompt includes labels, deterministic hint, evidence, and JSON contract', () => {
  const prompt = buildEvidenceReadinessPrompt({
    question: 'q',
    rewrittenQuery: 'rq',
    expandedQueries: ['rq'],
    evidence: [{ citationId: 1, noteId: 'n1', chunkId: 'c1', preview: 'preview text' }],
    traceSummary: { retriever: 'multi-query', candidates: 1 },
    deterministicCandidate: { label: 'ranking_uncertain', reason: 'close score' },
  })

  assert.match(prompt, /enough/)
  assert.match(prompt, /query_mismatch/)
  assert.match(prompt, /ranking_uncertain/)
  assert.match(prompt, /no_evidence/)
  assert.match(prompt, /preview text/)
  assert.match(prompt, /JSON only/)
})

test('countDistinctNotes counts unique noteIds across the top evidence', () => {
  assert.equal(countDistinctNotes([{ noteId: 'n1' }, { noteId: 'n2' }, { noteId: 'n1' }]), 2)
  assert.equal(countDistinctNotes([{ noteId: 'n1' }, { content: 'no id' }]), 1)
  assert.equal(countDistinctNotes([]), 0)
})

test('hasConfidentEnoughEvidence rejects narrow-margin multi-note evidence', () => {
  const result = hasConfidentEnoughEvidence({
    rewrittenQuery: 'RAG embeddingModel embeddingDim',
    evidence: [
      { noteId: 'n1', content: 'RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。' },
      { noteId: 'n2', content: 'index-profile.json 会校验 embeddingModel 和 embeddingDim。' },
    ],
    trace: traceWithScores([6, 5.9]),
  })
  assert.equal(result, false)
})

test('hasConfidentEnoughEvidence keeps single-note narrow-margin evidence eligible', () => {
  const result = hasConfidentEnoughEvidence({
    rewrittenQuery: 'RAG embeddingModel embeddingDim',
    evidence: [
      { noteId: 'n1', content: 'RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。' },
      { noteId: 'n1', content: 'index-profile.json 会校验 embeddingModel 和 embeddingDim。' },
    ],
    trace: traceWithScores([6, 5.9]),
  })
  assert.equal(result, true)
})

test('classifyEvidenceDeterministically routes narrow-margin multi-note evidence to ranking_uncertain', () => {
  const result = classifyEvidenceDeterministically({
    question: 'embeddingModel 和 embeddingDim 在哪些笔记里？',
    rewrittenQuery: 'RAG embeddingModel embeddingDim',
    evidence: [
      { noteId: 'n1', content: 'RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。' },
      { noteId: 'n2', content: 'index-profile.json 会校验 embeddingModel 和 embeddingDim。' },
    ],
    trace: traceWithScores([6, 5.9]),
  })
  assert.equal(result.label, 'ranking_uncertain')
  assert.equal(result.final, false)
})

test('buildEvidenceReadinessPrompt instructs no_evidence over query_mismatch when subject is absent', () => {
  const prompt = buildEvidenceReadinessPrompt({
    question: 'q',
    rewrittenQuery: 'rq',
    expandedQueries: ['rq'],
    evidence: [{ citationId: 1, noteId: 'n1', chunkId: 'c1', preview: 'preview text' }],
    traceSummary: { retriever: 'multi-query', candidates: 1 },
    deterministicCandidate: { label: 'query_mismatch', reason: 'x' },
  })

  assert.match(prompt, /核心实体\/主题完全缺席/)
  assert.match(prompt, /这个主题到底在不在笔记里/)
})
