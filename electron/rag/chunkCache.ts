import {
  assertSafeNoteId,
  escapeSqlString,
  buildNoteIdEqualsWhere,
  buildChunkIdsInWhere,
} from './noteIdSql'
import { decodeHeadingPathFromStorage } from './headingPathStorage'

interface CacheMetadata {
  noteId?: unknown
  source?: unknown
  chunkIndex?: unknown
  chunkId?: unknown
  headingPath?: unknown
  blockType?: unknown
  contentHash?: unknown
  [field: string]: unknown
}

interface CacheDocument {
  metadata?: CacheMetadata
  [field: string]: unknown
}

interface CachedRow {
  vector?: unknown
  contenthash?: unknown
  source?: unknown
  chunkindex?: unknown
  blocktype?: unknown
  headingpath?: unknown
  noteid?: unknown
  chunkid?: unknown
  [field: string]: unknown
}

interface QueryChain {
  where?(filter: string): QueryChain
  limit?(limit: number): QueryChain
  toArray?(): Promise<CachedRow[]>
}

interface CacheTable {
  query?(): QueryChain
  countRows?(): Promise<number>
  toArray?(): Promise<CachedRow[]>
}

interface SplitCachedDocumentsResult {
  cachedDocs: CacheDocument[]
  metadataChangedDocs: Array<{ doc: CacheDocument; existingRow: CachedRow }>
  changedDocs: CacheDocument[]
  staleChunkIds: string[]
  replaceChunkIds: string[]
  incomingChunkIds: string[]
}

function hasReusableVector(row: CachedRow | null | undefined): boolean {
  return Array.isArray(row?.vector) || ArrayBuffer.isView(row?.vector)
}

function normalizeHeadingPathForCompare(value: unknown): string[] {
  if (Array.isArray(value)) return decodeHeadingPathFromStorage(value).map((item) => String(item ?? ''))
  if (value && typeof value !== 'string' && typeof (value as Iterable<unknown>)[Symbol.iterator] === 'function') {
    return decodeHeadingPathFromStorage(Array.from(value as Iterable<unknown>)).map((item) => String(item ?? ''))
  }
  return []
}

function metadataMatchesRow(row: CachedRow | null | undefined, doc: CacheDocument | null | undefined): boolean {
  const metadata = doc?.metadata || {}
  if (String(row?.contenthash || '') !== String(metadata.contentHash || '')) return false
  if (String(row?.source || '') !== String(metadata.source || '')) return false
  if (Number(row?.chunkindex) !== Number(metadata.chunkIndex)) return false
  if (String(row?.blocktype || '') !== String(metadata.blockType || '')) return false
  const existingPath = normalizeHeadingPathForCompare(row?.headingpath)
  const incomingPath = normalizeHeadingPathForCompare(metadata.headingPath)
  if (existingPath.length !== incomingPath.length) return false
  for (let index = 0; index < existingPath.length; index += 1) {
    if (existingPath[index] !== incomingPath[index]) return false
  }
  return true
}

async function readRowsForNote(table: CacheTable, noteId: string | null | undefined): Promise<CachedRow[]> {
  assertSafeNoteId(noteId)
  if (!noteId) return []

  if (typeof table.query === 'function') {
    const chain = table.query()
    if (chain && typeof chain.where === 'function' && typeof chain.toArray === 'function') {
      return chain.where(buildNoteIdEqualsWhere(noteId)).toArray!()
    }
  }

  const rowCount = await table.countRows!()
  if (rowCount === 0) return []

  if (typeof table.query === 'function') {
    const rows = await table.query().limit!(rowCount).toArray!()
    return rows.filter((row) => row.noteid === noteId)
  }

  if (typeof table.toArray === 'function') {
    const rows = await table.toArray()
    return rows.filter((row) => row.noteid === noteId)
  }

  return []
}

async function readRowsForNoteFiltered(table: CacheTable | null | undefined, noteId: string | null | undefined): Promise<CachedRow[]> {
  assertSafeNoteId(noteId)
  if (!noteId) return []
  if (!table || typeof table.query !== 'function') {
    throw new Error('readRowsForNoteFiltered requires a LanceDB table with query()')
  }

  const chain = table.query()
  if (!chain || typeof chain.where !== 'function' || typeof chain.toArray !== 'function') {
    throw new Error('readRowsForNoteFiltered requires query().where().toArray()')
  }
  return chain.where(buildNoteIdEqualsWhere(noteId)).toArray!()
}

