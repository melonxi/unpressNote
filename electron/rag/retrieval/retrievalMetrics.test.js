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

test('legacy expected ids compute precision, nDCG and average precision at k', () => {
  const question = {
    id: 'q-ranking',
    expectedChunkIds: ['n1:0001:aaaa', 'n1:0002:bbbb'],
    expectedNoteIds: [],
  }
  const candidates = [
    candidate(1, { chunkId: 'n9:0001:zzzz', noteId: 'n9' }),
    candidate(2, { chunkId: 'n1:0001:aaaa', noteId: 'n1' }),
    candidate(3, { chunkId: 'n1:0002:bbbb', noteId: 'n1' }),
  ]

  const result = computeQuestionMetrics({ question, candidates, k: 3 })

  assert.equal(result.precisionAtK, 2 / 3)
  assert.equal(result.averagePrecisionAtK, ((1 / 2) + (2 / 3)) / 2)
  const dcg = (1 / Math.log2(2 + 1)) + (1 / Math.log2(3 + 1))
  const idcg = 1 + (1 / Math.log2(2 + 1))
  assert.ok(Math.abs(result.ndcgAtK - (dcg / idcg)) < 1e-12)
})

test('graded relevanceJudgments drive binary precision and graded nDCG', () => {
  const question = {
    id: 'q-judged',
    expectedChunkIds: [],
    expectedNoteIds: [],
    relevanceJudgments: [
      { chunkId: 'n1:0001:aaaa', grade: 3 },
      { noteId: 'n2', grade: 1 },
      { chunkId: 'n9:0001:zzzz', grade: 0, label: 'hard-negative' },
    ],
  }
  const candidates = [
    candidate(1, { chunkId: 'n9:0001:zzzz', noteId: 'n9' }),
    candidate(2, { chunkId: 'n1:0001:aaaa', noteId: 'n1' }),
    candidate(3, { chunkId: 'n2:0001:cccc', noteId: 'n2' }),
  ]

  const result = computeQuestionMetrics({ question, candidates, k: 3 })

  assert.equal(result.scored, true)
  assert.equal(result.relevanceType, 'judgment')
  assert.equal(result.expectedCount, 2)
  assert.equal(result.retrievedRelevantCount, 2)
  assert.equal(result.precisionAtK, 2 / 3)
  assert.equal(result.averagePrecisionAtK, ((1 / 2) + (2 / 3)) / 2)
  const dcg = ((2 ** 3 - 1) / Math.log2(2 + 1)) + ((2 ** 1 - 1) / Math.log2(3 + 1))
  const idcg = (2 ** 3 - 1) + ((2 ** 1 - 1) / Math.log2(2 + 1))
  assert.ok(Math.abs(result.ndcgAtK - (dcg / idcg)) < 1e-12)
})

const { aggregateMetrics, percentile } = require('./retrievalMetrics')

test('aggregate uses macro-average over scored questions only', () => {
  const perQuestion = [
    { id: 'a', scored: true,  hit: true,  recallAtK: 1,   mrr: 1,   precisionAtK: 1,   ndcgAtK: 1,   averagePrecisionAtK: 1   },
    { id: 'b', scored: true,  hit: false, recallAtK: 0,   mrr: 0,   precisionAtK: 0,   ndcgAtK: 0,   averagePrecisionAtK: 0   },
    { id: 'c', scored: true,  hit: true,  recallAtK: 0.5, mrr: 0.5, precisionAtK: 0.5, ndcgAtK: 0.5, averagePrecisionAtK: 0.5 },
    { id: 'd', scored: false, hit: false, recallAtK: null, mrr: null },
  ]
  const summary = aggregateMetrics({
    perQuestion,
    latencies: [10, 20, 30, 40],
  })

  assert.equal(summary.questions, 4)
  assert.equal(summary.scoredQuestions, 3)
  assert.equal(summary.unscoredQuestions, 1)
  assert.equal(summary.hitRateAtK, 2 / 3)
  assert.equal(summary.recallAtK, (1 + 0 + 0.5) / 3)
  assert.equal(summary.mrr, (1 + 0 + 0.5) / 3)
  assert.equal(summary.precisionAtK, (1 + 0 + 0.5) / 3)
  assert.equal(summary.ndcgAtK, (1 + 0 + 0.5) / 3)
  assert.equal(summary.mapAtK, (1 + 0 + 0.5) / 3)
})

test('aggregate returns null quality metrics when no questions are scored', () => {
  const summary = aggregateMetrics({
    perQuestion: [{ id: 'x', scored: false }],
    latencies: [12],
  })

  assert.equal(summary.scoredQuestions, 0)
  assert.equal(summary.hitRateAtK, null)
  assert.equal(summary.recallAtK, null)
  assert.equal(summary.mrr, null)
  assert.equal(summary.latency.maxMs, 12)
})

test('percentile uses nearest-rank: sorted[ceil(p*n)-1]', () => {
  const values = [10, 20, 30, 40, 50]
  assert.equal(percentile(values, 0.5),  values[Math.ceil(0.5 * 5) - 1])  // 30
  assert.equal(percentile(values, 0.95), values[Math.ceil(0.95 * 5) - 1]) // 50
  assert.equal(percentile([], 0.5), null)
  assert.equal(percentile([42], 0.95), 42)
})

test('aggregate latency covers all questions, scored or not', () => {
  const summary = aggregateMetrics({
    perQuestion: [
      { id: 'a', scored: true,  recallAtK: 1, mrr: 1, hit: true  },
      { id: 'b', scored: false, recallAtK: null, mrr: null, hit: false },
    ],
    latencies: [100, 300],
  })
  assert.equal(summary.latency.p50Ms, 100)
  assert.equal(summary.latency.p95Ms, 300)
  assert.equal(summary.latency.maxMs, 300)
})
