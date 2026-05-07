const test = require('node:test')
const assert = require('node:assert/strict')

const {
  validateQuestion,
  validateQuestions,
  resolveConfigFromEnv,
} = require('./rag-eval-retrieval-lib')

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
  assert.equal(config.embedding.interfaceType, 'ollama')
  assert.equal(config.embedding.model, 'bge-m3')
  assert.equal(config.embedding.baseUrl, 'http://localhost:11434')
  assert.equal(config.k, 5)
})

test('resolveConfigFromEnv honors explicit overrides', () => {
  const config = resolveConfigFromEnv({
    AIDOC_RAG_VECTOR_STORE: '/x',
    AIDOC_RAG_EVAL_QUESTIONS: 'custom/q.json',
    AIDOC_RAG_EVAL_REPORT: 'custom/r.json',
    OLLAMA_EMBEDDING_MODEL: 'nomic-embed-text',
    OLLAMA_BASE_URL: 'http://other:11434',
  })
  assert.equal(config.questionsPath, 'custom/q.json')
  assert.equal(config.reportPath, 'custom/r.json')
  assert.equal(config.embedding.model, 'nomic-embed-text')
  assert.equal(config.embedding.baseUrl, 'http://other:11434')
})

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { writeProfile } = require('../electron/embedding/indexProfile')
const { assertEvalProfileMatchesIndex } = require('./rag-eval-retrieval-lib')

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-rag-eval-lib-'))
}

test('assertEvalProfileMatchesIndex fails when index profile is missing', () => {
  const dir = makeTempDir()
  try {
    assert.throws(() => assertEvalProfileMatchesIndex({
      vectorStoreDirectory: dir,
      embedding: { interfaceType: 'ollama', model: 'bge-m3' },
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
      schemaVersion: 2,
      embeddingProvider: 'ollama',
      embeddingModel: 'bge-m3',
      embeddingDim: 1024,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    assert.throws(() => assertEvalProfileMatchesIndex({
      vectorStoreDirectory: dir,
      embedding: { interfaceType: 'ollama', model: 'nomic-embed-text' },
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
      schemaVersion: 2,
      embeddingProvider: 'ollama',
      embeddingModel: 'bge-m3',
      embeddingDim: 1024,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    const result = assertEvalProfileMatchesIndex({
      vectorStoreDirectory: dir,
      embedding: { interfaceType: 'ollama', model: 'bge-m3' },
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
} = require('./rag-eval-retrieval-lib')

test('buildReport keeps full per-question metrics including missing ids', () => {
  const config = {
    k: 5,
    vectorStoreDirectory: '/tmp/store',
    embedding: { interfaceType: 'ollama', model: 'bge-m3', baseUrl: 'http://localhost:11434' },
  }
  const perQuestion = [{
    id: 'rag-001',
    scored: true,
    relevanceType: 'chunk',
    hit: true,
    recallAtK: 0.5,
    mrr: 1,
    firstRelevantRank: 1,
    expectedCount: 2,
    retrievedRelevantCount: 1,
    missingExpectedChunkIds: ['n1:0004:cafe1234'],
    missingExpectedNoteIds: [],
  }]
  const traces = [{
    traceId: 'rt-20260507-rag-001',
    query: 'q?',
    timings: { embedMs: 10, searchMs: 5, totalMs: 16 },
    candidates: [{
      rank: 1, noteId: 'n1', chunkId: 'n1:0001:abcd',
      headingPath: ['A'], blockType: 'paragraph',
      distance: 0.1, displaySimilarity: 0.9,
      contentHash: 'abcd', preview: 'preview',
    }],
  }]
  const summary = {
    questions: 1, scoredQuestions: 1, unscoredQuestions: 0,
    hitRateAtK: 1, recallAtK: 0.5, mrr: 1,
    latency: { p50Ms: 16, p95Ms: 16, maxMs: 16 },
  }

  const report = buildReport({
    generatedAt: '2026-05-07T12:00:00.000Z',
    config, perQuestion, traces, summary,
  })

  assert.equal(report.generatedAt, '2026-05-07T12:00:00.000Z')
  assert.equal(report.config.k, 5)
  assert.equal(report.config.embedding.provider, 'ollama')
  assert.deepEqual(report.summary, summary)

  const result = report.results[0]
  assert.equal(result.id, 'rag-001')
  assert.equal(result.question, 'q?')
  assert.equal(result.metrics.expectedCount, 2)
  assert.equal(result.metrics.retrievedRelevantCount, 1)
  assert.deepEqual(result.metrics.missingExpectedChunkIds, ['n1:0004:cafe1234'])
  assert.deepEqual(result.metrics.missingExpectedNoteIds, [])
  assert.equal(result.trace.traceId, 'rt-20260507-rag-001')
  assert.equal(result.trace.candidates[0].chunkId, 'n1:0001:abcd')
})

test('formatTerminalSummary emits stable lines including report path', () => {
  const summary = {
    questions: 20, scoredQuestions: 18, unscoredQuestions: 2,
    hitRateAtK: 0.78, recallAtK: 0.72, mrr: 0.51,
    latency: { p50Ms: 132, p95Ms: 280, maxMs: 410 },
  }
  const text = formatTerminalSummary(summary, 'docs/rag/eval/latest-report.json')

  assert.match(text, /^RAG Retrieval Eval$/m)
  assert.match(text, /Questions: 20/)
  assert.match(text, /Scored: 18/)
  assert.match(text, /Unscored: 2/)
  assert.match(text, /Hit@5: 0\.78/)
  assert.match(text, /Recall@5: 0\.72/)
  assert.match(text, /MRR: 0\.51/)
  assert.match(text, /Latency p50\/p95: 132ms \/ 280ms/)
  assert.match(text, /Report: docs\/rag\/eval\/latest-report\.json/)
})

test('formatTerminalSummary handles null quality metrics', () => {
  const summary = {
    questions: 1, scoredQuestions: 0, unscoredQuestions: 1,
    hitRateAtK: null, recallAtK: null, mrr: null,
    latency: { p50Ms: null, p95Ms: null, maxMs: null },
  }
  const text = formatTerminalSummary(summary, 'r.json')
  assert.match(text, /Hit@5: n\/a/)
  assert.match(text, /Latency p50\/p95: n\/a \/ n\/a/)
})
