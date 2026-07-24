import { tokenize } from './bigramTokenizer'
import { buildPreview } from './vectorRetriever'
import type { RagCandidate, RerankDetails, RerankInput } from './types'

export const DEFAULT_RERANK_WEIGHTS = {
  rrf: 100,
  vectorSimilarity: 1,
  tokenOverlap: 4,
  headingOverlap: 3,
  sourceOverlap: 5,
  exactPhrase: 3,
} as const

export type RerankWeights = Record<keyof typeof DEFAULT_RERANK_WEIGHTS, number>

function compactText(value: unknown): string {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase()
}

function normalizeTokens(value: unknown): string[] {
  return [...new Set(tokenize(compactText(value)))]
}

function overlapRatio(queryTokens: string[], text: unknown): number {
  if (queryTokens.length === 0) return 0
  const textTokens = new Set(normalizeTokens(text))
  return queryTokens.filter((token) => textTokens.has(token)).length / queryTokens.length
}

function includesExactQuery(query: string, text: unknown): number {
  const normalized = compactText(query)
  return normalized && compactText(text).includes(normalized) ? 1 : 0
}

function scoreCandidate({ query, queryTokens, candidate, weights = DEFAULT_RERANK_WEIGHTS }: {
  query: string; queryTokens: string[]; candidate: RagCandidate; weights?: RerankWeights
}): { score: number; signals: RerankDetails['signals'] } {
  const metadata = candidate.metadata ?? {}
  const headingText = Array.isArray(metadata.headingPath) ? metadata.headingPath.join(' ') : ''
  const sourceText = metadata.source ?? ''
  const tokenOverlap = overlapRatio(queryTokens, candidate.pageContent)
  const headingOverlap = overlapRatio(queryTokens, headingText)
  const sourceOverlap = weights.sourceOverlap > 0 ? overlapRatio(queryTokens, sourceText) : 0
  const exactPhrase = includesExactQuery(query, candidate.pageContent)
  const vectorSimilarity = candidate.displaySimilarity ?? 0
  const rrfScore = candidate.rrfScore ?? 0
  return {
    score: (rrfScore * weights.rrf) + (vectorSimilarity * weights.vectorSimilarity) + (tokenOverlap * weights.tokenOverlap) + (headingOverlap * weights.headingOverlap) + (sourceOverlap * weights.sourceOverlap) + (exactPhrase * weights.exactPhrase),
    signals: { rrfScore, vectorSimilarity, tokenOverlap, headingOverlap, sourceOverlap, exactPhrase },
  }
}

function noteDiversityKey(candidate: RagCandidate | null | undefined): string {
  return candidate?.metadata?.noteId || candidate?.metadata?.noteid || ''
}

function rerankOutputKey(candidate: RagCandidate | null | undefined, fallbackIndex: number): string {
  return candidate?.metadata?.chunkId || candidate?.metadata?.chunkid || `index:${fallbackIndex}`
}

function diversifyCandidatesByNote(candidates: RagCandidate[], k: number): RagCandidate[] {
  const selected: RagCandidate[] = []
  const selectedKeys = new Set<string>()
  const seenNotes = new Set<string>()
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

function shouldDiversifyByNote(value?: boolean | null): boolean {
  return value ?? process.env.RAG_RERANK_DIVERSITY_ENABLE === '1'
}

function shouldUseSourceOverlap(value?: boolean | null): boolean {
  return value ?? process.env.RAG_SOURCE_METADATA_RETRIEVAL_ENABLE === '1'
}

function rerankCandidates({
  query,
  candidates,
  k = 5,
  weights = DEFAULT_RERANK_WEIGHTS,
  diversifyByNote,
  useSourceOverlap,
}: RerankInput & { weights?: RerankWeights; diversifyByNote?: boolean | null; useSourceOverlap?: boolean | null }): RagCandidate[] {
  const queryTokens = normalizeTokens(query)
  const effectiveWeights = shouldUseSourceOverlap(useSourceOverlap) ? weights : { ...weights, sourceOverlap: 0 }
  const ranked = candidates
    .map((candidate, index) => {
      const originalRank = candidate.rank ?? index + 1
      const rerank = scoreCandidate({ query, queryTokens, candidate, weights: effectiveWeights })
      return { ...candidate, rerank: { originalRank, score: rerank.score, signals: rerank.signals } }
    })
    .sort((left, right) => right.rerank.score !== left.rerank.score ? right.rerank.score - left.rerank.score : left.rerank.originalRank - right.rerank.originalRank)
  return (shouldDiversifyByNote(diversifyByNote) ? diversifyCandidatesByNote(ranked, k) : ranked.slice(0, k))
    .map((candidate, index) => ({ ...candidate, rank: index + 1 }))
}

function composeRerankTrace({
  query,
  k,
  noteId = null,
  inputCount,
  rerankedCandidates,
  rerankMs,
  weights = DEFAULT_RERANK_WEIGHTS,
}: {
  query: string; k: number; noteId?: string | null; inputCount: number; rerankedCandidates: RagCandidate[]; rerankMs: number; weights?: RerankWeights
}): Record<string, unknown> {
  const effectiveWeights = shouldUseSourceOverlap() ? weights : { ...weights, sourceOverlap: 0 }
  return {
    retriever: 'hybrid-rerank',
    query,
    k,
    noteId,
    timings: { rerankMs },
    rerank: { inputCount, outputCount: rerankedCandidates.length, weights: effectiveWeights },
    candidates: rerankedCandidates.map((candidate) => ({
      rank: candidate.rank,
      originalRank: candidate.rerank?.originalRank,
      rerankScore: candidate.rerank?.score,
      rerankSignals: candidate.rerank?.signals,
      rrfScore: candidate.rrfScore,
      sourceRanks: candidate.sourceRanks,
      noteId: candidate.metadata?.noteId,
      chunkId: candidate.metadata?.chunkId,
      headingPath: candidate.metadata?.headingPath,
      blockType: candidate.metadata?.blockType,
      distance: candidate.distance,
      displaySimilarity: candidate.displaySimilarity,
      contentHash: candidate.metadata?.contentHash,
      preview: buildPreview(candidate.pageContent),
    })),
  }
}

export { compactText, diversifyCandidatesByNote, normalizeTokens, rerankCandidates, composeRerankTrace, shouldUseSourceOverlap }
