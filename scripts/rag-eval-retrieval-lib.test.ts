const test = require('node:test')
const assert = require('node:assert/strict')

export {}

const {
  validateQuestion,
  validateQuestions,
  resolveConfigFromEnv,
  getCategory,
  aggregateByCategory,
  mergeCategories,
  buildExpectations,
  buildTopPerQuestionDeltas,
} = require('./rag-eval-retrieval-lib.ts')

test('validateQuestion accepts a well-formed question', () => {
  assert.doesNotThrow(() => validateQuestion({
    id: 'q1',
    question: 'why?',
    expectedNoteIds: [],
    expectedChunkIds: [],
    mustCite: true,
  }, 0))
})

test('validateQuestion rejects malformed entries with index in message', () => {
  assert.throws(() => validateQuestion({}, 3), /index 3/)
  assert.throws(() => validateQuestion({
    id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: 'yes',
  }, 1), /mustCite/)
  assert.throws(() => validateQuestion({
    id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: true,
    expectedAnswerPoints: [42],
  }, 2), /expectedAnswerPoints/)
})

test('validateQuestions rejects non-array fixture', () => {
  assert.throws(() => validateQuestions({ not: 'array' }), /must be an array/)
})

test('validateQuestion accepts graded relevance judgments and hard negatives', () => {
  assert.doesNotThrow(() => validateQuestion({
    id: 'q-judged',
    question: 'why?',
    expectedNoteIds: [],
    expectedChunkIds: [],
    mustCite: true,
    relevanceJudgments: [
      { chunkId: 'note-a:0001:aaaa', grade: 3 },
      { noteId: 'note-b', grade: 1, label: 'supporting' },
      { chunkId: 'note-c:0001:cccc', grade: 0, label: 'hard-negative' },
    ],
    hardNegativeNoteIds: ['note-z'],
    hardNegativeChunkIds: ['note-y:0001:yyyy'],
  }, 0))
})

test('validateQuestion rejects malformed relevance judgments and hard negatives', () => {
  const base = {
    id: 'q-bad',
    question: 'why?',
    expectedNoteIds: [],
    expectedChunkIds: [],
    mustCite: true,
  }
  assert.throws(
    () => validateQuestion({ ...base, relevanceJudgments: [{ grade: 1 }] }, 0),
    /relevanceJudgments\[0\].*chunkId or noteId/,
  )
  assert.throws(
    () => validateQuestion({ ...base, relevanceJudgments: [{ noteId: 'n1', grade: 4 }] }, 0),
    /relevanceJudgments\[0\].grade/,
  )
  assert.throws(
    () => validateQuestion({ ...base, relevanceJudgments: 'bad' }, 0),
    /relevanceJudgments must be an array/,
  )
  assert.throws(
    () => validateQuestion({ ...base, hardNegativeNoteIds: [42] }, 0),
    /hardNegativeNoteIds/,
  )
  assert.throws(
    () => validateQuestion({ ...base, hardNegativeChunkIds: 'bad' }, 0),
    /hardNegativeChunkIds/,
  )
})

test('validateQuestion accepts industrial eval split, router expectation, and answer judge fields', () => {
  assert.doesNotThrow(() => validateQuestion({
    id: 'q-industrial',
    question: '我的笔记里怎么说明 citation support？',
    expectedNoteIds: ['seed-rag-citation-next'],
    expectedChunkIds: [],
    mustCite: true,
    evalSplit: 'holdout',
    evalObjectives: ['retrieval-recall', 'answer-quality', 'citation-support'],
    routerExpectation: {
      decision: 'search',
      shouldSearch: true,
      shouldAnswerFromNotes: true,
      rationale: 'question asks about local notes and has expected evidence',
    },
    answerJudge: {
      referenceAnswer: 'citation support requires noteId and chunkId-backed citations.',
      requiredAssertions: ['noteId', 'chunkId', '核验'],
      forbiddenAssertions: ['不需要引用'],
      citationSupport: 'required',
    },
  }, 0))
})

test('validateQuestion rejects malformed industrial eval fields', () => {
  const base = {
    id: 'q-bad-industrial',
    question: 'q',
    expectedNoteIds: [],
    expectedChunkIds: [],
    mustCite: false,
  }
  assert.throws(
    () => validateQuestion({ ...base, evalSplit: 'training' }, 0),
    /evalSplit must be one of dev,holdout/,
  )
  assert.throws(
    () => validateQuestion({ ...base, evalObjectives: ['unknown-objective'] }, 0),
    /evalObjectives/,
  )
  assert.throws(
    () => validateQuestion({
      ...base,
      routerExpectation: {
        decision: 'search',
        shouldSearch: false,
        shouldAnswerFromNotes: true,
        rationale: 'bad',
      },
    }, 0),
    /routerExpectation decision search requires shouldSearch=true and shouldAnswerFromNotes=true/,
  )
  assert.throws(
    () => validateQuestion({
      ...base,
      answerJudge: {
        referenceAnswer: '',
        requiredAssertions: ['ok'],
        citationSupport: 'required',
      },
    }, 0),
    /answerJudge.referenceAnswer/,
  )
  assert.throws(
    () => validateQuestion({
      ...base,
      answerJudge: {
        referenceAnswer: 'ok',
        requiredAssertions: ['ok'],
        citationSupport: 'maybe',
      },
    }, 0),
    /answerJudge.citationSupport/,
  )
})

test('resolveConfigFromEnv requires AIDOC_RAG_VECTOR_STORE', () => {
  assert.throws(() => resolveConfigFromEnv({}), /AIDOC_RAG_VECTOR_STORE is required/)
})

