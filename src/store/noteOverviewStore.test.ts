import assert from 'node:assert/strict'
import test from 'node:test'
import 'fake-indexeddb/auto'

import Dexie from 'dexie'
import { createPinia, setActivePinia } from 'pinia'

import { useNoteOverviewStore } from './noteOverviewStore'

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

test('setFlashcards creates a new overview with the supplied flashcards', async () => {
  await Dexie.delete('NoteOverviewDB')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: createMemoryStorage(),
  })
  setActivePinia(createPinia())
  const store = useNoteOverviewStore()

  await store.setFlashcards('note-1', [{ id: 1, question: '问题', answer: '答案' }])

  const overview = await store.getNoteOverview('note-1')
  assert.deepEqual(overview?.flashcards, [{ id: 1, question: '问题', answer: '答案' }])
})
