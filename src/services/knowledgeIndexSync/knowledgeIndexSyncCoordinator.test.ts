import assert from 'node:assert/strict'
import test from 'node:test'

import {
  KnowledgeIndexSyncCoordinator,
  createLocalStorageKnowledgeIndexSyncPersistence,
} from './knowledgeIndexSyncCoordinator'

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const entries = new Map<string, string>()
  return {
    getItem(key) {
      return entries.get(key) ?? null
    },
    removeItem(key) {
      entries.delete(key)
    },
    setItem(key, value) {
      entries.set(key, String(value))
    },
  }
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

test('coalesces rapid note edits into one upsert', async () => {
  const calls: string[] = []
  const coordinator = new KnowledgeIndexSyncCoordinator({
    resolveOperation: () => 'upsert',
    upsert: async (noteId) => {
      calls.push(noteId)
    },
    remove: async () => {},
    persistence: createLocalStorageKnowledgeIndexSyncPersistence(createMemoryStorage()),
    debounceMs: 10,
  })

  coordinator.schedule('note-1', 'content')
  coordinator.schedule('note-1', 'content')
  coordinator.schedule('note-1', 'title')

  await new Promise((resolve) => setTimeout(resolve, 30))
  await coordinator.waitForIdle()

  assert.deepEqual(calls, ['note-1'])
  assert.deepEqual(coordinator.getPendingJobs(), [])
  coordinator.dispose()
})

test('serializes a newer edit behind an in-flight write', async () => {
  const firstWriteStarted = deferred()
  const releaseFirstWrite = deferred()
  const writes: string[] = []
  let content = 'old'
  let callCount = 0
  const coordinator = new KnowledgeIndexSyncCoordinator({
    resolveOperation: () => 'upsert',
    upsert: async () => {
      callCount += 1
      const snapshot = content
      if (callCount === 1) {
        firstWriteStarted.resolve()
        await releaseFirstWrite.promise
      }
      writes.push(snapshot)
    },
    remove: async () => {},
    persistence: createLocalStorageKnowledgeIndexSyncPersistence(createMemoryStorage()),
  })

  const first = coordinator.syncNow('note-1', 'content')
  await firstWriteStarted.promise
  content = 'new'
  const second = coordinator.syncNow('note-1', 'content')
  releaseFirstWrite.resolve()

  await Promise.all([first, second])

  assert.deepEqual(writes, ['old', 'new'])
  assert.deepEqual(coordinator.getPendingJobs(), [])
  coordinator.dispose()
})

test('resolves the operation from current note state at execution time', async () => {
  const operations: string[] = []
  let shouldIndex = true
  const coordinator = new KnowledgeIndexSyncCoordinator({
    resolveOperation: () => shouldIndex ? 'upsert' : 'remove',
    upsert: async () => {
      operations.push('upsert')
    },
    remove: async () => {
      operations.push('remove')
    },
    persistence: createLocalStorageKnowledgeIndexSyncPersistence(createMemoryStorage()),
    debounceMs: 10,
  })

  coordinator.schedule('note-1', 'content')
  shouldIndex = false

  await new Promise((resolve) => setTimeout(resolve, 30))
  await coordinator.waitForIdle()

  assert.deepEqual(operations, ['remove'])
  coordinator.dispose()
})

test('retains a failed job and resumes it with a new coordinator', async () => {
  const storage = createMemoryStorage()
  const persistence = createLocalStorageKnowledgeIndexSyncPersistence(storage)
  const failedCoordinator = new KnowledgeIndexSyncCoordinator({
    resolveOperation: () => 'upsert',
    upsert: async () => {
      throw new Error('embedding unavailable')
    },
    remove: async () => {},
    persistence,
    maxAutomaticAttempts: 1,
  })

  await assert.rejects(
    () => failedCoordinator.syncNow('note-1', 'content'),
    /embedding unavailable/,
  )
  assert.equal(failedCoordinator.getPendingJobs().length, 1)
  failedCoordinator.dispose()

  const resumedCalls: string[] = []
  const resumedCoordinator = new KnowledgeIndexSyncCoordinator({
    resolveOperation: () => 'upsert',
    upsert: async (noteId) => {
      resumedCalls.push(noteId)
    },
    remove: async () => {},
    persistence,
  })

  await resumedCoordinator.resumePending()

  assert.deepEqual(resumedCalls, ['note-1'])
  assert.deepEqual(resumedCoordinator.getPendingJobs(), [])
  assert.equal(storage.getItem('knowledge-index-sync-jobs-v1'), null)
  resumedCoordinator.dispose()
})

test('a failed note does not block later notes', async () => {
  const completed: string[] = []
  const coordinator = new KnowledgeIndexSyncCoordinator({
    resolveOperation: () => 'upsert',
    upsert: async (noteId) => {
      if (noteId === 'note-failed') throw new Error('failed note')
      completed.push(noteId)
    },
    remove: async () => {},
    persistence: createLocalStorageKnowledgeIndexSyncPersistence(createMemoryStorage()),
    maxAutomaticAttempts: 1,
  })

  const failed = coordinator.syncNow('note-failed', 'content')
  const succeeded = coordinator.syncNow('note-ready', 'content')

  await assert.rejects(() => failed, /failed note/)
  await succeeded

  assert.deepEqual(completed, ['note-ready'])
  assert.deepEqual(
    coordinator.getPendingJobs().map((job) => job.noteId),
    ['note-failed'],
  )
  coordinator.dispose()
})

test('records the source revision only after that revision is indexed successfully', async () => {
  let sourceRevision = '7'
  const writes: Array<{ noteId: string; sourceRevision: string | null }> = []
  const statuses: Array<{ phase: string; sourceRevision: string | null; indexRevision: string | null }> = []
  const coordinator = new KnowledgeIndexSyncCoordinator({
    resolveOperation: () => 'upsert',
    getSourceRevision: () => sourceRevision,
    upsert: async (noteId, revision) => {
      writes.push({ noteId, sourceRevision: revision })
    },
    remove: async () => {},
    persistence: createLocalStorageKnowledgeIndexSyncPersistence(createMemoryStorage()),
    onStatus: (status) => statuses.push(status),
  })

  await coordinator.syncNow('note-1', 'content')

  assert.deepEqual(writes, [{ noteId: 'note-1', sourceRevision: '7' }])
  assert.equal(statuses.at(-1)?.phase, 'ready')
  assert.equal(statuses.at(-1)?.sourceRevision, '7')
  assert.equal(statuses.at(-1)?.indexRevision, '7')
  coordinator.dispose()
})