test('resolveConfigFromEnv applies defaults for optional vars', () => {
  const config = resolveConfigFromEnv({
    AIDOC_RAG_VECTOR_STORE: '/tmp/store',
  })
  assert.equal(config.vectorStoreDirectory, '/tmp/store')
  assert.equal(config.questionsPath, 'docs/rag/eval/baseline-questions.json')
  assert.equal(config.reportPath, 'docs/rag/eval/latest-report.json')
  assert.equal(config.embedding.interfaceType, 'transformers')
  assert.equal(config.embedding.model, 'bge-m3')
  assert.equal(config.embedding.dtype, 'q8')
  assert.equal(config.k, 5)
  assert.deepEqual(config.retrievers, [
    'vector',
    'hybrid',
    'hybrid-rerank',
    'hybrid-rerank+expand',
    'hybrid-cross-rerank',
    'hybrid-cross-rerank+expand',
    'multi-query',
    'multi-query+expand',
    'multi-query-cross-rerank',
    'multi-query-cross-rerank+expand',
  ])
  assert.equal(config.rerank.inputK, 20)
})

test('resolveConfigFromEnv honors explicit overrides', () => {
  const config = resolveConfigFromEnv({
    AIDOC_RAG_VECTOR_STORE: '/x',
    AIDOC_RAG_EVAL_QUESTIONS: 'custom/q.json',
    AIDOC_RAG_EVAL_REPORT: 'custom/r.json',
  })
  assert.equal(config.questionsPath, 'custom/q.json')
  assert.equal(config.reportPath, 'custom/r.json')
})

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { writeProfile } = require('../electron/embedding/indexProfile')
const { assertEvalProfileMatchesIndex } = require('./rag-eval-retrieval-lib.ts')

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-rag-eval-lib-'))
}

