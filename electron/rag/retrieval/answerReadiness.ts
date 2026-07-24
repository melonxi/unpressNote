import type { RagCandidate } from './types'

interface ReadinessQuestion {
  id?: unknown
  expectedChunkIds?: unknown
  expectedNoteIds?: unknown
  expectedAnswerPoints?: unknown
  mustCite?: unknown
}

export interface AnswerReadiness {
  id: unknown
  scored: boolean
  answerReady: boolean
  citationReady: boolean
  sourceReady: boolean
  pointCoverage: number | null
  foundAnswerPoints: string[]
  missingAnswerPoints: string[]
}

function compactText(value: unknown): string {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

function normalizeText(value: unknown): string {
  return compactText(value).toLowerCase()
}

function getMetadata(candidate: RagCandidate | null | undefined): Record<string, unknown> {
  return candidate?.metadata ?? {}
}

function getNoteId(candidate: RagCandidate | null | undefined): string {
  const metadata = getMetadata(candidate)
  const value = metadata.noteId ?? metadata.noteid
  return typeof value === 'string' ? value : ''
}

function getChunkId(candidate: RagCandidate | null | undefined): string {
  const metadata = getMetadata(candidate)
  const value = metadata.chunkId ?? metadata.chunkid
  return typeof value === 'string' ? value : ''
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function hasExpectedSource(question: ReadinessQuestion, candidates: RagCandidate[]): boolean {
  const expectedChunkIds = stringList(question.expectedChunkIds)
  const expectedNoteIds = stringList(question.expectedNoteIds)
  if (expectedChunkIds.length === 0 && expectedNoteIds.length === 0) return false
  const chunks = new Set(expectedChunkIds)
  const notes = new Set(expectedNoteIds)
  return candidates.some((candidate) =>
    (chunks.size > 0 && chunks.has(getChunkId(candidate))) || (notes.size > 0 && notes.has(getNoteId(candidate))),
  )
}

function computeAnswerReadiness({ question, candidates, k }: { question?: ReadinessQuestion; candidates?: RagCandidate[]; k: number }): AnswerReadiness {
  const limited = Array.isArray(candidates) ? candidates.slice(0, k) : []
  const safeQuestion = question ?? {}
  const expectedPoints = stringList(safeQuestion.expectedAnswerPoints).filter((point) => point.trim())
  const hasExpectedAnswer = expectedPoints.length > 0
  const hasExpectedSourceIds = stringList(safeQuestion.expectedChunkIds).length > 0 || stringList(safeQuestion.expectedNoteIds).length > 0
  if (!hasExpectedAnswer && !hasExpectedSourceIds) {
    return { id: safeQuestion.id, scored: false, answerReady: false, citationReady: false, sourceReady: false, pointCoverage: null, foundAnswerPoints: [], missingAnswerPoints: [] }
  }
  const evidenceText = normalizeText(limited.map((candidate) => candidate.pageContent || '').join('\n'))
  const foundAnswerPoints: string[] = []
  const missingAnswerPoints: string[] = []
  for (const point of expectedPoints) {
    if (evidenceText.includes(normalizeText(point))) foundAnswerPoints.push(point)
    else missingAnswerPoints.push(point)
  }
  const pointCoverage = expectedPoints.length === 0 ? null : foundAnswerPoints.length / expectedPoints.length
  const sourceReady = hasExpectedSource(safeQuestion, limited)
  const citationReady = !safeQuestion.mustCite || sourceReady
  return {
    id: safeQuestion.id,
    scored: true,
    answerReady: sourceReady && (pointCoverage === null || pointCoverage === 1),
    citationReady,
    sourceReady,
    pointCoverage,
    foundAnswerPoints,
    missingAnswerPoints,
  }
}

function mean(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length
}

function aggregateAnswerReadiness(perQuestion: AnswerReadiness[] | unknown): {
  questions: number; scoredQuestions: number; unscoredQuestions: number; answerReadyRate: number | null; citationReadyRate: number | null; pointCoverage: number | null
} {
  const list = Array.isArray(perQuestion) ? perQuestion.filter((item): item is AnswerReadiness => Boolean(item)) : []
  const scored = list.filter((item) => item.scored)
  return {
    questions: list.length,
    scoredQuestions: scored.length,
    unscoredQuestions: list.length - scored.length,
    answerReadyRate: scored.length === 0 ? null : scored.filter((item) => item.answerReady).length / scored.length,
    citationReadyRate: scored.length === 0 ? null : scored.filter((item) => item.citationReady).length / scored.length,
    pointCoverage: mean(scored.flatMap((item) => item.pointCoverage === null ? [] : [item.pointCoverage])),
  }
}

export { compactText, normalizeText, computeAnswerReadiness, aggregateAnswerReadiness }
