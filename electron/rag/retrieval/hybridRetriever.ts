import { retrieveVectorCandidates, buildPreview, buildTraceId } from './vectorRetriever'
import { retrieveKeywordCandidates } from './keywordRetriever'
import { composeRerankTrace } from './reranker'
import { applyRerankStrategy, createHeuristicStrategy } from './rerankStrategy'
import type { KeywordIndex, RagCandidate, RerankStrategy } from './types'

export const HYBRID_OVERFETCH = 20
export const HYBRID_RRF_C = 60
const DEFAULT_RRF_NAMES = ['vector', 'keyword']

type VectorResult = Awaited<ReturnType<typeof retrieveVectorCandidates>>
type KeywordResult = Awaited<ReturnType<typeof retrieveKeywordCandidates>>
type VectorTrace = VectorResult['trace'] & { embedding: Record<string, unknown>; timings: { embedMs: number; searchMs: number; totalMs: number }; candidates: unknown[] }
type KeywordTrace = KeywordResult['trace'] & { timings: { tokenizeMs: number; searchMs: number; totalMs: number }; candidates: unknown[] }
type BranchOutcome<T> = { ok: true; result: T } | { ok: false; error: unknown; unavailable?: boolean }
type Degradation = {
  mode: 'keyword-only' | 'vector-only'
  vectorError: string | null
  keywordError: string | null
  keywordUnavailable?: boolean
} | null

function cloneStageCandidate(candidate: RagCandidate | null | undefined): RagCandidate | null | undefined {
  if (!candidate) return candidate
  return {
    ...candidate,
    metadata: {
      ...(candidate.metadata || {}),
      headingPath: Array.isArray(candidate.metadata?.headingPath) ? [...candidate.metadata.headingPath] : [],
    },
    sourceRanks: candidate.sourceRanks ? { ...candidate.sourceRanks } : candidate.sourceRanks,
    rerank: candidate.rerank
      ? { ...candidate.rerank, signals: candidate.rerank.signals ? { ...candidate.rerank.signals } : candidate.rerank.signals }
      : candidate.rerank,
  }
}

function cloneStageCandidates(candidates: RagCandidate[] | null | undefined): RagCandidate[] {
  return (Array.isArray(candidates) ? candidates : []).map((candidate) => cloneStageCandidate(candidate) as RagCandidate)
}

function rrfFuse(
  rankedLists: RagCandidate[][],
  { c = HYBRID_RRF_C, k, names = DEFAULT_RRF_NAMES }: { c?: number; k: number; names?: string[] },
): RagCandidate[] {
  const acc = new Map<string, { score: number; candidate: RagCandidate; sourceRanks: Record<string, number | null> }>()
  const initialSourceRanks = (): Record<string, number | null> => {
    const ranks: Record<string, number | null> = {}
    for (const name of DEFAULT_RRF_NAMES) ranks[name] = null
    return ranks
  }

  rankedLists.forEach((list, listIndex) => {
    const sourceName = names[listIndex] || `list${listIndex}`
    list.forEach((candidate, index) => {
      const id = candidate?.metadata?.chunkId
      if (id == null) return
      const chunkId = String(id)
      const contribution = 1 / (c + index + 1)
      const entry = acc.get(chunkId)
      if (entry) {
        entry.score += contribution
        const existingDistance = entry.candidate.distance
        const nextDistance = candidate.distance
        if (nextDistance != null && (existingDistance == null || nextDistance < existingDistance)) entry.candidate = candidate
        entry.sourceRanks[sourceName] = index + 1
      } else {
        const sourceRanks = names === DEFAULT_RRF_NAMES ? initialSourceRanks() : {}
        sourceRanks[sourceName] = index + 1
        acc.set(chunkId, { score: contribution, candidate, sourceRanks })
      }
    })
  })

  const sorted = [...acc.values()].sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score
    const leftDistance = left.candidate.distance
    const rightDistance = right.candidate.distance
    if (leftDistance != null && rightDistance != null) return leftDistance - rightDistance
    if (leftDistance != null) return -1
    if (rightDistance != null) return 1
    return 0
  })

  return sorted.slice(0, k).map((entry, index) => ({
    ...entry.candidate,
    rank: index + 1,
    rrfScore: entry.score,
    sourceRanks: entry.sourceRanks,
  }))
}