test('assertEvalProfileMatchesIndex fails when index profile is missing', () => {
  const dir = makeTempDir()
  try {
    assert.throws(() => assertEvalProfileMatchesIndex({
      vectorStoreDirectory: dir,
      embedding: { interfaceType: 'transformers', model: 'bge-m3' },
      embeddingDim: 1024,
    }), /RAG index profile was not found/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('assertEvalProfileMatchesIndex fails with diff when profile mismatches', () => {
  const dir = makeTempDir()
  try {
    writeProfile(dir, {
      schemaVersion: 3,
      embeddingProvider: 'transformers.js',
      embeddingModel: 'bge-m3',
      embeddingDim: 1024,
      embeddingDtype: 'q8',
      embeddingRevision: '4de13258303883538bd53b696b452bf8099f0858',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    assert.throws(() => assertEvalProfileMatchesIndex({
      vectorStoreDirectory: dir,
      embedding: { interfaceType: 'transformers', model: 'nomic-embed-text', dtype: 'q8', revision: '4de13258303883538bd53b696b452bf8099f0858' },
      embeddingDim: 1024,
    }), /embeddingModel: stored "bge-m3", current "nomic-embed-text"/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('assertEvalProfileMatchesIndex returns the stored profile when configs match', () => {
  const dir = makeTempDir()
  try {
    writeProfile(dir, {
      schemaVersion: 3,
      embeddingProvider: 'transformers.js',
      embeddingModel: 'bge-m3',
      embeddingDim: 1024,
      embeddingDtype: 'q8',
      embeddingRevision: '4de13258303883538bd53b696b452bf8099f0858',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    const result = assertEvalProfileMatchesIndex({
      vectorStoreDirectory: dir,
      embedding: { interfaceType: 'transformers', model: 'bge-m3', dtype: 'q8', revision: '4de13258303883538bd53b696b452bf8099f0858' },
      embeddingDim: 1024,
    })
    assert.equal(result.embeddingModel, 'bge-m3')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

const {
  buildReport,
  formatTerminalSummary,
} = require('./rag-eval-retrieval-lib.ts')

const { computeWinner, computeDeltas } = require('./rag-eval-retrieval-lib.ts')

test('computeWinner: both unscored returns "unscored"', () => {
  assert.equal(
    computeWinner({ vector: { scored: false, hit: false }, hybrid: { scored: false, hit: false } }),
    'unscored',
  )
})

test('computeWinner: both miss returns "bothMiss"', () => {
  assert.equal(
    computeWinner({ vector: { scored: true, hit: false }, hybrid: { scored: true, hit: false } }),
    'bothMiss',
  )
})

test('computeWinner: single hit returns the hitter', () => {
  assert.equal(
    computeWinner({ vector: { scored: true, hit: false, mrr: 0 }, hybrid: { scored: true, hit: true, mrr: 1 } }),
    'hybrid',
  )
  assert.equal(
    computeWinner({ vector: { scored: true, hit: true, mrr: 0.5 }, hybrid: { scored: true, hit: false, mrr: 0 } }),
    'vector',
  )
})

test('computeWinner: both hit, MRR comparison decides', () => {
  assert.equal(
    computeWinner({ vector: { scored: true, hit: true, mrr: 0.5 }, hybrid: { scored: true, hit: true, mrr: 1 } }),
    'hybrid',
  )
})

test('computeWinner: both hit with equal MRR returns "tie"', () => {
  assert.equal(
    computeWinner({ vector: { scored: true, hit: true, mrr: 1 }, hybrid: { scored: true, hit: true, mrr: 1 } }),
    'tie',
  )
})

test('computeDeltas returns adjacent retriever arithmetic differences', () => {
  const deltas = computeDeltas({
    vector: { hitRateAtK: 0.6, recallAtK: 0.6, mrr: 0.5 },
    hybrid: { hitRateAtK: 0.78, recallAtK: 0.78, mrr: 0.65 },
    'hybrid-rerank': { hitRateAtK: 0.8, recallAtK: 0.82, mrr: 0.7 },
  })
  assert.equal(deltas.length, 2)
  assert.equal(deltas[0].from, 'vector')
  assert.equal(deltas[0].to, 'hybrid')
  assert.ok(Math.abs(deltas[0].hitRateAtK - 0.18) < 1e-9)
  assert.ok(Math.abs(deltas[0].recallAtK - 0.18) < 1e-9)
  assert.ok(Math.abs(deltas[0].mrr - 0.15) < 1e-9)
  assert.equal(deltas[1].from, 'hybrid')
  assert.equal(deltas[1].to, 'hybrid-rerank')
  assert.ok(Math.abs(deltas[1].hitRateAtK - 0.02) < 1e-9)
  assert.ok(Math.abs(deltas[1].recallAtK - 0.04) < 1e-9)
  assert.ok(Math.abs(deltas[1].mrr - 0.05) < 1e-9)
})

test('computeDeltas places hybrid-cross-rerank after hybrid-rerank in preferred order', () => {
  const deltas = computeDeltas({
    'hybrid-cross-rerank': { hitRateAtK: 0.85, recallAtK: 0.86, mrr: 0.78 },
    vector: { hitRateAtK: 0.6, recallAtK: 0.6, mrr: 0.5 },
    'hybrid-rerank': { hitRateAtK: 0.8, recallAtK: 0.82, mrr: 0.7 },
    hybrid: { hitRateAtK: 0.78, recallAtK: 0.78, mrr: 0.65 },
  })
  assert.equal(deltas.length, 3)
  assert.equal(deltas[0].from, 'vector')
  assert.equal(deltas[0].to, 'hybrid')
  assert.equal(deltas[1].from, 'hybrid')
  assert.equal(deltas[1].to, 'hybrid-rerank')
  assert.equal(deltas[2].from, 'hybrid-rerank')
  assert.equal(deltas[2].to, 'hybrid-cross-rerank')
  assert.ok(Math.abs(deltas[2].mrr - 0.08) < 1e-9)
})

test('computeDeltas returns null delta entry when either side has null metrics', () => {
  const deltas = computeDeltas({
    vector: { hitRateAtK: null, recallAtK: null, mrr: null },
    hybrid: { hitRateAtK: 0.5, recallAtK: 0.5, mrr: 0.4 },
  })
  assert.deepEqual(deltas, [null])
})

test('computeDeltas returns empty array when only one retriever ran', () => {
  assert.deepEqual(computeDeltas({ vector: { hitRateAtK: 0.5, recallAtK: 0.5, mrr: 0.4 } }), [])
})

function comparisonEntry({ mrr, recall = 1, precision = 1, ndcg = 1, ap = 1, answerReady = true, pointCoverage = 1 }: {
  mrr: number
  recall?: number
  precision?: number
  ndcg?: number
  ap?: number
  answerReady?: boolean
  pointCoverage?: number
}) {
  return {
    metrics: {
      scored: true,
      hit: mrr > 0,
      mrr,
      recallAtK: recall,
      precisionAtK: precision,
      ndcgAtK: ndcg,
      averagePrecisionAtK: ap,
    },
    answerReadiness: { answerReady, pointCoverage },
  }
}

test('buildTopPerQuestionDeltas ranks adjacent retriever wins and losses', () => {
  const results = [
    {
      id: 'g1',
      category: 'G',
      byRetriever: {
        'hybrid-rerank': comparisonEntry({ mrr: 1, precision: 1, ndcg: 1 }),
        'hybrid-cross-rerank': comparisonEntry({ mrr: 0.5, precision: 0.8, ndcg: 0.6 }),
      },
    },
    {
      id: 'f1',
      category: 'F',
      byRetriever: {
        hybrid: comparisonEntry({ mrr: 0.4, precision: 0.5, ndcg: 0.5 }),
        'hybrid-rerank': comparisonEntry({ mrr: 0.8, precision: 1, ndcg: 0.9 }),
      },
    },
  ]

  const out = buildTopPerQuestionDeltas({
    results,
    retrievers: ['hybrid', 'hybrid-rerank', 'hybrid-cross-rerank'],
    limit: 5,
  })

  assert.equal(out[0].questionId, 'g1')
  assert.equal(out[0].from, 'hybrid-rerank')
  assert.equal(out[0].to, 'hybrid-cross-rerank')
  assert.equal(out[0].direction, 'loss')
  assert.equal(out[0].delta.mrr, -0.5)
  assert.equal(out[0].delta.precisionAtK, -0.19999999999999996)
  assert.equal(out[1].questionId, 'f1')
  assert.equal(out[1].direction, 'win')
})

test('buildReport produces nested byRetriever shape with winner per question', () => {
  const config = {
    k: 5,
    vectorStoreDirectory: '/tmp/store',
    embedding: { interfaceType: 'transformers', model: 'bge-m3', dtype: 'q8' },
    retrievers: ['vector', 'hybrid'],
    hybrid: { overfetch: 20, rrfC: 60 },
  }
  const perQuestion = [{
    id: 'rag-001',
    question: 'q?',
    byRetriever: {
      vector: {
        metrics: { scored: true, relevanceType: 'chunk', hit: true, recallAtK: 0.5, mrr: 0.5,
                   firstRelevantRank: 2, expectedCount: 2, retrievedRelevantCount: 1,
                   missingExpectedChunkIds: ['x'], missingExpectedNoteIds: [] },
        trace: { traceId: 't1', retriever: 'vector', timings: { embedMs: 10, searchMs: 5, totalMs: 16 },
                 candidates: [{ rank: 1, chunkId: 'a' }] },
      },
      hybrid: {
        metrics: { scored: true, relevanceType: 'chunk', hit: true, recallAtK: 1, mrr: 1,
                   firstRelevantRank: 1, expectedCount: 2, retrievedRelevantCount: 2,
                   missingExpectedChunkIds: [], missingExpectedNoteIds: [] },
        answerReadiness: {
          scored: true,
          answerReady: true,
          citationReady: true,
          sourceReady: true,
          pointCoverage: 1,
          foundAnswerPoints: ['RRF'],
          missingAnswerPoints: [],
        },
        trace: { traceId: 't2', retriever: 'hybrid',
                 timings: { embedMs: 10, vectorSearchMs: 5, keywordSearchMs: 1, fuseMs: 1, totalMs: 17 },
                 fusion: { rrfC: 60, overfetch: 20, vectorCount: 20, keywordCount: 8, fusedUniqueCount: 26, finalK: 5 },
                 candidates: [{ rank: 1, chunkId: 'a', rrfScore: 0.033, sourceRanks: { vector: 1, keyword: 2 } }] },
      },
    },
  }]
  const summary = {
    questions: 1, scoredQuestions: 1, unscoredQuestions: 0,
    byRetriever: {
      vector: { hitRateAtK: 1, recallAtK: 0.5, mrr: 0.5, latency: { p50Ms: 16, p95Ms: 16, maxMs: 16 } },
      hybrid: { hitRateAtK: 1, recallAtK: 1, mrr: 1, latency: { p50Ms: 17, p95Ms: 17, maxMs: 17 } },
    },
    deltas: [{ from: 'vector', to: 'hybrid', hitRateAtK: 0, recallAtK: 0.5, mrr: 0.5 }],
    wins: { vector: 0, hybrid: 1, tie: 0, bothMiss: 0 },
  }

  const report = buildReport({
    generatedAt: '2026-05-07T12:00:00.000Z',
    config, perQuestion, summary,
  })

  assert.equal(report.config.retrievers.length, 2)
  assert.deepEqual(report.config.hybrid, { overfetch: 20, rrfC: 60 })
  assert.deepEqual(report.summary, summary)
  assert.equal(report.results[0].id, 'rag-001')
  assert.equal(report.results[0].winner, 'hybrid')
  assert.equal(report.results[0].byRetriever.vector.metrics.hit, true)
  assert.deepEqual(report.results[0].byRetriever.vector.metrics.missingExpectedChunkIds, ['x'])
  assert.equal(report.results[0].byRetriever.hybrid.answerReadiness.answerReady, true)
  assert.equal(report.results[0].byRetriever.hybrid.trace.fusion.fusedUniqueCount, 26)
})

test('buildReport works for single-retriever runs (no winner, no hybrid config block)', () => {
  const config = {
    k: 5,
    vectorStoreDirectory: '/tmp/store',
    embedding: { interfaceType: 'transformers', model: 'bge-m3', dtype: 'q8' },
    retrievers: ['vector'],
  }
  const perQuestion = [{
    id: 'rag-001',
    question: 'q?',
    byRetriever: {
      vector: {
        metrics: { scored: true, hit: true, mrr: 1, recallAtK: 1, firstRelevantRank: 1,
                   relevanceType: 'chunk', expectedCount: 1, retrievedRelevantCount: 1,
                   missingExpectedChunkIds: [], missingExpectedNoteIds: [] },
        trace: { traceId: 't', retriever: 'vector', timings: { embedMs: 0, searchMs: 5, totalMs: 5 }, candidates: [] },
      },
    },
  }]
  const summary = {
    questions: 1, scoredQuestions: 1, unscoredQuestions: 0,
    byRetriever: { vector: { hitRateAtK: 1, recallAtK: 1, mrr: 1, latency: { p50Ms: 5, p95Ms: 5, maxMs: 5 } } },
    deltas: [],
    wins: null,
  }
  const report = buildReport({
    generatedAt: '2026-05-07T12:00:00.000Z',
    config, perQuestion, summary,
  })
  assert.equal(report.config.hybrid, undefined)
  assert.equal(report.results[0].winner, undefined)
})

test('buildReport preserves category and G-class rewritten retriever results', () => {
  const config = {
    k: 5,
    vectorStoreDirectory: '/tmp/store',
    embedding: { interfaceType: 'transformers', model: 'bge-m3', dtype: 'q8' },
    retrievers: ['hybrid-rerank'],
  }
  const perQuestion = [{
    id: 'rag-019',
    question: '它的输出维度是多少？',
    category: 'G',
    byRetriever: {
      'hybrid-rerank': {
        metrics: { scored: true, hit: false, mrr: 0, recallAtK: 0 },
        trace: { traceId: 'original' },
      },
    },
    byRetrieverRewritten: {
      'hybrid-rerank': {
        metrics: { scored: true, hit: true, mrr: 1, recallAtK: 1 },
        trace: { traceId: 'rewritten' },
      },
    },
  }]
  const report = buildReport({
    generatedAt: '2026-05-08T12:00:00.000Z',
    config,
    perQuestion,
    summary: { byRetriever: {} },
  })
  assert.equal(report.results[0].category, 'G')
  assert.equal(report.results[0].byRetrieverRewritten['hybrid-rerank'].trace.traceId, 'rewritten')
})

test('formatTerminalSummary renders a vector-vs-hybrid table with delta and wins', () => {
  const summary = {
    questions: 20, scoredQuestions: 18, unscoredQuestions: 2,
    byRetriever: {
      vector: {
        hitRateAtK: 0.61, recallAtK: 0.62, precisionAtK: 0.52, ndcgAtK: 0.53, mapAtK: 0.54, mrr: 0.51,
        answerReadiness: { answerReadyRate: 0.5, pointCoverage: 0.7 },
        latency: { p50Ms: 132, p95Ms: 280 },
      },
      hybrid: {
        hitRateAtK: 0.78, recallAtK: 0.78, precisionAtK: 0.72, ndcgAtK: 0.73, mapAtK: 0.74, mrr: 0.65,
        answerReadiness: { answerReadyRate: 0.72, pointCoverage: 0.86 },
        latency: { p50Ms: 140, p95Ms: 290 },
      },
    },
    deltas: [{ from: 'vector', to: 'hybrid', hitRateAtK: 0.17, recallAtK: 0.16, precisionAtK: 0.20, ndcgAtK: 0.20, mapAtK: 0.20, mrr: 0.14 }],
    wins: { vector: 2, hybrid: 11, tie: 5, bothMiss: 2 },
  }
  const text = formatTerminalSummary(summary, 'docs/rag/eval/latest-report.json')

  assert.match(text, /^RAG Retrieval Eval \(vector vs hybrid\)$/m)
  assert.match(text, /Questions: 20.*Scored: 18.*Unscored: 2/)
  assert.match(text, /vector\s+0\.61\s+0\.62\s+0\.52\s+0\.53\s+0\.54\s+0\.51\s+0\.50\s+0\.70\s+132ms\s+280ms/)
  assert.match(text, /hybrid\s+0\.78\s+0\.78\s+0\.72\s+0\.73\s+0\.74\s+0\.65\s+0\.72\s+0\.86\s+140ms\s+290ms/)
  assert.match(text, /vector->hybrid\s+\+0\.17\s+\+0\.16\s+\+0\.20\s+\+0\.20\s+\+0\.20\s+\+0\.14/)
  assert.match(text, /Wins: hybrid 11, vector 2, tie 5, both-miss 2/)
  assert.match(text, /Report: docs\/rag\/eval\/latest-report\.json/)
})

test('formatTerminalSummary renders single-retriever runs without delta or wins', () => {
  const summary = {
    questions: 1, scoredQuestions: 1, unscoredQuestions: 0,
    byRetriever: {
      vector: { hitRateAtK: 1, recallAtK: 1, mrr: 1, latency: { p50Ms: 16, p95Ms: 16 } },
    },
    deltas: [],
    wins: null,
  }
  const text = formatTerminalSummary(summary, 'r.json')
  assert.match(text, /^RAG Retrieval Eval$/m)
  assert.match(text, /vector\s+1\.00\s+1\.00\s+n\/a\s+n\/a\s+n\/a\s+1\.00\s+n\/a\s+n\/a\s+16ms\s+16ms/)
  assert.equal(text.includes('delta'), false)
  assert.equal(text.includes('Wins:'), false)
})

test('formatTerminalSummary renders n/a for null quality metrics', () => {
  const summary = {
    questions: 1, scoredQuestions: 0, unscoredQuestions: 1,
    byRetriever: {
      vector: { hitRateAtK: null, recallAtK: null, mrr: null, latency: { p50Ms: null, p95Ms: null } },
      hybrid: { hitRateAtK: null, recallAtK: null, mrr: null, latency: { p50Ms: null, p95Ms: null } },
    },
    deltas: [null],
    wins: { vector: 0, hybrid: 0, tie: 0, bothMiss: 0 },
  }
  const text = formatTerminalSummary(summary, 'r.json')
  assert.match(text, /vector\s+n\/a\s+n\/a\s+n\/a\s+n\/a\s+n\/a/)
  assert.equal(text.includes('delta'), false)
})

test('resolveConfigFromEnv exposes retrievers and hybrid params with defaults', () => {
  const cfg = resolveConfigFromEnv({ AIDOC_RAG_VECTOR_STORE: '/x' })
  assert.deepEqual(cfg.retrievers, [
    'vector',
    'hybrid',
    'hybrid-rerank',
    'hybrid-rerank+expand',
    'hybrid-cross-rerank',
    'hybrid-cross-rerank+expand',
    'multi-query',
    'multi-query+expand',
    'multi-query-cross-rerank',
    'multi-query-cross-rerank+expand',
  ])
  assert.deepEqual(cfg.hybrid, { overfetch: 20, rrfC: 60 })
})

test('resolveConfigFromEnv honors AIDOC_RAG_EVAL_RETRIEVERS', () => {
  const cfg = resolveConfigFromEnv({ AIDOC_RAG_VECTOR_STORE: '/x', AIDOC_RAG_EVAL_RETRIEVERS: 'vector' })
  assert.deepEqual(cfg.retrievers, ['vector'])
})

test('validateQuestion accepts category in {A..H}', () => {
  for (const cat of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']) {
    assert.doesNotThrow(() => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      category: cat,
      ...(cat === 'G' ? {
        dialogHistory: [{ role: 'user', content: 'prev' }],
        rewrittenQuery: 'rewritten',
      } : {}),
    }, 0))
  }
})

test('validateQuestion rejects category not in alphabet', () => {
  assert.throws(
    () => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      category: 'Z',
    }, 0),
    /category must be one of/,
  )
})

test('validateQuestion rejects category that is not a string', () => {
  assert.throws(
    () => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      category: 1,
    }, 0),
    /category must be one of/,
  )
})

test('validateQuestion accepts dialogHistory: array of {role, content}', () => {
  assert.doesNotThrow(() => validateQuestion({
    id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
    dialogHistory: [
      { role: 'user', content: 'prev q' },
      { role: 'assistant', content: 'prev a' },
    ],
  }, 0))
})

test('validateQuestion rejects dialogHistory: not an array', () => {
  assert.throws(
    () => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      dialogHistory: 'oops',
    }, 0),
    /dialogHistory must be an array/,
  )
})

test('validateQuestion rejects dialogHistory entry with bad role', () => {
  assert.throws(
    () => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      dialogHistory: [{ role: 'system', content: 'x' }],
    }, 0),
    /dialogHistory.*role must be 'user' or 'assistant'/,
  )
})

test('validateQuestion rejects dialogHistory entry with non-string content', () => {
  assert.throws(
    () => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      dialogHistory: [{ role: 'user', content: 42 }],
    }, 0),
    /dialogHistory.*content must be a string/,
  )
})

test('validateQuestion accepts rewrittenQuery: non-empty string when dialogHistory present', () => {
  assert.doesNotThrow(() => validateQuestion({
    id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
    dialogHistory: [{ role: 'user', content: 'prev' }],
    rewrittenQuery: 'rewritten standalone q',
  }, 0))
})

test('validateQuestion rejects rewrittenQuery: empty string', () => {
  assert.throws(
    () => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      dialogHistory: [{ role: 'user', content: 'prev' }],
      rewrittenQuery: '',
    }, 0),
    /rewrittenQuery must be a non-empty string/,
  )
})

test('validateQuestion rejects rewrittenQuery: not a string', () => {
  assert.throws(
    () => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      dialogHistory: [{ role: 'user', content: 'prev' }],
      rewrittenQuery: 123,
    }, 0),
    /rewrittenQuery must be a non-empty string/,
  )
})

