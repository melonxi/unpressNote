import { hashStable, normalizeString } from './evidenceContracts'

export const CATALOG_SCHEMA_VERSION = 1
export type RetrievalFreshnessStatus = 'fresh' | 'stale' | 'syncing' | 'unknown'

export interface CatalogDocument {
  id: string
  title: string
  parentId: string | null
  updatedAt: string | null
  path: string | null
  sourceRevision: string | null
  indexRevision: string | null
  freshnessStatus: RetrievalFreshnessStatus
  syncStatus: string | null
}

export interface KnowledgeCatalog {
  schemaVersion: 1
  documents: CatalogDocument[]
  corpusRevision: string
}

export interface CatalogCursor {
  v: 1
  offset: number
  filtersHash?: string
  corpusRevision?: string
  scanKey?: string
}

type CatalogInput = Record<string, unknown>

function asCatalogInput(value: unknown): CatalogInput {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as CatalogInput
    : {}
}

function normalizeFreshnessStatus(source: CatalogInput): RetrievalFreshnessStatus {
  const sourceRevision = normalizeString(source.sourceRevision ?? source.source_revision)
  const indexRevision = normalizeString(source.indexRevision ?? source.index_revision)
  const syncStatus = normalizeString(source.syncStatus ?? source.sync_status)
  const explicit = normalizeString(source.freshnessStatus ?? source.freshness ?? source.status)
  if (['pending', 'indexing', 'removing'].includes(syncStatus) || explicit === 'syncing') return 'syncing'
  if (sourceRevision && indexRevision) return sourceRevision === indexRevision ? 'fresh' : 'stale'
  if (['fresh', 'stale', 'syncing', 'unknown'].includes(explicit)) {
    return explicit as RetrievalFreshnessStatus
  }
  return 'unknown'
}

export function normalizeCatalog(input: unknown = []): KnowledgeCatalog {
  const seen = new Set<string>()
  const documents: CatalogDocument[] = []
  for (const item of (Array.isArray(input) ? input : [])) {
    const source = asCatalogInput(item)
    const id = normalizeString(source.id || source.noteId)
    if (!id || seen.has(id)) continue
    seen.add(id)
    documents.push({
      id,
      title: normalizeString(source.title) || id,
      parentId: normalizeString(source.parentId ?? source.parent_id) || null,
      updatedAt: normalizeString(source.updatedAt ?? source.updated_at) || null,
      path: normalizeString(source.path) || null,
      sourceRevision: normalizeString(source.sourceRevision ?? source.source_revision) || null,
      indexRevision: normalizeString(source.indexRevision ?? source.index_revision) || null,
      freshnessStatus: normalizeFreshnessStatus(source),
      syncStatus: normalizeString(source.syncStatus ?? source.sync_status) || null,
    })
  }
  documents.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
  const corpusRevision = hashStable(documents.map((document) => [
    document.id,
    document.sourceRevision || document.updatedAt,
    document.title,
  ]))
  return { schemaVersion: CATALOG_SCHEMA_VERSION, documents, corpusRevision }
}

export function encodeCatalogCursor(value: CatalogCursor): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

export function decodeCatalogCursor(value: unknown): CatalogCursor | null {
  try {
    const parsed = JSON.parse(Buffer.from(String(value || ''), 'base64url').toString('utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const cursor = parsed as Record<string, unknown>
    if (cursor.v !== 1 || !Number.isInteger(cursor.offset) || Number(cursor.offset) < 0) return null
    return {
      v: 1,
      offset: Number(cursor.offset),
      ...(typeof cursor.filtersHash === 'string' ? { filtersHash: cursor.filtersHash } : {}),
      ...(typeof cursor.corpusRevision === 'string' ? { corpusRevision: cursor.corpusRevision } : {}),
      ...(typeof cursor.scanKey === 'string' ? { scanKey: cursor.scanKey } : {}),
    }
  } catch {
    return null
  }
}
