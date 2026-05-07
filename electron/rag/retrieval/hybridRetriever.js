const HYBRID_OVERFETCH = 20
const HYBRID_RRF_C = 60

function rrfFuse(rankedLists, { c = HYBRID_RRF_C, k }) {
  const acc = new Map()
  const NAMES = ['vector', 'keyword']

  rankedLists.forEach((list, listIdx) => {
    const sourceName = NAMES[listIdx] || `list${listIdx}`
    list.forEach((cand, i) => {
      const id = cand?.metadata?.chunkId
      if (id == null) return
      const contrib = 1 / (c + i + 1)
      const entry = acc.get(id)
      if (entry) {
        entry.score += contrib
        const existingD = entry.candidate.distance
        const newD = cand.distance
        if (newD != null && (existingD == null || newD < existingD)) {
          entry.candidate = cand
        }
        entry.sourceRanks[sourceName] = i + 1
      } else {
        const sourceRanks = { vector: null, keyword: null }
        sourceRanks[sourceName] = i + 1
        acc.set(id, { score: contrib, candidate: cand, sourceRanks })
      }
    })
  })

  const sorted = [...acc.values()].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    const ad = a.candidate.distance
    const bd = b.candidate.distance
    if (ad != null && bd != null) return ad - bd
    if (ad != null) return -1
    if (bd != null) return 1
    return 0
  })

  return sorted.slice(0, k).map((entry, i) => ({
    ...entry.candidate,
    rank: i + 1,
    rrfScore: entry.score,
    sourceRanks: entry.sourceRanks,
  }))
}

module.exports = {
  HYBRID_OVERFETCH,
  HYBRID_RRF_C,
  rrfFuse,
}
