import type { RagCandidate, RerankInput, RerankStrategy } from './types'

type ScoreFunction = (input: { query: string; passage?: string; passages?: string[] }) => Promise<number | number[]>

function createCrossEncoderStrategy({ scoreFn }: { scoreFn?: ScoreFunction } = {}): RerankStrategy {
  if (typeof scoreFn !== 'function') {
    throw new Error('createCrossEncoderStrategy requires a scoreFn({ query, passage }) => number')
  }
  return {
    name: 'cross-encoder',
    async rerank({ query, candidates, k }: RerankInput): Promise<RagCandidate[]> {
      if (candidates.length === 0 || k <= 0) return []
      const rawScores = await scoreFn({ query, passages: candidates.map((candidate) => candidate.pageContent) })
      const scores = Array.isArray(rawScores) ? rawScores : [rawScores]
      const scored = candidates.map((candidate, index) => {
        const originalRank = candidate.rank ?? index + 1
        const rawScore = scores[index]
        const scoreAvailable = Number.isFinite(rawScore)
        const score = scoreAvailable ? Number(rawScore) : 0
        return { candidate, score, scoreAvailable, originalRank }
      })
      scored.sort((left, right) => right.score !== left.score ? right.score - left.score : left.originalRank - right.originalRank)
      return scored.slice(0, k).map(({ candidate, score, scoreAvailable, originalRank }, index) => ({
        ...candidate,
        rank: index + 1,
        rerank: {
          originalRank,
          score,
          signals: { crossEncoderScore: score, crossEncoderScoreAvailable: scoreAvailable ? 1 : 0 },
        },
      }))
    },
  }
}

export { createCrossEncoderStrategy }
