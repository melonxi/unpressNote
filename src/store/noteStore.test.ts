import assert from 'node:assert/strict'
import test from 'node:test'
import 'fake-indexeddb/auto'

import Dexie from 'dexie'
import { createPinia, setActivePinia } from 'pinia'

import { useNoteStore } from './noteStore'

function createMemoryStorage(): Storage {
  const entries = new Map<string, string>()
  return {
    get length() { return entries.size },
    clear() { entries.clear() },
    getItem(key) { return entries.get(key) ?? null },
    key(index) { return [...entries.keys()][index] ?? null },
    removeItem(key) { entries.delete(key) },
    setItem(key, value) { entries.set(key, String(value)) },
  }
}

test('new root notes appear at the root and use the public trash path', async () => {
  await Dexie.delete('NotesDB')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: createMemoryStorage(),
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      addEventListener: () => {},
      removeEventListener: () => {},
      electronAPI: {
        initializeVectorStores: async () => true,
        removeDocumentsFromVectorStore: async () => true,
      },
    },
  })
  setActivePinia(createPinia())

  const store = useNoteStore()
  const noteId = await store.createNote('0', '根笔记')

  assert.equal(store.rootNotes.some(note => note.id === noteId), true)

  await store.deleteNote(noteId)

  assert.equal(store.trashNotes.some(note => note.id === noteId), true)
})

test('imported notes persist provenance and enter the knowledge index before returning', async () => {
  await Dexie.delete('NotesDB')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: createMemoryStorage() })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      addEventListener: () => {}, removeEventListener: () => {},
      electronAPI: {
        initializeVectorStores: async () => true,
        addDocumentToVectorStore: async () => ({ indexedChunks: 1 }),
        addDocumentToVectorStoreCached: async () => ({ indexedChunks: 1 }),
        removeDocumentsFromVectorStore: async () => true,
      },
    },
  })
  setActivePinia(createPinia())
  const store = useNoteStore()
  const noteId = await store.createNote('0', '导入的文档', {
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '可检索正文' }] }] },
    isInKnowledgeBase: true,
    source: { kind: 'text', filename: 'demo.txt', importedAt: '2026-07-27T00:00:00.000Z' },
  })

  assert.equal(store.noteTreeMap[noteId]?.is_in_knowledge_base, true)
  assert.equal(store.noteTreeMap[noteId]?.source?.filename, 'demo.txt')
  assert.equal(store.knowledgeIndexSyncStatus[noteId]?.phase, 'ready')
})

test('knowledge notes follow content, title, trash, and restore index lifecycle', async () => {
  await Dexie.delete('NotesDB')
  const indexedBatches: unknown[][] = []
  const removedNoteIds: string[] = []
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: createMemoryStorage(),
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      addEventListener: () => {},
      removeEventListener: () => {},
      electronAPI: {
        initializeVectorStores: async () => true,
        addDocumentToVectorStore: async (docs: unknown[]) => {
          indexedBatches.push(docs)
          return { indexedChunks: docs.length }
        },
        addDocumentToVectorStoreCached: async (docs: unknown[]) => {
          indexedBatches.push(docs)
          return { indexedChunks: docs.length }
        },
        removeDocumentsFromVectorStore: async (noteId: string) => {
          removedNoteIds.push(noteId)
          return true
        },
        removeNoteFromVectorStore: async () => true,
      },
    },
  })
  setActivePinia(createPinia())

  const store = useNoteStore()
  const noteId = await store.createNote('0', '初始标题')
  await store.updateNoteInEditor(noteId, 'content', {
    type: 'doc',
    content: [{
      type: 'paragraph',
      content: [{ type: 'text', text: '第一版知识库正文' }],
    }],
  })

  assert.equal(indexedBatches.length, 0)

  await store.updateNoteInEditor(noteId, 'is_in_knowledge_base', true)
  assert.equal(indexedBatches.length, 1)
  assert.equal(store.getKnowledgeIndexFreshness(noteId).status, 'fresh')
  assert.equal(
    store.getKnowledgeIndexFreshness(noteId).sourceRevision,
    store.getKnowledgeIndexFreshness(noteId).indexRevision,
  )

  await store.updateNoteInEditor(noteId, 'title', '新标题')
  assert.equal(store.knowledgeIndexSyncStatus[noteId]?.phase, 'pending')
  assert.equal(store.getKnowledgeIndexFreshness(noteId).status, 'syncing')
  await store.syncKnowledgeIndexNow(noteId, 'test-flush-title')
  assert.equal(indexedBatches.length, 2)
  assert.equal(
    (indexedBatches.at(-1)?.[0] as { metadata?: { source?: string } })?.metadata?.source,
    '新标题',
  )

  await store.updateNoteInEditor(noteId, 'content', {
    type: 'doc',
    content: [{
      type: 'paragraph',
      content: [{ type: 'text', text: '第二版知识库正文' }],
    }],
  })
  assert.equal(store.knowledgeIndexSyncStatus[noteId]?.phase, 'pending')
  assert.equal(store.getKnowledgeIndexFreshness(noteId).status, 'syncing')
  await store.syncKnowledgeIndexNow(noteId, 'test-flush-content')
  assert.equal(indexedBatches.length, 3)
  assert.equal(store.getKnowledgeIndexFreshness(noteId).status, 'fresh')
  assert.match(
    String((indexedBatches.at(-1)?.[0] as { pageContent?: string })?.pageContent),
    /第二版知识库正文/,
  )

  await store.moveNoteToTrashWithoutChildren(noteId)
  assert.equal(removedNoteIds.at(-1), noteId)

  await store.restoreNoteFromTrash(noteId)
  assert.equal(indexedBatches.length, 4)
  assert.equal(store.knowledgeIndexSyncStatus[noteId]?.phase, 'ready')

  await store.toggleKnowledgeBaseStatus(noteId)
  assert.equal(store.noteTreeMap[noteId].is_in_knowledge_base, false)
  assert.equal(removedNoteIds.at(-1), noteId)
  assert.equal(store.knowledgeIndexSyncStatus[noteId]?.phase, 'removed')

  await store.moveNoteToTrashWithoutChildren(noteId)
  const removalsBeforePermanentDelete = removedNoteIds.length
  await store.deleteNote(noteId)
  assert.equal(store.noteTreeMap[noteId], undefined)
  assert.equal(removedNoteIds.length, removalsBeforePermanentDelete + 1)
})
