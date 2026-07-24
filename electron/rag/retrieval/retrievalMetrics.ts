import type { RagCandidate } from './types'

type RelevanceType = 'chunk' | 'note' | 'judgment' | null
type JudgmentType = 'chunk' | 'note'

interface RelevanceJudgment {
  chunkId?: unknown
  noteId?: unknown
  grade?: unknown
}

interface EvaluationQuestion {
  id?: unknown
  expectedChunkIds?: unknown
  expectedNoteIds?: unknown
  relevanceJudgments?: unknown
}

interface RelevanceProfile {
  relevanceType: RelevanceType
  positiveKeys: Set<string>
  gradesByKey: Map<string, number>
  expectedChunkIds: unknown[]
  expectedNoteIds: unknown[]
}

interface CandidateRelevance { key: string; grade: number }

export interface QuestionMetrics {
  id: unknown
  scored: boolean
  relevanceType: RelevanceType
  hit: boolean
  recallAtK: number | null
  mrr: number | null
  precisionAtK: number | null
  ndcgAtK: number | null
  averagePrecisionAtK: number | null
  firstRelevantRank: number | null
  expectedCount: number
  retrievedRelevantCount: number
  missingExpectedChunkIds: unknown[]
  missingExpectedNoteIds: unknown[]
}

function getMetadata(candidate: RagCandidate | null | undefined) {
  return candidate?.metadata || {}
}

function getChunkId(candidate: RagCandidate | null | undefined): unknown {
  const metadata = getMetadata(candidate)
  return metadata.chunkId || metadata.chunkid || null
}

function getNoteId(candidate: RagCandidate | null | undefined): unknown {
  const metadata = getMetadata(candidate)
  return metadata.noteId || metadata.noteid || null
}

function makeKey(type: JudgmentType, id: unknown): string {
  return `${type}:${id}`
}

function addJudgment(profile: RelevanceProfile, { type, id, grade }: { type: JudgmentType; id: unknown; grade: unknown }): void {
  if (!id) return
  const key = makeKey(type, id)
  const numericGrade = Number(grade)
  const safeGrade = Number.isFinite(numericGrade) ? Math.max(0, numericGrade) : 0
  const existing = profile.gradesByKey.get(key)
  if (existing == null || safeGrade > existing) profile.gradesByKey.set(key, safeGrade)
  if (safeGrade > 0) profile.positiveKeys.add(key)
}

function buildRelevanceProfile(question: EvaluationQuestion): RelevanceProfile {
  const profile: RelevanceProfile = {
    relevanceType: null,
    positiveKeys: new Set<string>(),
    gradesByKey: new Map<string, number>(),
    expectedChunkIds: Array.isArray(question.expectedChunkIds) ? question.expectedChunkIds : [],
    expectedNoteIds: Array.isArray(question.expectedNoteIds) ? question.expectedNoteIds : [],
  }

  if (Array.isArray(question.relevanceJudgments) && question.relevanceJudgments.length > 0) {
    for (const rawJudgment of question.relevanceJudgments) {
      const judgment = rawJudgment as RelevanceJudgment | null | undefined
      if (judgment?.chunkId) addJudgment(profile, { type: 'chunk', id: judgment.chunkId, grade: judgment.grade })
      if (judgment?.noteId) addJudgment(profile, { type: 'note', id: judgment.noteId, grade: judgment.grade })
    }
    if (profile.positiveKeys.size > 0) {
      profile.relevanceType = 'judgment'
      return profile
    }
  }

  if (profile.expectedChunkIds.length > 0) {
    profile.relevanceType = 'chunk'
    for (const id of profile.expectedChunkIds) addJudgment(profile, { type: 'chunk', id, grade: 1 })
    return profile
  }

  if (profile.expectedNoteIds.length > 0) {
    profile.relevanceType = 'note'
    for (const id of profile.expectedNoteIds) addJudgment(profile, { type: 'note', id, grade: 1 })
    return profile
  }

  return profile
}

