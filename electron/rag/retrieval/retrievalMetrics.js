function getMetadata(candidate) {
  return candidate?.metadata || {}
}

function getChunkId(candidate) {
  const metadata = getMetadata(candidate)
  return metadata.chunkId || metadata.chunkid || null
}

function getNoteId(candidate) {
  const metadata = getMetadata(candidate)
  return metadata.noteId || metadata.noteid || null
}

function makeKey(type, id) {
  return `${type}:${id}`
}

function addJudgment(profile, { type, id, grade }) {
  if (!id) return
  const key = makeKey(type, id)
  const numericGrade = Number(grade)
  const safeGrade = Number.isFinite(numericGrade) ? Math.max(0, numericGrade) : 0
  const existing = profile.gradesByKey.get(key)
  if (existing == null || safeGrade > existing) {
    profile.gradesByKey.set(key, safeGrade)
  }
  if (safeGrade > 0) {
    profile.positiveKeys.add(key)
  }
}

function buildRelevanceProfile(question) {
  const profile = {
    relevanceType: null,
    positiveKeys: new Set(),
    gradesByKey: new Map(),
    expectedChunkIds: Array.isArray(question.expectedChunkIds) ? question.expectedChunkIds : [],
    expectedNoteIds: Array.isArray(question.expectedNoteIds) ? question.expectedNoteIds : [],
  }

  if (Array.isArray(question.relevanceJudgments) && question.relevanceJudgments.length > 0) {
    for (const judgment of question.relevanceJudgments) {
      if (judgment?.chunkId) {
        addJudgment(profile, { type: 'chunk', id: judgment.chunkId, grade: judgment.grade })
      }
      if (judgment?.noteId) {
        addJudgment(profile, { type: 'note', id: judgment.noteId, grade: judgment.grade })
      }
    }
    if (profile.positiveKeys.size > 0) {
      profile.relevanceType = 'judgment'
      return profile
    }
  }

  if (profile.expectedChunkIds.length > 0) {
    profile.relevanceType = 'chunk'
    for (const id of profile.expectedChunkIds) {
      addJudgment(profile, { type: 'chunk', id, grade: 1 })
    }
    return profile
  }

  if (profile.expectedNoteIds.length > 0) {
    profile.relevanceType = 'note'
    for (const id of profile.expectedNoteIds) {
      addJudgment(profile, { type: 'note', id, grade: 1 })
    }
    return profile
  }

  return profile
}

function candidateRelevance(profile, candidate) {
  const matches = []
  const chunkId = getChunkId(candidate)
  const noteId = getNoteId(candidate)
  if (chunkId) matches.push(makeKey('chunk', chunkId))
  if (noteId) matches.push(makeKey('note', noteId))

  let best = null
  for (const key of matches) {
    const grade = profile.gradesByKey.get(key)
    if (grade == null) continue
    if (!best || grade > best.grade) {
      best = { key, grade }
    }
  }
  return best
}

function dcg(grades) {
  let sum = 0
  for (let i = 0; i < grades.length; i += 1) {
    const grade = grades[i]
    if (grade <= 0) continue
    sum += ((2 ** grade) - 1) / Math.log2(i + 2)
  }
  return sum
}

function computeQuestionMetrics({ question, candidates, k }) {
  const profile = buildRelevanceProfile(question)

  if (!profile.relevanceType) {
    return {
      id: question.id,
      scored: false,
      relevanceType: null,
      hit: false,
      recallAtK: null,
      mrr: null,
      precisionAtK: null,
      ndcgAtK: null,
      averagePrecisionAtK: null,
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
  let relevantAtRankCount = 0
  let precisionSum = 0
  const retrievedGrades = []

  for (let i = 0; i < limited.length; i++) {
    const candidate = limited[i]
    const relevance = candidateRelevance(profile, candidate)
    const isNewRelevant = relevance && relevance.grade > 0 && !matched.has(relevance.key)
    if (isNewRelevant) {
      matched.add(relevance.key)
      relevantAtRankCount += 1
      precisionSum += relevantAtRankCount / (i + 1)
      if (firstRelevantRank === null) firstRelevantRank = i + 1
    }
    retrievedGrades.push(isNewRelevant ? relevance.grade : 0)
  }

  const missingExpectedChunkIds = profile.relevanceType === 'chunk'
    ? profile.expectedChunkIds.filter((id) => !matched.has(makeKey('chunk', id)))
    : []
  const missingExpectedNoteIds = profile.relevanceType === 'note'
    ? profile.expectedNoteIds.filter((id) => !matched.has(makeKey('note', id)))
    : []

  const expectedCount = profile.positiveKeys.size
  const retrievedRelevantCount = matched.size
  const idealGrades = [...profile.positiveKeys]
    .map((key) => profile.gradesByKey.get(key) || 0)
    .sort((a, b) => b - a)
    .slice(0, k)
  const idealDcg = dcg(idealGrades)
  const kDenominator = Number.isFinite(k) && k > 0 ? k : limited.length

  return {
    id: question.id,
    scored: true,
    relevanceType: profile.relevanceType,
    hit: retrievedRelevantCount > 0,
    recallAtK: retrievedRelevantCount / expectedCount,
    mrr: firstRelevantRank ? 1 / firstRelevantRank : 0,
    precisionAtK: kDenominator > 0 ? relevantAtRankCount / kDenominator : null,
    ndcgAtK: idealDcg > 0 ? dcg(retrievedGrades) / idealDcg : null,
    averagePrecisionAtK: expectedCount > 0 ? precisionSum / expectedCount : null,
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

function meanMetric(arr, key) {
  const values = arr
    .map((item) => item[key])
    .filter((value) => value != null)
  if (values.length === 0) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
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
    precisionAtK: meanMetric(scored, 'precisionAtK'),
    ndcgAtK: meanMetric(scored, 'ndcgAtK'),
    mapAtK: meanMetric(scored, 'averagePrecisionAtK'),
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
