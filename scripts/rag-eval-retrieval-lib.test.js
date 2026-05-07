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
