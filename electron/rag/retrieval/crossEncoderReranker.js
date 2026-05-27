function createCrossEncoderStrategy({ scoreFn } = {}) {
  if (typeof scoreFn !== 'function') {
    throw new Error('createCrossEncoderStrategy requires a scoreFn({ query, passage }) => number')
  }

  return {
    name: 'cross-encoder',
    async rerank({ query, candidates, k }) {
      const rawScores = await scoreFn({ query, passages: candidates.map((c) => c.pageContent) })
      const scores = Array.isArray(rawScores) ? rawScores : [rawScores]
      const scored = candidates.map((candidate, index) => {
        const originalRank = candidate.rank ?? index + 1
        const raw = scores[index]
        const score = Number.isFinite(raw) ? Number(raw) : 0
        return { candidate, score, originalRank }
      })

      scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score
        return a.originalRank - b.originalRank
      })

      return scored.slice(0, k).map(({ candidate, score, originalRank }, index) => ({
        ...candidate,
        rank: index + 1,
        rerank: {
          originalRank,
          score,
          signals: { crossEncoderScore: score },
        },
      }))
    },
  }
}

module.exports = { createCrossEncoderStrategy }
