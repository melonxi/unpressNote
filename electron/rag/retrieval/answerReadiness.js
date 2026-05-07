function compactText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

function normalizeText(value) {
  return compactText(value).toLowerCase()
}

function getMetadata(candidate) {
  return candidate?.metadata || {}
}

function getNoteId(candidate) {
  const metadata = getMetadata(candidate)
  return metadata.noteId || metadata.noteid || ''
}

function getChunkId(candidate) {
  const metadata = getMetadata(candidate)
  return metadata.chunkId || metadata.chunkid || ''
}

function hasExpectedSource(question, candidates) {
  const expectedChunkIds = Array.isArray(question.expectedChunkIds) ? question.expectedChunkIds : []
  const expectedNoteIds = Array.isArray(question.expectedNoteIds) ? question.expectedNoteIds : []

  if (expectedChunkIds.length === 0 && expectedNoteIds.length === 0) return false

  const chunkSet = new Set(expectedChunkIds)
  const noteSet = new Set(expectedNoteIds)
  return candidates.some((candidate) => (
    (chunkSet.size > 0 && chunkSet.has(getChunkId(candidate))) ||
    (noteSet.size > 0 && noteSet.has(getNoteId(candidate)))
  ))
}

function computeAnswerReadiness({ question, candidates, k }) {
  const limited = Array.isArray(candidates) ? candidates.slice(0, k) : []
  const expectedPoints = Array.isArray(question?.expectedAnswerPoints)
    ? question.expectedAnswerPoints.filter((point) => typeof point === 'string' && point.trim())
    : []
  const hasExpectedAnswer = expectedPoints.length > 0
  const hasExpectedSourceIds = (
    Array.isArray(question?.expectedChunkIds) && question.expectedChunkIds.length > 0
  ) || (
    Array.isArray(question?.expectedNoteIds) && question.expectedNoteIds.length > 0
  )

  if (!hasExpectedAnswer && !hasExpectedSourceIds) {
    return {
      id: question?.id,
      scored: false,
      answerReady: false,
      citationReady: false,
      sourceReady: false,
      pointCoverage: null,
      foundAnswerPoints: [],
      missingAnswerPoints: [],
    }
  }

  const evidenceText = normalizeText(limited.map((candidate) => candidate?.pageContent || '').join('\n'))
  const foundAnswerPoints = []
  const missingAnswerPoints = []

  for (const point of expectedPoints) {
    if (evidenceText.includes(normalizeText(point))) {
      foundAnswerPoints.push(point)
    } else {
      missingAnswerPoints.push(point)
    }
  }

  const pointCoverage = expectedPoints.length === 0
    ? null
    : foundAnswerPoints.length / expectedPoints.length
  const sourceReady = hasExpectedSource(question, limited)
  const citationReady = !question?.mustCite || sourceReady
  const answerReady = sourceReady && (pointCoverage === null || pointCoverage === 1)

  return {
    id: question?.id,
    scored: true,
    answerReady,
    citationReady,
    sourceReady,
    pointCoverage,
    foundAnswerPoints,
    missingAnswerPoints,
  }
}

function mean(values) {
  if (!Array.isArray(values) || values.length === 0) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function aggregateAnswerReadiness(perQuestion) {
  const list = Array.isArray(perQuestion) ? perQuestion.filter(Boolean) : []
  const scored = list.filter((item) => item.scored)

  return {
    questions: list.length,
    scoredQuestions: scored.length,
    unscoredQuestions: list.length - scored.length,
    answerReadyRate: scored.length === 0
      ? null
      : scored.filter((item) => item.answerReady).length / scored.length,
    citationReadyRate: scored.length === 0
      ? null
      : scored.filter((item) => item.citationReady).length / scored.length,
    pointCoverage: mean(scored
      .map((item) => item.pointCoverage)
      .filter((value) => value != null)),
  }
}

module.exports = {
  compactText,
  normalizeText,
  computeAnswerReadiness,
  aggregateAnswerReadiness,
}