test('validateQuestion rejects rewrittenQuery without dialogHistory', () => {
  assert.throws(
    () => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      rewrittenQuery: 'r',
    }, 0),
    /rewrittenQuery requires dialogHistory/,
  )
})

test('validateQuestion enforces G class has both dialogHistory and rewrittenQuery', () => {
  assert.throws(
    () => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      category: 'G',
    }, 0),
    /category G requires dialogHistory and rewrittenQuery/,
  )
  assert.throws(
    () => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      category: 'G',
      dialogHistory: [{ role: 'user', content: 'prev' }],
    }, 0),
    /category G requires dialogHistory and rewrittenQuery/,
  )
})

test('validateQuestion accepts G class with full dialogHistory + rewrittenQuery', () => {
  assert.doesNotThrow(() => validateQuestion({
    id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
    category: 'G',
    dialogHistory: [{ role: 'user', content: 'prev' }],
    rewrittenQuery: 'rewritten',
  }, 0))
})

test('validateQuestion accepts expandedQueries: non-empty array of non-empty strings', () => {
  assert.doesNotThrow(() => validateQuestion({
    id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
    expandedQueries: ['paraphrase 1', 'paraphrase 2'],
  }, 0))
})

test('validateQuestion rejects expandedQueries: empty array', () => {
  assert.throws(
    () => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      expandedQueries: [],
    }, 0),
    /expandedQueries must be a non-empty array of non-empty strings/,
  )
})