function candidateRelevance(profile: RelevanceProfile, candidate: RagCandidate | null | undefined): CandidateRelevance | null {
  const matches: string[] = []
  const chunkId = getChunkId(candidate)
  const noteId = getNoteId(candidate)
  if (chunkId) matches.push(makeKey('chunk', chunkId))
  if (noteId) matches.push(makeKey('note', noteId))

  let best: CandidateRelevance | null = null
  for (const key of matches) {
    const grade = profile.gradesByKey.get(key)
    if (grade == null) continue
    if (!best || grade > best.grade) best = { key, grade }
  }
  return best
}

function dcg(grades: number[]): number {
  let sum = 0
  for (let index = 0; index < grades.length; index += 1) {
    const grade = grades[index]
    if (grade <= 0) continue
    sum += ((2 ** grade) - 1) / Math.log2(index + 2)
  }
  return sum
}

function computeQuestionMetrics({ question, candidates, k }: {
  question: EvaluationQuestion
  candidates: RagCandidate[] | unknown
  k: number
}): QuestionMetrics {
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

  const limited = Array.isArray(candidates) ? candidates.slice(0, k) as RagCandidate[] : []
  const matched = new Set<string>()
  let firstRelevantRank: number | null = null
  let relevantAtRankCount = 0
  let precisionSum = 0
  const retrievedGrades: number[] = []

  for (let index = 0; index < limited.length; index += 1) {
    const relevance = candidateRelevance(profile, limited[index])
    const isNewRelevant = Boolean(relevance && relevance.grade > 0 && !matched.has(relevance.key))
    if (isNewRelevant && relevance) {
      matched.add(relevance.key)
      relevantAtRankCount += 1
      precisionSum += relevantAtRankCount / (index + 1)
      if (firstRelevantRank === null) firstRelevantRank = index + 1
    }
    retrievedGrades.push(isNewRelevant && relevance ? relevance.grade : 0)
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
    .sort((left, right) => right - left)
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

function percentile(values: unknown, p: number): number | null {
  if (!Array.isArray(values) || values.length === 0) return null
  const sorted = [...values].sort((left, right) => Number(left) - Number(right))
  const index = Math.max(0, Math.ceil(p * sorted.length) - 1)
  return sorted[index] as number
}

function meanBy(items: QuestionMetrics[], key: 'recallAtK' | 'mrr'): number | null {
  if (items.length === 0) return null
  let sum = 0
  for (const item of items) sum += item[key] as number
  return sum / items.length
}

function meanMetric(items: QuestionMetrics[], key: 'precisionAtK' | 'ndcgAtK' | 'averagePrecisionAtK'): number | null {
  const values = items.map((item) => item[key]).filter((value): value is number => value != null)
  if (values.length === 0) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function aggregateMetrics({ perQuestion, latencies }: { perQuestion: QuestionMetrics[] | unknown; latencies: number[] | unknown }): Record<string, unknown> {
  const list = Array.isArray(perQuestion) ? perQuestion as QuestionMetrics[] : []
  const scored = list.filter((metric) => metric && metric.scored)
  const latencyValues = Array.isArray(latencies) ? latencies as number[] : []

  return {
    questions: list.length,
    scoredQuestions: scored.length,
    unscoredQuestions: list.length - scored.length,
    hitRateAtK: scored.length === 0 ? null : scored.filter((metric) => metric.hit).length / scored.length,
    recallAtK: meanBy(scored, 'recallAtK'),
    mrr: meanBy(scored, 'mrr'),
    precisionAtK: meanMetric(scored, 'precisionAtK'),
    ndcgAtK: meanMetric(scored, 'ndcgAtK'),
    mapAtK: meanMetric(scored, 'averagePrecisionAtK'),
    latency: {
      p50Ms: percentile(latencyValues, 0.5),
      p95Ms: percentile(latencyValues, 0.95),
      maxMs: latencyValues.length === 0 ? null : Math.max(...latencyValues),
    },
  }
}

export { computeQuestionMetrics, aggregateMetrics, percentile }
