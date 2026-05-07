function computeQuestionMetrics({ question, candidates, k }) {
  const expectedChunkIds = Array.isArray(question.expectedChunkIds) ? question.expectedChunkIds : []
  const expectedNoteIds = Array.isArray(question.expectedNoteIds) ? question.expectedNoteIds : []

  let relevanceType = null
  let expectedSet = null

  if (expectedChunkIds.length > 0) {
    relevanceType = 'chunk'
    expectedSet = new Set(expectedChunkIds)
  } else if (expectedNoteIds.length > 0) {
    relevanceType = 'note'
    expectedSet = new Set(expectedNoteIds)
  }

  if (!expectedSet) {
    return {
      id: question.id,
      scored: false,
      relevanceType: null,
      hit: false,
      recallAtK: null,
      mrr: null,
      firstRelevantRank: null,
      expectedCount: 0,
      retrievedRelevantCount: 0,
      missingExpectedChunkIds: [],
      missingExpectedNoteIds: [],
    }
  }

  const limited = Array.isArray(candidates) ? candidates.slice(0, k) : []
  const matched = new Set()
  let firstRelevantRank = null

  for (let i = 0; i < limited.length; i++) {
    const candidate = limited[i]
    const id = relevanceType === 'chunk'
      ? candidate?.metadata?.chunkId
      : candidate?.metadata?.noteId
    if (id != null && expectedSet.has(id) && !matched.has(id)) {
      matched.add(id)
      if (firstRelevantRank === null) firstRelevantRank = i + 1
    }
  }

  const missingExpectedChunkIds = relevanceType === 'chunk'
    ? expectedChunkIds.filter((id) => !matched.has(id))
    : []
  const missingExpectedNoteIds = relevanceType === 'note'
    ? expectedNoteIds.filter((id) => !matched.has(id))
    : []

  const expectedCount = expectedSet.size
  const retrievedRelevantCount = matched.size

  return {
    id: question.id,
    scored: true,
    relevanceType,
    hit: retrievedRelevantCount > 0,
    recallAtK: retrievedRelevantCount / expectedCount,
    mrr: firstRelevantRank ? 1 / firstRelevantRank : 0,
    firstRelevantRank,
    expectedCount,
    retrievedRelevantCount,
    missingExpectedChunkIds,
    missingExpectedNoteIds,
  }
}

function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.max(0, Math.ceil(p * sorted.length) - 1)
  return sorted[index]
}

function meanBy(arr, key) {
  if (arr.length === 0) return null
  let sum = 0
  for (const item of arr) sum += item[key]
  return sum / arr.length
}

function aggregateMetrics({ perQuestion, latencies }) {
  const list = Array.isArray(perQuestion) ? perQuestion : []
  const scored = list.filter((m) => m && m.scored)
  const lat = Array.isArray(latencies) ? latencies : []

  return {
    questions: list.length,
    scoredQuestions: scored.length,
    unscoredQuestions: list.length - scored.length,
    hitRateAtK: scored.length === 0
      ? null
      : scored.filter((m) => m.hit).length / scored.length,
    recallAtK: meanBy(scored, 'recallAtK'),
    mrr: meanBy(scored, 'mrr'),
    latency: {
      p50Ms: percentile(lat, 0.5),
      p95Ms: percentile(lat, 0.95),
      maxMs: lat.length === 0 ? null : Math.max(...lat),
    },
  }
}

module.exports = {
  computeQuestionMetrics,
  aggregateMetrics,
  percentile,
}