test('validateQuestion rejects expandedQueries: array with empty string', () => {
  assert.throws(
    () => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      expandedQueries: ['ok', ''],
    }, 0),
    /expandedQueries must be a non-empty array of non-empty strings/,
  )
})

test('validateQuestion rejects expandedQueries: not an array', () => {
  assert.throws(
    () => validateQuestion({
      id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: false,
      expandedQueries: 'oops',
    }, 0),
    /expandedQueries must be a non-empty array of non-empty strings/,
  )
})

test('getCategory: explicit category wins over tags', () => {
  const q = { id: 'x', tags: ['exact'], category: 'B' }
  assert.equal(getCategory(q), 'B')
})

test('getCategory: legacy mapping exact -> A', () => {
  assert.equal(getCategory({ id: 'x', tags: ['exact', 'embedding'] }), 'A')
})

test('getCategory: legacy mapping semantic -> B', () => {
  assert.equal(getCategory({ id: 'x', tags: ['semantic', 'profile'] }), 'B')
})

test('getCategory: legacy mapping cross-note -> C', () => {
  assert.equal(getCategory({ id: 'x', tags: ['cross-note', 'hybrid'] }), 'C')
})

test('getCategory: legacy mapping negative -> D', () => {
  assert.equal(getCategory({ id: 'x', tags: ['negative', 'off-topic'] }), 'D')
})

