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
  setActivePinia(createPinia())

  const store = useNoteStore()
  const noteId = await store.createNote('0', '根笔记')

  assert.equal(store.rootNotes.some(note => note.id === noteId), true)

  await store.deleteNote(noteId)

  assert.equal(store.trashNotes.some(note => note.id === noteId), true)
})
