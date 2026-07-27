import assert from 'node:assert/strict'
import test from 'node:test'

import {
  applyKnowledgeIndexSyncStatus,
  deriveKnowledgeIndexFreshness,
  loadKnowledgeIndexRevisionMap,
  saveKnowledgeIndexRevisionMap,
} from './knowledgeIndexRevisionState'

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, String(value)),
    removeItem: (key) => entries.delete(key),
  }
}

test('derives fresh, stale, syncing and unknown from persisted revisions', () => {
  const base = {
    noteId: 'n1',
    sourceRevision: '3',
    indexRevision: '3',
    syncPhase: 'ready' as const,
    updatedAt: '2026-07-26T00:00:00.000Z',
  }
  assert.equal(deriveKnowledgeIndexFreshness('3', base).status, 'fresh')
  assert.equal(deriveKnowledgeIndexFreshness('4', base).status, 'stale')
  assert.equal(deriveKnowledgeIndexFreshness('4', { ...base, syncPhase: 'indexing' }).status, 'syncing')
  assert.equal(deriveKnowledgeIndexFreshness('4', null).status, 'unknown')
})

test('a failed sync preserves the last successful index revision across restart', () => {
  const storage = createMemoryStorage()
  const ready = applyKnowledgeIndexSyncStatus(undefined, {
    noteId: 'n1',
    phase: 'ready',
    operation: 'upsert',
    reason: 'content',
    attempts: 0,
    updatedAt: '2026-07-26T00:00:00.000Z',
    sourceRevision: '3',
    indexRevision: '3',
  })
  const failed = applyKnowledgeIndexSyncStatus(ready, {
    noteId: 'n1',
    phase: 'failed',
    operation: 'upsert',
    reason: 'content',
    attempts: 1,
    updatedAt: '2026-07-26T00:01:00.000Z',
    sourceRevision: '4',
    indexRevision: null,
    error: 'embedding unavailable',
  })
  saveKnowledgeIndexRevisionMap(storage, { n1: failed })

  const restored = loadKnowledgeIndexRevisionMap(storage)
  assert.equal(restored.n1.indexRevision, '3')
  assert.equal(deriveKnowledgeIndexFreshness('4', restored.n1).status, 'stale')
})