test('getCategory: first matching tag wins (tag scan order matches array order)', () => {
  assert.equal(getCategory({ id: 'x', tags: ['semantic', 'cross-note'] }), 'B')
})

test('getCategory: unknown tag falls back to ?', () => {
  assert.equal(getCategory({ id: 'x', tags: ['random-tag'] }), '?')
})

test('getCategory: missing tags falls back to ?', () => {
  assert.equal(getCategory({ id: 'x' }), '?')
})

function makeResult({ id, category, retrievers }: { id: string; category: string; retrievers: Record<string, unknown> }) {
  return { id, category, byRetriever: retrievers }
}

function makeMetricEntry({
  hit = 1,
  mrr = 1.0,
  recall = 1.0,
  precision = 1.0,
  ndcg = 1.0,
  ap = 1.0,
} = {}) {
  return {
    metrics: {
      hitRateAtK: hit,
      mrr,
      recallAtK: recall,
      precisionAtK: precision,
      ndcgAtK: ndcg,
      averagePrecisionAtK: ap,
      scored: true,
    },
    answerReadiness: { answerReady: true, pointCoverage: 1.0 },
  }
}

test('aggregateByCategory: groups results by category and averages metrics per retriever', () => {
  const results = [
    makeResult({ id: 'a1', category: 'A', retrievers: {
      vector: makeMetricEntry({ mrr: 0.8, precision: 0.5, ndcg: 0.6, ap: 0.7 }),
      hybrid: makeMetricEntry({ mrr: 1.0 }),
    }}),
    makeResult({ id: 'a2', category: 'A', retrievers: {
      vector: makeMetricEntry({ mrr: 0.6, precision: 1.0, ndcg: 0.8, ap: 0.9 }),
      hybrid: makeMetricEntry({ mrr: 0.9 }),
    }}),
    makeResult({ id: 'b1', category: 'B', retrievers: {
      vector: makeMetricEntry({ mrr: 0.4 }),
      hybrid: makeMetricEntry({ mrr: 0.5 }),
    }}),
  ]
  const out = aggregateByCategory(results, ['vector', 'hybrid'])
  assert.equal(out.A.questionCount, 2)
  assert.equal(out.A.byRetriever.vector.mrr, 0.7)
  assert.equal(out.A.byRetriever.vector.precisionAtK, 0.75)
  assert.equal(out.A.byRetriever.vector.ndcgAtK, 0.7)
  assert.equal(out.A.byRetriever.vector.mapAtK, 0.8)
  assert.equal(out.A.byRetriever.hybrid.mrr, 0.95)
  assert.equal(out.B.questionCount, 1)
  assert.equal(out.B.byRetriever.vector.mrr, 0.4)
})

