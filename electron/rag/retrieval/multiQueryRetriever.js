const {
  HYBRID_OVERFETCH,
  HYBRID_RRF_C,
  cloneStageCandidates,
  rrfFuse,
  retrieveHybridCandidates,
} = require('./hybridRetriever')
const { applyRerankStrategy, createHeuristicStrategy } = require('./rerankStrategy')
const { buildPreview } = require('./vectorRetriever')

function composeRerankedCandidateTrace(candidate) {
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

function flattenStageCandidates(perQueryResults, stageName) {
  return cloneStageCandidates(
    perQueryResults.flatMap((result) => result.stages?.[stageName] || []),
  )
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
}) {
  if (!Array.isArray(queries) || queries.length === 0) {
    throw new Error('retrieveMultiQuery requires a non-empty queries array')
  }

  if (queries.length === 1) {
    return retrieveHybridCandidates({
      query: queries[0],
      k, noteId, table, embeddings, keywordIndex,
      questionId, rerank: true, rerankStrategy, now,
      onKeywordUnavailable,
    })
  }

  const tStart = now()

  const perQueryResults = await Promise.all(
    queries.map((query) => retrieveHybridCandidates({
      query,
      k: HYBRID_OVERFETCH,
      noteId, table, embeddings, keywordIndex,
      questionId, rerank: false, now,
      onKeywordUnavailable,
    })),
  )

  const fuseStart = now()
  const fused = rrfFuse(
    perQueryResults.map((r) => r.candidates),
    {
      c: HYBRID_RRF_C,
      k: HYBRID_OVERFETCH,
      names: queries.map((_, i) => `q${i}`),
    },
  )
  const fuseMs = now() - fuseStart

  const strategy = rerankStrategy || createHeuristicStrategy()
  const rerankStart = now()
  const reranked = await applyRerankStrategy({
    strategy,
    query: queries[0],
    candidates: fused,
    k,
  })
  const rerankMs = now() - rerankStart

  const totalMs = now() - tStart
  const perQueryMaxMs = perQueryResults.reduce(
    (m, r) => Math.max(m, r.trace?.timings?.totalMs ?? 0),
    0,
  )
  const composedRetriever = strategy.name === 'heuristic'
    ? 'multi-query'
    : `multi-query-${strategy.name}`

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
      queries: [...queries],
      k,
      noteId,
      perQueryTraces: perQueryResults.map((r, i) => ({
        query: queries[i],
        embedMs: r.trace?.timings?.embedMs ?? null,
        vectorSearchMs: r.trace?.timings?.vectorSearchMs ?? null,
        keywordSearchMs: r.trace?.timings?.keywordSearchMs ?? null,
        fuseMs: r.trace?.timings?.fuseMs ?? null,
        totalMs: r.trace?.timings?.totalMs ?? null,
        degradation: r.trace?.degradation ?? null,
        candidates: r.trace?.candidates ?? [],
      })),
      candidates: reranked.map(composeRerankedCandidateTrace),
      fusion: {
        numQueries: queries.length,
        fusedUniqueCount: fused.length,
        rrfC: HYBRID_RRF_C,
        overfetch: HYBRID_OVERFETCH,
        finalK: k,
      },
      rerank: {
        inputCount: fused.length,
        outputCount: reranked.length,
        rerankMs,
      },
      timings: {
        totalMs,
        perQueryMaxMs,
        fuseMs,
        rerankMs,
      },
    },
  }
}

module.exports = { retrieveMultiQuery }
