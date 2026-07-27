import type {
  KnowledgeIndexSyncPhase,
  KnowledgeIndexSyncStatus,
} from './knowledgeIndexSyncCoordinator'

export type KnowledgeIndexFreshnessStatus = 'fresh' | 'stale' | 'syncing' | 'unknown'

export interface KnowledgeIndexRevisionRecord {
  noteId: string
  sourceRevision: string | null
  indexRevision: string | null
  syncPhase: KnowledgeIndexSyncPhase | 'unknown'
  updatedAt: string
  error?: string
}

export interface KnowledgeIndexFreshness {
  sourceRevision: string | null
  indexRevision: string | null
  status: KnowledgeIndexFreshnessStatus
  syncPhase: KnowledgeIndexSyncPhase | 'unknown'
  updatedAt: string | null
  error?: string
}

export type KnowledgeIndexRevisionMap = Record<string, KnowledgeIndexRevisionRecord>

const ACTIVE_PHASES = new Set<KnowledgeIndexSyncPhase>(['pending', 'indexing', 'removing'])

function normalizeRevision(value: unknown): string | null {
  const revision = String(value ?? '').trim()
  return revision || null
}

function isSyncPhase(value: unknown): value is KnowledgeIndexSyncPhase {
  return ['pending', 'indexing', 'removing', 'ready', 'removed', 'failed'].includes(String(value))
}

function normalizeRecord(value: unknown): KnowledgeIndexRevisionRecord | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Partial<KnowledgeIndexRevisionRecord>
  if (!record.noteId || !record.updatedAt) return null
  return {
    noteId: String(record.noteId),
    sourceRevision: normalizeRevision(record.sourceRevision),
    indexRevision: normalizeRevision(record.indexRevision),
    syncPhase: isSyncPhase(record.syncPhase) ? record.syncPhase : 'unknown',
    updatedAt: String(record.updatedAt),
    ...(record.error ? { error: String(record.error) } : {}),
  }
}

export function loadKnowledgeIndexRevisionMap(
  storage: Pick<Storage, 'getItem'>,
  key = 'knowledge-index-revisions-v1',
): KnowledgeIndexRevisionMap {
  try {
    const serialized = storage.getItem(key)
    if (!serialized) return {}
    const parsed: unknown = JSON.parse(serialized)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: KnowledgeIndexRevisionMap = {}
    for (const value of Object.values(parsed)) {
      const record = normalizeRecord(value)
      if (record) result[record.noteId] = record
    }
    return result
  } catch {
    return {}
  }
}

export function saveKnowledgeIndexRevisionMap(
  storage: Pick<Storage, 'setItem' | 'removeItem'>,
  records: KnowledgeIndexRevisionMap,
  key = 'knowledge-index-revisions-v1',
): void {
  if (Object.keys(records).length === 0) {
    storage.removeItem(key)
    return
  }
  storage.setItem(key, JSON.stringify(records))
}

export function applyKnowledgeIndexSyncStatus(
  previous: KnowledgeIndexRevisionRecord | undefined,
  status: KnowledgeIndexSyncStatus,
): KnowledgeIndexRevisionRecord {
  const removed = status.phase === 'removed'
  const ready = status.phase === 'ready'
  return {
    noteId: status.noteId,
    sourceRevision: status.sourceRevision,
    indexRevision: ready
      ? status.indexRevision
      : removed
        ? null
        : previous?.indexRevision ?? null,
    syncPhase: status.phase,
    updatedAt: status.updatedAt,
    ...(status.error ? { error: status.error } : {}),
  }
}

export function deriveKnowledgeIndexFreshness(
  sourceRevision: unknown,
  record?: KnowledgeIndexRevisionRecord | null,
): KnowledgeIndexFreshness {
  const source = normalizeRevision(sourceRevision)
  const index = normalizeRevision(record?.indexRevision)
  const syncPhase = record?.syncPhase || 'unknown'
  let status: KnowledgeIndexFreshnessStatus
  if (isSyncPhase(syncPhase) && ACTIVE_PHASES.has(syncPhase)) status = 'syncing'
  else if (source && index && source === index) status = 'fresh'
  else if (source && index && source !== index) status = 'stale'
  else status = 'unknown'
  return {
    sourceRevision: source,
    indexRevision: index,
    status,
    syncPhase,
    updatedAt: record?.updatedAt || null,
    ...(record?.error ? { error: record.error } : {}),
  }
}
