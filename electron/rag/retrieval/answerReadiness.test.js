const test = require('node:test')
const assert = require('node:assert/strict')

const {
  computeAnswerReadiness,
  aggregateAnswerReadiness,
} = require('./answerReadiness')

function candidate({ noteId, chunkId, text }) {
  return {
    pageContent: text,
    metadata: { noteId, chunkId, headingPath: [] },
  }
}

test('computeAnswerReadiness checks expected answer points in retrieved evidence', () => {
  const result = computeAnswerReadiness({
    question: {
      id: 'rag-001',
      mustCite: true,
      expectedNoteIds: ['note-rag'],
      expectedChunkIds: [],
      expectedAnswerPoints: ['bge-m3', 'Ollama /api/embed'],
    },
    candidates: [
      candidate({
        noteId: 'note-rag',
        chunkId: 'chunk-1',
        text: '当前 RAG embedding 使用 bge-m3，并通过 Ollama /api/embed 生成向量。',
      }),
    ],
    k: 5,
  })

  assert.equal(result.scored, true)
  assert.equal(result.pointCoverage, 1)
  assert.deepEqual(result.foundAnswerPoints, ['bge-m3', 'Ollama /api/embed'])
  assert.deepEqual(result.missingAnswerPoints, [])
  assert.equal(result.sourceReady, true)
  assert.equal(result.citationReady, true)
  assert.equal(result.answerReady, true)
})

test('computeAnswerReadiness reports missing answer points even when source is retrieved', () => {
  const result = computeAnswerReadiness({
    question: {
      id: 'rag-002',
      mustCite: true,
      expectedNoteIds: ['note-rag'],
      expectedChunkIds: [],
      expectedAnswerPoints: ['rag_vectors', 'chunkid'],
    },
    candidates: [
      candidate({
        noteId: 'note-rag',
        chunkId: 'chunk-1',
        text: 'LanceDB 表名是 rag_vectors。',
      }),
    ],
    k: 5,
  })

  assert.equal(result.pointCoverage, 0.5)
  assert.deepEqual(result.foundAnswerPoints, ['rag_vectors'])
  assert.deepEqual(result.missingAnswerPoints, ['chunkid'])
  assert.equal(result.sourceReady, true)
  assert.equal(result.citationReady, true)
  assert.equal(result.answerReady, false)
})

test('computeAnswerReadiness leaves negative questions unscored', () => {
  const result = computeAnswerReadiness({
    question: {
      id: 'rag-negative',
      mustCite: false,
      expectedNoteIds: [],
      expectedChunkIds: [],
      expectedAnswerPoints: [],
    },
    candidates: [],
    k: 5,
  })

  assert.equal(result.scored, false)
  assert.equal(result.pointCoverage, null)
  assert.equal(result.answerReady, false)
})

test('aggregateAnswerReadiness averages scored questions', () => {
  const summary = aggregateAnswerReadiness([
    { scored: true, answerReady: true, citationReady: true, pointCoverage: 1 },
    { scored: true, answerReady: false, citationReady: true, pointCoverage: 0.5 },
    { scored: false, answerReady: false, citationReady: false, pointCoverage: null },
  ])

  assert.equal(summary.scoredQuestions, 2)
  assert.equal(summary.answerReadyRate, 0.5)
  assert.equal(summary.citationReadyRate, 1)
  assert.equal(summary.pointCoverage, 0.75)
})