/**
 * Classify incoming chunks against existing note rows.
 *
 * Row identity = chunkId. Content hash only decides whether a vector can be reused.
 * Identical body text at different positions must not collapse into one row.
 */
function splitCachedDocuments(docs: Iterable<CacheDocument> | null | undefined, existingRows: Iterable<CachedRow> | null | undefined): SplitCachedDocumentsResult {
  const existingByChunkId = new Map<string, CachedRow>()
  for (const row of existingRows || []) {
    if (typeof row.chunkid === 'string' && row.chunkid.length > 0) existingByChunkId.set(row.chunkid, row)
  }

  const poolByHash = new Map<string, CachedRow[]>()
  for (const row of existingRows || []) {
    const hash = row.contenthash
    if (typeof hash !== 'string' || hash.length === 0) continue
    const rows = poolByHash.get(hash) || []
    rows.push(row)
    poolByHash.set(hash, rows)
  }

  function claimFromPool(hash: unknown, preferredRow: CachedRow | null = null): CachedRow | null {
    if (typeof hash !== 'string' || hash.length === 0) return null
    const rows = poolByHash.get(hash)
    if (!rows || rows.length === 0) return null
    if (preferredRow) {
      const preferredIndex = rows.indexOf(preferredRow)
      if (preferredIndex >= 0) return rows.splice(preferredIndex, 1)[0]
    }
    const vectorIndex = rows.findIndex((row) => hasReusableVector(row))
    const index = vectorIndex >= 0 ? vectorIndex : 0
    return rows.splice(index, 1)[0]
  }

  const cachedDocs: CacheDocument[] = []
  const metadataChangedDocs: Array<{ doc: CacheDocument; existingRow: CachedRow }> = []
  const changedDocs: CacheDocument[] = []
  const incomingChunkIds = new Set<string>()
  const replaceChunkIds = new Set<string>()

  for (const doc of docs || []) {
    const chunkId = doc.metadata?.chunkId
    const contentHash = doc.metadata?.contentHash
    if (typeof chunkId === 'string' && chunkId.length > 0) incomingChunkIds.add(chunkId)

    const byId = typeof chunkId === 'string' && chunkId ? existingByChunkId.get(chunkId) : null
    if (byId && metadataMatchesRow(byId, doc)) {
      claimFromPool(contentHash, byId)
      cachedDocs.push(doc)
      continue
    }

    if (byId && String(byId.contenthash || '') === String(contentHash || '') && hasReusableVector(byId)) {
      claimFromPool(contentHash, byId)
      metadataChangedDocs.push({ doc, existingRow: byId })
      replaceChunkIds.add(chunkId as string)
      continue
    }

    const donor = claimFromPool(contentHash)
    if (donor && hasReusableVector(donor)) {
      metadataChangedDocs.push({ doc, existingRow: donor })
      if (typeof chunkId === 'string' && existingByChunkId.has(chunkId)) replaceChunkIds.add(chunkId)
      continue
    }

    if (byId && typeof chunkId === 'string') replaceChunkIds.add(chunkId)
    changedDocs.push(doc)
  }

  const staleChunkIds = [...existingByChunkId.keys()].filter((id) => !incomingChunkIds.has(id))
  return {
    cachedDocs,
    metadataChangedDocs,
    changedDocs,
    staleChunkIds,
    replaceChunkIds: [...replaceChunkIds],
    incomingChunkIds: [...incomingChunkIds],
  }
}

/** @deprecated Prefer buildChunkIdsInWhere — kept name for call-site clarity on stale rows. */
function buildStaleChunkDeleteWhere(noteId: string | null | undefined, staleChunkIds: Iterable<unknown> | null | undefined): string {
  return buildChunkIdsInWhere(noteId, staleChunkIds)
}

/** @deprecated Prefer buildChunkIdsInWhere for identity-based deletes. */
function buildChangedChunkDeleteWhere(noteId: string | null | undefined, chunkIds: Iterable<unknown> | null | undefined): string {
  return buildChunkIdsInWhere(noteId, chunkIds)
}

export {
  buildChangedChunkDeleteWhere,
  buildStaleChunkDeleteWhere,
  buildChunkIdsInWhere,
  hasReusableVector,
  metadataMatchesRow,
  readRowsForNote,
  readRowsForNoteFiltered,
  splitCachedDocuments,
  escapeSqlString,
  assertSafeNoteId,
}