test('aggregateByCategory: omits empty categories', () => {
  const results = [
    makeResult({ id: 'a1', category: 'A', retrievers: { vector: makeMetricEntry() } }),
  ]
  const out = aggregateByCategory(results, ['vector'])
  assert.ok(out.A)
  assert.equal(out.B, undefined)
  assert.equal(out.G, undefined)
})

test('aggregateByCategory: G class includes byRetrieverRewritten when at least one entry has it', () => {
  const results = [
    {
      id: 'g1', category: 'G',
      byRetriever: { vector: makeMetricEntry({ mrr: 0.2 }) },
      byRetrieverRewritten: { vector: makeMetricEntry({ mrr: 0.9 }) },
    },
  ]
  const out = aggregateByCategory(results, ['vector'])
  assert.equal(out.G.questionCount, 1)
  assert.equal(out.G.byRetriever.vector.mrr, 0.2)
  assert.equal(out.G.byRetrieverRewritten.vector.mrr, 0.9)
})

test('aggregateByCategory: skips retriever entries that are missing on a result', () => {
  const results = [
    makeResult({ id: 'a1', category: 'A', retrievers: { vector: makeMetricEntry({ mrr: 0.5 }) } }),
    makeResult({ id: 'a2', category: 'A', retrievers: {
      vector: makeMetricEntry({ mrr: 0.7 }),
      hybrid: makeMetricEntry({ mrr: 0.9 }),
    }}),
  ]
  const out = aggregateByCategory(results, ['vector', 'hybrid'])
  assert.equal(out.A.byRetriever.vector.mrr, 0.6)
  assert.equal(out.A.byRetriever.hybrid.mrr, 0.9)
})

test('mergeCategories: averages metrics across multiple categories', () => {
  const aCat = { questionCount: 2, byRetriever: { vector: { mrr: 0.8, hitRateAtK: 1, recallAtK: 1, answerReadiness: { answerReadyRate: 1, pointCoverage: 1 } } } }
  const bCat = { questionCount: 1, byRetriever: { vector: { mrr: 0.5, hitRateAtK: 0, recallAtK: 0, answerReadiness: { answerReadyRate: 0, pointCoverage: 0 } } } }
  const merged = mergeCategories([aCat, bCat], ['vector'])
  assert.ok(Math.abs(merged.vector.mrr - 0.7) < 1e-9)
})

test('mergeCategories: returns empty object when input is empty', () => {
  const merged = mergeCategories([], ['vector'])
  assert.deepEqual(merged, {})
})

test('buildExpectations: A1 row labels left=hybrid-rerank, right=hybrid-cross-rerank', () => {
  const byCategory = {
    F: {
      questionCount: 3,
      byRetriever: {
        'hybrid-rerank': { mrr: 0.40 },
        'hybrid-cross-rerank': { mrr: 0.65 },
      },
    },
  }
  const out = buildExpectations(byCategory)
  const a1 = out.find((r: { name: string }) => r.name.startsWith('A1'))
  assert.ok(a1)
  assert.equal(a1.left.retriever, 'hybrid-rerank')
  assert.equal(a1.right.retriever, 'hybrid-cross-rerank')
  assert.equal(a1.left.value, 0.40)
  assert.equal(a1.right.value, 0.65)
  assert.ok(Math.abs(a1.delta - 0.25) < 1e-9)
  assert.equal(a1.winner, 'right')
  assert.equal(a1.expectation, 'right')
  assert.equal(a1.met, true)
})

test('buildExpectations: A1 row marks counter-example when heuristic wins', () => {
  const byCategory = {
    F: {
      questionCount: 3,
      byRetriever: {
        'hybrid-rerank': { mrr: 0.70 },
        'hybrid-cross-rerank': { mrr: 0.60 },
      },
    },
  }
  const a1 = buildExpectations(byCategory).find((r: { name: string }) => r.name.startsWith('A1'))
  assert.equal(a1.winner, 'left')
  assert.equal(a1.met, false)
})

