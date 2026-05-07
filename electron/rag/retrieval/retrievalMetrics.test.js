const test = require('node:test')
const assert = require('node:assert/strict')

const { computeQuestionMetrics } = require('./retrievalMetrics')

function candidate(rank, { chunkId, noteId }) {
  return {
    rank,
    distance: 0.1 * rank,
    displaySimilarity: 1 - 0.1 * rank,
    pageContent: 'preview',
    metadata: {
      noteId,
      source: 'note',
      timestamp: 0,
      chunkIndex: rank - 1,
      chunkId,
      headingPath: [],
      blockType: 'paragraph',
      tokenEstimate: 0,
      contentHash: chunkId.split(':').pop(),
    },
  }
}

test('chunk-level relevance computes hit, recall, mrr and missing chunk ids', () => {
  const question = {
    id: 'q1',
    expectedChunkIds: ['n1:0001:aaaa', 'n1:0002:bbbb'],
    expectedNoteIds: [],
  }
  const candidates = [
    candidate(1, { chunkId: 'n1:0009:zzzz', noteId: 'n1' }),
    candidate(2, { chunkId: 'n1:0001:aaaa', noteId: 'n1' }),
    candidate(3, { chunkId: 'n2:0003:cccc', noteId: 'n2' }),
  ]

  const result = computeQuestionMetrics({ question, candidates, k: 5 })

  assert.equal(result.scored, true)
  assert.equal(result.relevanceType, 'chunk')
  assert.equal(result.hit, true)
  assert.equal(result.recallAtK, 0.5)
  assert.equal(result.mrr, 0.5)
  assert.equal(result.firstRelevantRank, 2)
  assert.equal(result.expectedCount, 2)
  assert.equal(result.retrievedRelevantCount, 1)
  assert.deepEqual(result.missingExpectedChunkIds, ['n1:0002:bbbb'])
  assert.deepEqual(result.missingExpectedNoteIds, [])
})

test('falls back to note-level relevance when no chunk ids expected', () => {
  const question = {
    id: 'q-note',
    expectedChunkIds: [],
    expectedNoteIds: ['n1', 'n2'],
  }
  const candidates = [
    candidate(1, { chunkId: 'n1:0001:aaaa', noteId: 'n1' }),
    candidate(2, { chunkId: 'n3:0001:dddd', noteId: 'n3' }),
  ]

  const result = computeQuestionMetrics({ question, candidates, k: 5 })

  assert.equal(result.relevanceType, 'note')
  assert.equal(result.hit, true)
  assert.equal(result.recallAtK, 0.5)
  assert.equal(result.mrr, 1)
  assert.equal(result.firstRelevantRank, 1)
  assert.deepEqual(result.missingExpectedNoteIds, ['n2'])
  assert.deepEqual(result.missingExpectedChunkIds, [])
})

test('marks question without expected ids as unscored', () => {
  const question = { id: 'q-empty', expectedChunkIds: [], expectedNoteIds: [] }
  const result = computeQuestionMetrics({ question, candidates: [], k: 5 })

  assert.equal(result.scored, false)
  assert.equal(result.relevanceType, null)
  assert.equal(result.recallAtK, null)
  assert.equal(result.mrr, null)
  assert.equal(result.firstRelevantRank, null)
})

test('miss sets firstRelevantRank to null and mrr to 0', () => {
  const question = {
    id: 'q-miss',
    expectedChunkIds: ['only:one:zzzz'],
    expectedNoteIds: [],
  }
  const candidates = [
    candidate(1, { chunkId: 'other:0001:aaaa', noteId: 'other' }),
  ]
  const result = computeQuestionMetrics({ question, candidates, k: 5 })

  assert.equal(result.scored, true)
  assert.equal(result.hit, false)
  assert.equal(result.firstRelevantRank, null)
  assert.equal(result.mrr, 0)
  assert.equal(result.recallAtK, 0)
})
