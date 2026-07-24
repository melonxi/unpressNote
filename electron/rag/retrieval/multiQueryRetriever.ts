import {
  HYBRID_OVERFETCH,
  HYBRID_RRF_C,
  cloneStageCandidates,
  rrfFuse,
  retrieveHybridCandidates,
} from './hybridRetriever'
import { applyRerankStrategy, createHeuristicStrategy } from './rerankStrategy'
import { buildPreview } from './vectorRetriever'
import type { KeywordIndex, RagCandidate, RerankStrategy } from './types'

type HybridResult = Awaited<ReturnType<typeof retrieveHybridCandidates>>
type HybridTrace = {
  timings?: { embedMs?: number; vectorSearchMs?: number; keywordSearchMs?: number; fuseMs?: number; totalMs?: number }
  degradation?: unknown
  candidates?: unknown[]
}

function composeRerankedCandidateTrace(candidate: RagCandidate): Record<string, unknown> {
  return {
    rank: candidate.rank,
    originalRank: candidate.rerank?.originalRank ?? candidate.rank,
    rerankScore: candidate.rerank?.score ?? null,
    rerankSignals: candidate.rerank?.signals ?? {},
    rrfScore: candidate.rrfScore,
    sourceRanks: candidate.sourceRanks,
    noteId: candidate.metadata?.noteId ?? null,
    chunkId: candidate.metadata?.chunkId ?? null,
    headingPath: candidate.metadata?.headingPath ?? [],
    blockType: candidate.metadata?.blockType ?? null,
    distance: candidate.distance,
    displaySimilarity: candidate.displaySimilarity,
    contentHash: candidate.metadata?.contentHash ?? null,
    preview: buildPreview(candidate.pageContent),
  }
}

function flattenStageCandidates(perQueryResults: HybridResult[], stageName: string): RagCandidate[] {
  return cloneStageCandidates(perQueryResults.flatMap((result) => result.stages?.[stageName] || []))
}

function asHybridTrace(trace: Record<string, unknown>): HybridTrace {
  return trace as HybridTrace
}

async function retrieveMultiQuery({
  queries,
  k = 5,
  noteId = null,
  table,
  embeddings,
  keywordIndex,
  rerankStrategy = null,
  questionId = null,
  now = () => Date.now(),
  onKeywordUnavailable = null,
}: {
  queries: unknown
  k?: number
  noteId?: string | null
  table: Parameters<typeof retrieveHybridCandidates>[0]['table']
  embeddings: Parameters<typeof retrieveHybridCandidates>[0]['embeddings']
  keywordIndex: KeywordIndex | null
  rerankStrategy?: RerankStrategy | null
  questionId?: string | null
  now?: () => number
  onKeywordUnavailable?: ((error: unknown) => void) | null
}): Promise<{ candidates: RagCandidate[]; stages: Record<string, RagCandidate[]>; trace: Record<string, unknown> }> {
  if (!Array.isArray(queries) || queries.length === 0) {
    throw new Error('retrieveMultiQuery requires a non-empty queries array')
  }
  // Existing runtime contract only requires an array; preserve it rather than adding a new validation error during migration.
  const queryList = queries as string[]

  if (queryList.length === 1) {
    return retrieveHybridCandidates({
      query: queryList[0],
      k,
      noteId,
      table,
      embeddings,
      keywordIndex,
      questionId,
      rerank: true,
      rerankStrategy,
      now,
      onKeywordUnavailable,
    })
  }

  const startedAt = now()
  const perQueryResults = await Promise.all(
    queryList.map((query) => retrieveHybridCandidates({
      query,
      k: HYBRID_OVERFETCH,
      noteId,
      table,
      embeddings,
      keywordIndex,
      questionId,
      rerank: false,
      now,
      onKeywordUnavailable,
    })),
  )

  const fuseStart = now()
  const fused = rrfFuse(
    perQueryResults.map((result) => result.candidates),
    { c: HYBRID_RRF_C, k: HYBRID_OVERFETCH, names: queryList.map((_, index) => `q${index}`) },
  )
  const fuseMs = now() - fuseStart

  const strategy = rerankStrategy || createHeuristicStrategy()
  const rerankStart = now()
  const reranked = await applyRerankStrategy({ strategy, query: queryList[0], candidates: fused, k })
  const rerankMs = now() - rerankStart

  const totalMs = now() - startedAt
  const perQueryMaxMs = perQueryResults.reduce((maximum, result) => Math.max(maximum, asHybridTrace(result.trace).timings?.totalMs ?? 0), 0)
  const composedRetriever = strategy.name === 'heuristic' ? 'multi-query' : `multi-query-${strategy.name}`

  return {
    candidates: reranked,
    stages: {
      vector: flattenStageCandidates(perQueryResults, 'vector'),
      keyword: flattenStageCandidates(perQueryResults, 'keyword'),
      hybrid: cloneStageCandidates(fused),
      rerank: cloneStageCandidates(reranked),
    },
    trace: {
      retriever: composedRetriever,
      queries: [...queryList],
      k,
      noteId,
      perQueryTraces: perQueryResults.map((result, index) => {
        const trace = asHybridTrace(result.trace)
        return {
          query: queryList[index],
          embedMs: trace.timings?.embedMs ?? null,
          vectorSearchMs: trace.timings?.vectorSearchMs ?? null,
          keywordSearchMs: trace.timings?.keywordSearchMs ?? null,
          fuseMs: trace.timings?.fuseMs ?? null,
          totalMs: trace.timings?.totalMs ?? null,
          degradation: trace.degradation ?? null,
          candidates: trace.candidates ?? [],
        }
      }),
      candidates: reranked.map(composeRerankedCandidateTrace),
      fusion: {
        numQueries: queryList.length,
        fusedUniqueCount: fused.length,
        rrfC: HYBRID_RRF_C,
        overfetch: HYBRID_OVERFETCH,
        finalK: k,
      },
      rerank: { inputCount: fused.length, outputCount: reranked.length, rerankMs },
      timings: { totalMs, perQueryMaxMs, fuseMs, rerankMs },
    },
  }
}

export { retrieveMultiQuery }
