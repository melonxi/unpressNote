const { retrieveVectorCandidates, buildPreview, buildTraceId } = require('./vectorRetriever')
const { retrieveKeywordCandidates } = require('./keywordRetriever')
const { rerankCandidates, composeRerankTrace } = require('./reranker')
const { applyRerankStrategy, createHeuristicStrategy } = require('./rerankStrategy')

const HYBRID_OVERFETCH = 20
const HYBRID_RRF_C = 60
const DEFAULT_RRF_NAMES = ['vector', 'keyword']

function cloneStageCandidate(candidate) {
  if (!candidate) return candidate
  return {
    ...candidate,
    metadata: {
      ...(candidate.metadata || {}),
      headingPath: Array.isArray(candidate.metadata?.headingPath)
        ? [...candidate.metadata.headingPath]
        : [],
    },
    sourceRanks: candidate.sourceRanks ? { ...candidate.sourceRanks } : candidate.sourceRanks,
    rerank: candidate.rerank
      ? {
        ...candidate.rerank,
        signals: candidate.rerank.signals ? { ...candidate.rerank.signals } : candidate.rerank.signals,
      }
      : candidate.rerank,
  }
}

function cloneStageCandidates(candidates) {
  return (Array.isArray(candidates) ? candidates : []).map(cloneStageCandidate)
}

function rrfFuse(rankedLists, { c = HYBRID_RRF_C, k, names = DEFAULT_RRF_NAMES } = {}) {
  const acc = new Map()
  const initialSourceRanks = () => {
    const obj = {}
    for (const n of DEFAULT_RRF_NAMES) obj[n] = null
    return obj
  }

  rankedLists.forEach((list, listIdx) => {
    const sourceName = names[listIdx] || `list${listIdx}`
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
        const sourceRanks = names === DEFAULT_RRF_NAMES
          ? initialSourceRanks()
          : {}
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

function composeHybridTrace({
  query, k, noteId, questionId,
  vectorTrace, keywordTrace, fusedCandidates,
  fuseMs, overfetch = HYBRID_OVERFETCH, c = HYBRID_RRF_C,
  now = () => Date.now(),
}) {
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
      totalMs: vectorTrace.timings.embedMs
        + vectorTrace.timings.searchMs
        + keywordTrace.timings.totalMs
        + fuseMs,
    },
    fusion: {
      rrfC: c,
      overfetch,
      vectorCount: vectorTrace.candidates.length,
      keywordCount: keywordTrace.candidates.length,
      fusedUniqueCount: fusedCandidates.length,
      finalK: k,
    },
    candidates: fusedCandidates.map((c) => ({
      rank: c.rank,
      rrfScore: c.rrfScore,
      sourceRanks: c.sourceRanks,
      noteId: c.metadata.noteId,
      chunkId: c.metadata.chunkId,
      headingPath: c.metadata.headingPath,
      blockType: c.metadata.blockType,
      distance: c.distance,
      displaySimilarity: c.displaySimilarity,
      contentHash: c.metadata.contentHash,
      preview: buildPreview(c.pageContent),
    })),
  }
}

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
}) {
  const queryVector = await embeddings.embedQuery(query)

  const vectorPromise = retrieveVectorCandidates({
    query, queryVector, k: HYBRID_OVERFETCH, noteId,
    table, embeddings, questionId, now,
  })

  const keywordPromise = retrieveKeywordCandidates({
    query, k: HYBRID_OVERFETCH, noteId,
    keywordIndex, questionId, now,
  }).catch((err) => {
    const tag = questionId || query.slice(0, 32)
    throw new Error(`RAG keyword retrieval failed for query ${tag}: ${err.message}`)
  })

  const [vectorResult, keywordResult] = await Promise.all([vectorPromise, keywordPromise])

  const fuseStart = now()
  const fused = rrfFuse(
    [vectorResult.candidates, keywordResult.candidates],
    { c: HYBRID_RRF_C, k: rerank ? HYBRID_OVERFETCH : k },
  )
  const fuseMs = now() - fuseStart

  const trace = composeHybridTrace({
    query, k: rerank ? HYBRID_OVERFETCH : k, noteId, questionId,
    vectorTrace: vectorResult.trace,
    keywordTrace: keywordResult.trace,
    fusedCandidates: fused,
    fuseMs,
    now,
  })
  const stages = {
    vector: cloneStageCandidates(vectorResult.candidates),
    keyword: cloneStageCandidates(keywordResult.candidates),
    hybrid: cloneStageCandidates(fused),
    rerank: [],
  }

  if (rerank) {
    const strategy = rerankStrategy || createHeuristicStrategy()
    const rerankStart = now()
    const reranked = await applyRerankStrategy({ strategy, query, candidates: fused, k })
    const rerankMs = now() - rerankStart
    stages.rerank = cloneStageCandidates(reranked)
    const rerankTrace = composeRerankTrace({
      query,
      k,
      noteId,
      inputCount: fused.length,
      rerankedCandidates: reranked,
      rerankMs,
    })
    const composedRetriever = strategy.name === 'heuristic'
      ? 'hybrid-rerank'
      : `hybrid-${strategy.name}`
    return {
      candidates: reranked,
      stages,
      trace: {
        ...rerankTrace,
        retriever: composedRetriever,
        traceId: trace.traceId,
        embedding: trace.embedding,
        timings: {
          ...trace.timings,
          rerankMs,
          totalMs: trace.timings.totalMs + rerankMs,
        },
        hybrid: trace,
      },
    }
  }

  return { candidates: fused, stages, trace }
}

module.exports = {
  HYBRID_OVERFETCH,
  HYBRID_RRF_C,
  cloneStageCandidate,
  cloneStageCandidates,
  rrfFuse,
  composeHybridTrace,
  retrieveHybridCandidates,
}
