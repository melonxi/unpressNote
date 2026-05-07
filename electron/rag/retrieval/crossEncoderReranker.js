function createCrossEncoderStrategy({ scoreFn } = {}) {
  if (typeof scoreFn !== 'function') {
    throw new Error('createCrossEncoderStrategy requires a scoreFn({ query, passage }) => number')
  }

  return {
    name: 'cross-encoder',
    async rerank({ query, candidates, k }) {
      const scored = await Promise.all(
        candidates.map(async (candidate, index) => {
          const originalRank = candidate.rank ?? index + 1
          const raw = await scoreFn({ query, passage: candidate.pageContent })
          const score = Number.isFinite(raw) ? Number(raw) : 0
          return { candidate, score, originalRank }
        }),
      )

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
