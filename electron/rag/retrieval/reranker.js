const { tokenize } = require('./bigramTokenizer')
const { buildPreview } = require('./vectorRetriever')

const DEFAULT_RERANK_WEIGHTS = {
  rrf: 100,
  vectorSimilarity: 1,
  tokenOverlap: 4,
  headingOverlap: 3,
  exactPhrase: 3,
}

function compactText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase()
}

function normalizeTokens(value) {
  return [...new Set(tokenize(compactText(value)))]
}

function overlapRatio(queryTokens, text) {
  if (!queryTokens.length) return 0
  const textTokens = new Set(normalizeTokens(text))
  let hits = 0
  for (const token of queryTokens) {
    if (textTokens.has(token)) hits += 1
  }
  return hits / queryTokens.length
}

function includesExactQuery(query, text) {
  const q = compactText(query)
  if (!q) return 0
  return compactText(text).includes(q) ? 1 : 0
}

function scoreCandidate({ query, queryTokens, candidate, weights = DEFAULT_RERANK_WEIGHTS }) {
  const headingText = Array.isArray(candidate.metadata?.headingPath)
    ? candidate.metadata.headingPath.join(' ')
    : ''
  const tokenOverlap = overlapRatio(queryTokens, candidate.pageContent)
  const headingOverlap = overlapRatio(queryTokens, headingText)
  const exactPhrase = includesExactQuery(query, candidate.pageContent)
  const vectorSimilarity = candidate.displaySimilarity ?? 0
  const rrfScore = candidate.rrfScore ?? 0

  const score =
    (rrfScore * weights.rrf)
    + (vectorSimilarity * weights.vectorSimilarity)
    + (tokenOverlap * weights.tokenOverlap)
    + (headingOverlap * weights.headingOverlap)
    + (exactPhrase * weights.exactPhrase)

  return {
    score,
    signals: {
      rrfScore,
      vectorSimilarity,
      tokenOverlap,
      headingOverlap,
      exactPhrase,
    },
  }
}

function rerankCandidates({
  query,
  candidates,
  k = 5,
  weights = DEFAULT_RERANK_WEIGHTS,
}) {
  const queryTokens = normalizeTokens(query)
  return candidates
    .map((candidate, index) => {
      const originalRank = candidate.rank ?? index + 1
      const rerank = scoreCandidate({ query, queryTokens, candidate, weights })
      return {
        ...candidate,
        rerank: {
          originalRank,
          score: rerank.score,
          signals: rerank.signals,
        },
      }
    })
    .sort((a, b) => {
      if (b.rerank.score !== a.rerank.score) return b.rerank.score - a.rerank.score
      return a.rerank.originalRank - b.rerank.originalRank
    })
    .slice(0, k)
    .map((candidate, index) => ({
      ...candidate,
      rank: index + 1,
    }))
}

function composeRerankTrace({
  query,
  k,
  noteId = null,
  inputCount,
  rerankedCandidates,
  rerankMs,
  weights = DEFAULT_RERANK_WEIGHTS,
}) {
  return {
    retriever: 'hybrid-rerank',
    query,
    k,
    noteId,
    timings: {
      rerankMs,
    },
    rerank: {
      inputCount,
      outputCount: rerankedCandidates.length,
      weights,
    },
    candidates: rerankedCandidates.map((candidate) => ({
      rank: candidate.rank,
      originalRank: candidate.rerank.originalRank,
      rerankScore: candidate.rerank.score,
      rerankSignals: candidate.rerank.signals,
      rrfScore: candidate.rrfScore,
      sourceRanks: candidate.sourceRanks,
      noteId: candidate.metadata.noteId,
      chunkId: candidate.metadata.chunkId,
      headingPath: candidate.metadata.headingPath,
      blockType: candidate.metadata.blockType,
      distance: candidate.distance,
      displaySimilarity: candidate.displaySimilarity,
      contentHash: candidate.metadata.contentHash,
      preview: buildPreview(candidate.pageContent),
    })),
  }
}

module.exports = {
  DEFAULT_RERANK_WEIGHTS,
  compactText,
  normalizeTokens,
  rerankCandidates,
  composeRerankTrace,
}
