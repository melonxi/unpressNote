const {
  mapRagSearchResultItem,
  normalizeHeadingPath,
} = require('../../embedding/ragVectorIndex')

const TRACE_PREVIEW_MAX_CHARS = 200
const NOTE_ID_PATTERN = /^[A-Za-z0-9_\-:]+$/

function buildPreview(text) {
  if (typeof text !== 'string') return ''
  const collapsed = text.replace(/\s+/g, ' ').trim()
  if (collapsed.length <= TRACE_PREVIEW_MAX_CHARS) return collapsed
  return `${collapsed.slice(0, TRACE_PREVIEW_MAX_CHARS)}...`
}

function pad2(n) { return String(n).padStart(2, '0') }

function formatYyyymmddUtc(date) {
  return `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}`
}

function buildTraceId({ questionId, timestamp }) {
  const stamp = formatYyyymmddUtc(new Date(timestamp))
  const suffix = questionId || String(timestamp)
  return `rt-${stamp}-${suffix}`
}

function assertSafeNoteId(noteId) {
  if (noteId == null) return
  if (typeof noteId !== 'string' || !NOTE_ID_PATTERN.test(noteId)) {
    throw new Error('noteId contains unsupported characters for RAG retrieval filter')
  }
}

async function retrieveVectorCandidates({
  query,
  queryVector = null,
  k = 5,
  noteId = null,
  table,
  embeddings,
  questionId = null,
  now = () => Date.now(),
}) {
  assertSafeNoteId(noteId)

  const t0 = now()
  let resolvedVector = queryVector
  if (resolvedVector == null) {
    resolvedVector = await embeddings.embedQuery(query)
  }
  const t1 = now()
  const embedMs = queryVector == null ? t1 - t0 : 0

  let searchChain = table.search(resolvedVector).distanceType('cosine').limit(k)
  if (noteId) {
    searchChain = searchChain.where(`noteid = "${noteId}"`)
  }

  const tSearchStart = now()
  const rows = await searchChain.toArray()
  const tSearchEnd = now()

  const candidates = rows.map((row, index) => {
    const [document, distance] = mapRagSearchResultItem(row)
    return {
      rank: index + 1,
      distance,
      displaySimilarity: 1 - distance,
      pageContent: document.pageContent,
      metadata: {
        ...document.metadata,
        headingPath: normalizeHeadingPath(document.metadata.headingPath),
      },
    }
  })

  const tEnd = now()

  const trace = {
    traceId: buildTraceId({ questionId, timestamp: tEnd }),
    retriever: 'vector',
    query,
    k,
    noteId,
    embedding: {
      provider: embeddings.config.interfaceType,
      model: embeddings.config.model,
      dim: Array.isArray(resolvedVector) ? resolvedVector.length : null,
    },
    timings: {
      embedMs,
      searchMs: tSearchEnd - tSearchStart,
      totalMs: tEnd - t0,
    },
    candidates: candidates.map((c) => ({
      rank: c.rank,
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

  return { candidates, trace }
}

module.exports = {
  TRACE_PREVIEW_MAX_CHARS,
  NOTE_ID_PATTERN,
  buildPreview,
  buildTraceId,
  assertSafeNoteId,
  retrieveVectorCandidates,
}