test('buildExpectations: A2 row uses original vs rewritten on hybrid-rerank', () => {
  const byCategory = {
    G: {
      questionCount: 3,
      byRetriever: { 'hybrid-rerank': { mrr: 0.20 } },
      byRetrieverRewritten: { 'hybrid-rerank': { mrr: 0.85 } },
    },
  }
  const a2 = buildExpectations(byCategory).find((r: { name: string }) => r.name.startsWith('A2'))
  assert.ok(a2)
  assert.equal(a2.left.variant, 'original')
  assert.equal(a2.right.variant, 'rewritten')
  assert.equal(a2.left.value, 0.20)
  assert.equal(a2.right.value, 0.85)
  assert.equal(a2.winner, 'right')
  assert.equal(a2.met, true)
})

test('buildExpectations: A3 row averages over E and F', () => {
  const byCategory = {
    E: {
      questionCount: 3,
      byRetriever: { hybrid: { mrr: 0.50 }, 'multi-query': { mrr: 0.70 } },
    },
    F: {
      questionCount: 3,
      byRetriever: { hybrid: { mrr: 0.40 }, 'multi-query': { mrr: 0.60 } },
    },
  }
  const a3 = buildExpectations(byCategory).find((r: { name: string }) => r.name.startsWith('A3'))
  assert.ok(a3)
  assert.deepEqual(a3.categories, ['E', 'F'])
  assert.equal(a3.left.retriever, 'hybrid')
  assert.equal(a3.right.retriever, 'multi-query')
  assert.ok(Math.abs(a3.left.value - 0.45) < 1e-9)
  assert.ok(Math.abs(a3.right.value - 0.65) < 1e-9)
  assert.equal(a3.winner, 'right')
  assert.equal(a3.met, true)
})

test('buildExpectations: tie when |delta| < 0.01', () => {
  const byCategory = {
    F: {
      questionCount: 3,
      byRetriever: {
        'hybrid-rerank': { mrr: 0.500 },
        'hybrid-cross-rerank': { mrr: 0.504 },
      },
    },
  }
  const a1 = buildExpectations(byCategory).find((r: { name: string }) => r.name.startsWith('A1'))
  assert.equal(a1.winner, 'tie')
  assert.equal(a1.met, false)
})

test('buildExpectations: handles missing F category gracefully (A1 row absent)', () => {
  const byCategory = {
    G: {
      questionCount: 3,
      byRetriever: { 'hybrid-rerank': { mrr: 0.20 } },
      byRetrieverRewritten: { 'hybrid-rerank': { mrr: 0.80 } },
    },
  }
  const out = buildExpectations(byCategory)
  assert.equal(out.find((r: { name: string }) => r.name.startsWith('A1')), undefined)
  assert.ok(out.find((r: { name: string }) => r.name.startsWith('A2')))
})

test('buildExpectations: handles missing G byRetrieverRewritten gracefully', () => {
  const byCategory = {
    G: {
      questionCount: 3,
      byRetriever: { 'hybrid-rerank': { mrr: 0.20 } },
    },
  }
  const out = buildExpectations(byCategory)
  assert.equal(out.find((r: { name: string }) => r.name.startsWith('A2')), undefined)
})

test('buildExpectations: A3 row works with E only (F missing)', () => {
  const byCategory = {
    E: {
      questionCount: 3,
      byRetriever: { hybrid: { mrr: 0.50 }, 'multi-query': { mrr: 0.70 } },
    },
  }
  const a3 = buildExpectations(byCategory).find((r: { name: string }) => r.name.startsWith('A3'))
  assert.ok(a3)
  assert.deepEqual(a3.categories, ['E'])
  assert.equal(a3.left.value, 0.50)
  assert.ok(Math.abs(a3.right.value - 0.70) < 1e-9)
})

test('validateQuestion accepts category I for cross-chunk context questions', () => {
  assert.doesNotThrow(() => validateQuestion({
    id: 'rag-031',
    question: 'small-to-big 为什么要回填邻块？',
    expectedNoteIds: ['seed-rag-parent-child-context'],
    expectedChunkIds: [],
    mustCite: true,
    category: 'I',
    expectedAnswerPoints: ['小 chunk 保召回精度', '答案上下文完整性'],
  }, 30))
})

test('computeDeltas keeps expand variants adjacent to their base retrievers', () => {
  const deltas = computeDeltas({
    vector: { hitRateAtK: 0.5, recallAtK: 0.5, mrr: 0.5 },
    hybrid: { hitRateAtK: 0.5, recallAtK: 0.5, mrr: 0.5 },
    'hybrid-rerank+expand': { hitRateAtK: 0.7, recallAtK: 0.7, mrr: 0.7 },
    'hybrid-rerank': { hitRateAtK: 0.6, recallAtK: 0.6, mrr: 0.6 },
  })
  assert.deepEqual(deltas.map((d: { from: string; to: string } | null) => d && `${d.from}->${d.to}`), [
    'vector->hybrid',
    'hybrid->hybrid-rerank',
    'hybrid-rerank->hybrid-rerank+expand',
  ])
})

test('buildExpectations adds A4 expansion lift on I class PointCov', () => {
  const expectations = buildExpectations({
    I: {
      questionCount: 2,
      byRetriever: {
        'hybrid-rerank': {
          mrr: 1,
          answerReadiness: { pointCoverage: 0.5 },
        },
        'hybrid-rerank+expand': {
          mrr: 1,
          answerReadiness: { pointCoverage: 1 },
        },
      },
    },
  })

  const a4 = expectations.find((item: { name: string }) => item.name === 'A4 context expansion lift on I class')
  assert.equal(a4.metric, 'PointCov')
  assert.equal(a4.left.retriever, 'hybrid-rerank')
  assert.equal(a4.right.retriever, 'hybrid-rerank+expand')
  assert.equal(a4.delta, 0.5)
  assert.equal(a4.met, true)
})
