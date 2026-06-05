const { tokenize } = require('./bigramTokenizer')
const { buildPreview } = require('./vectorRetriever')

const DEFAULT_RERANK_WEIGHTS = {
  rrf: 100,
  vectorSimilarity: 1,
  tokenOverlap: 4,
  headingOverlap: 3,
  sourceOverlap: 5,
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
  const sourceText = candidate.metadata?.source || ''
  const tokenOverlap = overlapRatio(queryTokens, candidate.pageContent)
  const headingOverlap = overlapRatio(queryTokens, headingText)
  const sourceOverlap = weights.sourceOverlap > 0 ? overlapRatio(queryTokens, sourceText) : 0
  const exactPhrase = includesExactQuery(query, candidate.pageContent)
  const vectorSimilarity = candidate.displaySimilarity ?? 0
  const rrfScore = candidate.rrfScore ?? 0

  const score =
    (rrfScore * weights.rrf)
    + (vectorSimilarity * weights.vectorSimilarity)
    + (tokenOverlap * weights.tokenOverlap)
    + (headingOverlap * weights.headingOverlap)
    + (sourceOverlap * weights.sourceOverlap)
    + (exactPhrase * weights.exactPhrase)

  return {
    score,
    signals: {
      rrfScore,
      vectorSimilarity,
      tokenOverlap,
      headingOverlap,
      sourceOverlap,
      exactPhrase,
    },
  }
}

function noteDiversityKey(candidate) {
  return candidate?.metadata?.noteId || candidate?.metadata?.noteid || ''
}

function rerankOutputKey(candidate, fallbackIndex) {
  return candidate?.metadata?.chunkId || candidate?.metadata?.chunkid || `index:${fallbackIndex}`
}

function diversifyCandidatesByNote(candidates, k) {
  const selected = []
  const selectedKeys = new Set()
  const seenNotes = new Set()

  candidates.forEach((candidate, index) => {
    if (selected.length >= k) return
    const noteKey = noteDiversityKey(candidate)
    if (noteKey && seenNotes.has(noteKey)) return
    selected.push(candidate)
    selectedKeys.add(rerankOutputKey(candidate, index))
    if (noteKey) seenNotes.add(noteKey)
  })

  if (selected.length < k) {
    candidates.forEach((candidate, index) => {
      if (selected.length >= k) return
      const key = rerankOutputKey(candidate, index)
      if (selectedKeys.has(key)) return
      selected.push(candidate)
      selectedKeys.add(key)
    })
  }

  return selected
}

function shouldDiversifyByNote(value) {
  if (value != null) return value
  return process.env.RAG_RERANK_DIVERSITY_ENABLE === '1'
}

function shouldUseSourceOverlap(value) {
  if (value != null) return value
  return process.env.RAG_SOURCE_METADATA_RETRIEVAL_ENABLE === '1'
}

function rerankCandidates({
  query,
  candidates,
  k = 5,
  weights = DEFAULT_RERANK_WEIGHTS,
  diversifyByNote,
  useSourceOverlap,
}) {
  const queryTokens = normalizeTokens(query)
  const effectiveWeights = shouldUseSourceOverlap(useSourceOverlap)
    ? weights
    : { ...weights, sourceOverlap: 0 }
  const ranked = candidates
    .map((candidate, index) => {
      const originalRank = candidate.rank ?? index + 1
      const rerank = scoreCandidate({ query, queryTokens, candidate, weights: effectiveWeights })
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

  return (shouldDiversifyByNote(diversifyByNote) ? diversifyCandidatesByNote(ranked, k) : ranked.slice(0, k))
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
  const effectiveWeights = shouldUseSourceOverlap()
    ? weights
    : { ...weights, sourceOverlap: 0 }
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
      weights: effectiveWeights,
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
  diversifyCandidatesByNote,
  normalizeTokens,
  rerankCandidates,
  composeRerankTrace,
  shouldUseSourceOverlap,
}