function makeEmptyVectorResult({ query, k, noteId, questionId, error, now }: {
  query: string; k: number; noteId: string | null; questionId: string | null; error: unknown; now: () => number
}): VectorResult {
  const timestamp = now()
  return {
    candidates: [],
    trace: {
      traceId: buildTraceId({ questionId, timestamp }),
      retriever: 'vector',
      query,
      k,
      noteId,
      embedding: { provider: null, model: null, dim: null },
      timings: { embedMs: 0, searchMs: 0, totalMs: 0 },
      candidates: [],
      error: String((error as { message?: unknown })?.message || error || 'vector retrieval failed'),
    },
  }
}

function makeEmptyKeywordResult({ query, k, noteId, questionId, error, now }: {
  query: string; k: number; noteId: string | null; questionId: string | null; error: unknown; now: () => number
}): KeywordResult {
  const timestamp = now()
  return {
    candidates: [],
    trace: {
      traceId: buildTraceId({ questionId, timestamp }),
      retriever: 'keyword',
      searchModel: 'bm25',
      query,
      k,
      noteId,
      tokenCount: 0,
      staleIds: [],
      timings: { tokenizeMs: 0, searchMs: 0, totalMs: 0 },
      candidates: [],
      error: String((error as { message?: unknown })?.message || error || 'keyword retrieval failed'),
    },
  }
}

