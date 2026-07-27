import {
  decodeCursor,
  encodeCursor,
  paginateRows,
  paginateToc,
  prepareModel,
} from '../aiGeneration/tools/noteContextCore'

type RecordValue = Record<string, unknown>
type RetrievalRow = [RecordValue, unknown]

export const DEFAULT_SEARCH_LIMIT = 5
export const MAX_SEARCH_LIMIT = 10
export const DEFAULT_READ_CHARS = 4000
export const MIN_READ_CHARS = 1000
export const MAX_READ_CHARS = 6000
const MAX_TOC_CHARS = 2000

export interface NoteRetrievalVector {
  performRAG(query: string, limit: number, noteId: string | null, options: RecordValue): Promise<unknown>
  readIndexedNoteRows(noteId: string): Promise<unknown>
  lastRetrievalTrace?: unknown
}

export interface NoteRetrievalServiceOptions {
  ragVector?: NoteRetrievalVector
}

function asRecord(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {}
}

export function clampInteger(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value)
  if (!Number.isInteger(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

function normalizeHeadingPath(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter(Boolean).map(String)
  if (value && typeof value === 'object' && Symbol.iterator in value) {
    return Array.from(value as Iterable<unknown>).filter(Boolean).map(String)
  }
  return []
}

export function mapSearchResult(result: RetrievalRow, rank: number) {
  const [rawDocument, distance] = result
  const document = asRecord(rawDocument)
  const metadata = asRecord(document.metadata)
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
    content: String(document.pageContent || ''),
  }
}

function asRetrievalRows(value: unknown): RetrievalRow[] {
  return (Array.isArray(value) ? value : []).filter((item): item is RetrievalRow => {
    if (!Array.isArray(item) || item.length < 2) return false
    return Boolean(asRecord(item[0]).pageContent)
  })
}

export function createNoteRetrievalService({ ragVector }: NoteRetrievalServiceOptions) {
  if (!ragVector || typeof ragVector.performRAG !== 'function' || typeof ragVector.readIndexedNoteRows !== 'function') {
    throw new Error('createNoteRetrievalService requires ragVector search/read methods')
  }

  return {
    async search({ query, limit = DEFAULT_SEARCH_LIMIT, noteId = null }: { query?: unknown; limit?: unknown; noteId?: unknown } = {}) {
      const normalizedQuery = String(query || '').replace(/\s+/g, ' ').trim()
      if (!normalizedQuery) throw new Error('query is required')
      const normalizedLimit = clampInteger(limit, DEFAULT_SEARCH_LIMIT, 1, MAX_SEARCH_LIMIT)
      const normalizedNoteId = noteId == null ? null : String(noteId).trim() || null
      const output = await ragVector.performRAG(normalizedQuery, normalizedLimit, normalizedNoteId, { returnTrace: true })
      const outputRecord = asRecord(output)
      const rawResults = Array.isArray(output) ? output : outputRecord.results
      const results = asRetrievalRows(rawResults).map((item, index) => mapSearchResult(item, index + 1))
      return {
        status: results.length ? 'ok' : 'no_evidence',
        query: normalizedQuery,
        noteId: normalizedNoteId,
        count: results.length,
        results,
        trace: Array.isArray(output) ? ragVector.lastRetrievalTrace ?? null : outputRecord.trace ?? null,
      }
    },

    async read({ noteId, cursor = null, maxChars = DEFAULT_READ_CHARS }: { noteId?: unknown; cursor?: unknown; maxChars?: unknown } = {}) {
      const normalizedNoteId = String(noteId || '').trim()
      if (!normalizedNoteId) throw new Error('noteId is required')
      const normalizedMaxChars = clampInteger(maxChars, DEFAULT_READ_CHARS, MIN_READ_CHARS, MAX_READ_CHARS)
      const decoded = cursor ? decodeCursor(cursor) : null
      if (cursor && (!decoded || decoded.noteId !== normalizedNoteId || decoded.mode !== 'global')) {
        return { status: 'invalid_cursor', noteId: normalizedNoteId, count: 0, evidence: [] }
      }

      const model = prepareModel(await ragVector.readIndexedNoteRows(normalizedNoteId))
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
