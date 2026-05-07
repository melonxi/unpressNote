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