function composeHybridTrace({
  query,
  k,
  noteId,
  questionId,
  vectorTrace,
  keywordTrace,
  fusedCandidates,
  fuseMs,
  overfetch = HYBRID_OVERFETCH,
  c = HYBRID_RRF_C,
  degradation = null,
  now = () => Date.now(),
}: {
  query: string
  k: number
  noteId: string | null
  questionId: string | null
  vectorTrace: VectorTrace
  keywordTrace: KeywordTrace
  fusedCandidates: RagCandidate[]
  fuseMs: number
  overfetch?: number
  c?: number
  degradation?: Degradation
  now?: () => number
}): Record<string, unknown> {
  const timestamp = now()
  return {
    traceId: buildTraceId({ questionId, timestamp }),
    retriever: 'hybrid',
    query,
    k,
    noteId,
    embedding: vectorTrace.embedding,
    timings: {
      embedMs: vectorTrace.timings.embedMs,
      vectorSearchMs: vectorTrace.timings.searchMs,
      keywordSearchMs: keywordTrace.timings.searchMs,
      fuseMs,
      totalMs: (vectorTrace.timings.embedMs || 0) + (vectorTrace.timings.searchMs || 0) + (keywordTrace.timings.totalMs || 0) + fuseMs,
    },
    fusion: {
      rrfC: c,
      overfetch,
      vectorCount: vectorTrace.candidates.length,
      keywordCount: keywordTrace.candidates.length,
      fusedUniqueCount: fusedCandidates.length,
      finalK: k,
    },
    degradation,
    candidates: fusedCandidates.map((candidate) => ({
      rank: candidate.rank,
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

function formatBranchError(error: unknown): string {
  return String((error as { message?: unknown })?.message || error || 'unknown error')
}

/**
 * Hybrid retrieval with per-branch degradation.
 * Query embedding lives inside the vector branch so keyword-only fallback remains possible.
 * Either branch may fail; both failing is the only fatal case.
 */
async function retrieveHybridCandidates({
  query,
  k = 5,
  noteId = null,
  table,
  embeddings,
  keywordIndex,
  questionId = null,
  rerank = false,
  rerankStrategy = null,
  now = () => Date.now(),
  onKeywordUnavailable = null,
}: {
  query: string
  k?: number
  noteId?: string | null
  table: Parameters<typeof retrieveVectorCandidates>[0]['table']
  embeddings: Parameters<typeof retrieveVectorCandidates>[0]['embeddings']
  keywordIndex: KeywordIndex | null
  questionId?: string | null
  rerank?: boolean
  rerankStrategy?: RerankStrategy | null
  now?: () => number
  onKeywordUnavailable?: ((error: unknown) => void) | null
}): Promise<{ candidates: RagCandidate[]; stages: Record<string, RagCandidate[]>; trace: Record<string, unknown> }> {
  const tag = questionId || String(query || '').slice(0, 32)

  const vectorPromise: Promise<BranchOutcome<VectorResult>> = (async () => {
    try {
      // Embed + search stay inside this branch so keyword path is independent.
      const result = await retrieveVectorCandidates({ query, k: HYBRID_OVERFETCH, noteId, table, embeddings, questionId, now })
      return { ok: true, result }
    } catch (error) {
      return { ok: false, error }
    }
  })()

  const keywordPromise: Promise<BranchOutcome<KeywordResult>> = (async () => {
    if (!keywordIndex || !keywordIndex.bm25) {
      const error = new Error('keyword index unavailable')
      if (typeof onKeywordUnavailable === 'function') {
        try { onKeywordUnavailable(error) } catch (_) { /* ignore scheduler errors */ }
      }
      return { ok: false, error, unavailable: true }
    }
    try {
      const result = await retrieveKeywordCandidates({ query, k: HYBRID_OVERFETCH, noteId, keywordIndex, questionId, now })
      return { ok: true, result }
    } catch (error) {
      if (typeof onKeywordUnavailable === 'function') {
        try { onKeywordUnavailable(error) } catch (_) { /* ignore */ }
      }
      return { ok: false, error }
    }
  })()

  const [vectorOutcome, keywordOutcome] = await Promise.all([vectorPromise, keywordPromise])
  if (!vectorOutcome.ok && !keywordOutcome.ok) {
    throw new Error(`RAG hybrid retrieval failed for query ${tag}: vector: ${formatBranchError(vectorOutcome.error)}; keyword: ${formatBranchError(keywordOutcome.error)}`)
  }

  let degradation: Degradation = null
  if (!vectorOutcome.ok && keywordOutcome.ok) {
    degradation = { mode: 'keyword-only', vectorError: formatBranchError(vectorOutcome.error), keywordError: null }
  } else if (vectorOutcome.ok && !keywordOutcome.ok) {
    degradation = {
      mode: 'vector-only',
      vectorError: null,
      keywordError: formatBranchError(keywordOutcome.error),
      keywordUnavailable: Boolean(keywordOutcome.unavailable),
    }
  }

  const vectorResult = vectorOutcome.ok
    ? vectorOutcome.result
    : makeEmptyVectorResult({ query, k: HYBRID_OVERFETCH, noteId, questionId, error: vectorOutcome.error, now })
  const keywordResult = keywordOutcome.ok
    ? keywordOutcome.result
    : makeEmptyKeywordResult({ query, k: HYBRID_OVERFETCH, noteId, questionId, error: keywordOutcome.error, now })

  const fuseStart = now()
  const fused = rrfFuse(
    [vectorResult.candidates, keywordResult.candidates],
    { c: HYBRID_RRF_C, k: rerank ? HYBRID_OVERFETCH : k },
  )
  const fuseMs = now() - fuseStart
  const trace = composeHybridTrace({
    query,
    k: rerank ? HYBRID_OVERFETCH : k,
    noteId,
    questionId,
    vectorTrace: vectorResult.trace as VectorTrace,
    keywordTrace: keywordResult.trace as KeywordTrace,
    fusedCandidates: fused,
    fuseMs,
    degradation,
    now,
  })
  const stages = {
    vector: cloneStageCandidates(vectorResult.candidates),
    keyword: cloneStageCandidates(keywordResult.candidates),
    hybrid: cloneStageCandidates(fused),
    rerank: [] as RagCandidate[],
  }

  if (rerank) {
    const strategy = rerankStrategy || createHeuristicStrategy()
    const rerankStart = now()
    const reranked = await applyRerankStrategy({ strategy, query, candidates: fused, k })
    const rerankMs = now() - rerankStart
    stages.rerank = cloneStageCandidates(reranked)
    const rerankTrace = composeRerankTrace({ query, k, noteId, inputCount: fused.length, rerankedCandidates: reranked, rerankMs })
    const composedRetriever = strategy.name === 'heuristic' ? 'hybrid-rerank' : `hybrid-${strategy.name}`
    return {
      candidates: reranked,
      stages,
      trace: {
        ...rerankTrace,
        retriever: composedRetriever,
        traceId: trace.traceId,
        embedding: trace.embedding,
        degradation,
        timings: { ...(trace.timings as Record<string, unknown>), rerankMs, totalMs: (trace.timings as { totalMs: number }).totalMs + rerankMs },
        hybrid: trace,
      },
    }
  }

  return { candidates: fused, stages, trace }
}

export {
  cloneStageCandidate,
  cloneStageCandidates,
  rrfFuse,
  composeHybridTrace,
  retrieveHybridCandidates,
  makeEmptyVectorResult,
  makeEmptyKeywordResult,
}
