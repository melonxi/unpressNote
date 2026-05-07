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

module.exports = {
  computeQuestionMetrics,
}
