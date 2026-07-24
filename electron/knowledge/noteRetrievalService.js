const {
  decodeCursor,
  encodeCursor,
  paginateRows,
  paginateToc,
  prepareModel,
} = require('../aiGeneration/tools/readNote')

const DEFAULT_SEARCH_LIMIT = 5
const MAX_SEARCH_LIMIT = 10
const DEFAULT_READ_CHARS = 4000
const MIN_READ_CHARS = 1000
const MAX_READ_CHARS = 6000
const MAX_TOC_CHARS = 2000

function clampInteger(value, fallback, min, max) {
  const parsed = Number(value)
  if (!Number.isInteger(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

function normalizeHeadingPath(value) {
  if (Array.isArray(value)) return value.filter(Boolean).map(String)
  if (value && typeof value[Symbol.iterator] === 'function') {
    return Array.from(value).filter(Boolean).map(String)
  }
  return []
}

function mapSearchResult(result, rank) {
  const [doc, distance] = result
  const metadata = doc?.metadata || {}
  const noteId = String(metadata.noteId ?? metadata.noteid ?? '')
  const chunkIndex = Number(metadata.chunkIndex ?? metadata.chunkindex ?? rank - 1)
  const headingPath = normalizeHeadingPath(metadata.headingPath ?? metadata.headingpath)
  const numericDistance = Number(distance)
  return {
    rank,
    noteId,
    noteTitle: String(metadata.noteTitle ?? metadata.source ?? noteId ?? 'Unknown Note'),
    chunkId: String(metadata.chunkId ?? metadata.chunkid ?? `${noteId}::${chunkIndex}`),
    chunkIndex,
    headingPath,
    headingLabel: headingPath.join(' / '),
    blockType: String(metadata.blockType ?? metadata.blocktype ?? ''),
    contentHash: String(metadata.contentHash ?? metadata.contenthash ?? ''),
    distance: Number.isFinite(numericDistance) ? numericDistance : null,
    score: Number.isFinite(numericDistance) ? Math.max(0, Math.min(1, 1 - numericDistance)) : null,
    content: String(doc?.pageContent || ''),
  }
}

function createNoteRetrievalService({ ragVector }) {
  if (!ragVector || typeof ragVector.performRAG !== 'function' || typeof ragVector.readNoteRows !== 'function') {
    throw new Error('createNoteRetrievalService requires ragVector search/read methods')
  }

  return {
    async search({ query, limit = DEFAULT_SEARCH_LIMIT, noteId = null } = {}) {
      const normalizedQuery = String(query || '').replace(/\s+/g, ' ').trim()
      if (!normalizedQuery) throw new Error('query is required')
      const normalizedLimit = clampInteger(limit, DEFAULT_SEARCH_LIMIT, 1, MAX_SEARCH_LIMIT)
      const normalizedNoteId = noteId == null ? null : String(noteId).trim() || null
      const output = await ragVector.performRAG(
        normalizedQuery,
        normalizedLimit,
        normalizedNoteId,
        { returnTrace: true },
      )
      const rawResults = Array.isArray(output) ? output : output?.results
      const results = (rawResults || [])
        .filter((item) => Array.isArray(item) && item[0]?.pageContent)
        .map((item, index) => mapSearchResult(item, index + 1))
      return {
        status: results.length ? 'ok' : 'no_evidence',
        query: normalizedQuery,
        noteId: normalizedNoteId,
        count: results.length,
        results,
        trace: Array.isArray(output) ? ragVector.lastRetrievalTrace ?? null : output?.trace ?? null,
      }
    },

    async read({ noteId, cursor = null, maxChars = DEFAULT_READ_CHARS } = {}) {
      const normalizedNoteId = String(noteId || '').trim()
      if (!normalizedNoteId) throw new Error('noteId is required')
      const normalizedMaxChars = clampInteger(maxChars, DEFAULT_READ_CHARS, MIN_READ_CHARS, MAX_READ_CHARS)
      const decoded = cursor ? decodeCursor(cursor) : null
      if (cursor && (!decoded || decoded.noteId !== normalizedNoteId || decoded.mode !== 'global')) {
        return { status: 'invalid_cursor', noteId: normalizedNoteId, count: 0, evidence: [] }
      }

      const model = prepareModel(await ragVector.readNoteRows(normalizedNoteId))
      if (!model.renderedRows.length) {
        return { status: 'not_found', noteId: normalizedNoteId, count: 0, evidence: [] }
      }

      const page = paginateRows(model.renderedRows, {
        maxChars: normalizedMaxChars,
        ...(decoded?.state || { startIndex: 0, charOffset: 0 }),
      })
      const toc = cursor ? null : paginateToc(model.tocItems, MAX_TOC_CHARS, 0)
      const evidence = page.evidence.map((item) => ({
        noteId: item.noteId,
        noteTitle: model.noteTitle,
        chunkId: item.chunkId,
        chunkIndex: item.chunkIndex,
        headingPath: item.headingPath,
        headingLabel: item.headingPath.filter(Boolean).join(' / '),
        blockType: item.blockType,
        contentHash: item.contentHash,
        excerptStart: item.excerptStart,
        excerptEnd: item.excerptEnd,
        content: item.content,
      }))
      return {
        status: 'ok',
        noteId: normalizedNoteId,
        noteTitle: model.noteTitle,
        totalChunks: model.totalChunks,
        totalChars: model.totalChars,
        count: evidence.length,
        evidence,
        toc: toc?.items ?? undefined,
        tocTruncated: toc?.hasMore ?? undefined,
        hasMore: page.hasMore,
        nextCursor: page.nextState
          ? encodeCursor({ v: 1, noteId: normalizedNoteId, mode: 'global', state: page.nextState })
          : undefined,
      }
    },
  }
}

module.exports = {
  DEFAULT_READ_CHARS,
  DEFAULT_SEARCH_LIMIT,
  MAX_READ_CHARS,
  MAX_SEARCH_LIMIT,
  MIN_READ_CHARS,
  clampInteger,
  createNoteRetrievalService,
  mapSearchResult,
}
