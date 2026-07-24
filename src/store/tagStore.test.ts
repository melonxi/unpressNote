import assert from 'node:assert/strict'
import test from 'node:test'
import 'fake-indexeddb/auto'

import Dexie from 'dexie'
import { createPinia, setActivePinia } from 'pinia'

import { useTagStore } from './tagStore'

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

test('tags persist and can be associated with and removed from a note', async () => {
  await Dexie.delete('TagsDB')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: createMemoryStorage(),
  })
  setActivePinia(createPinia())
  const store = useTagStore()

  const tag = await store.addTag({ name: 'AI' })
  await store.addTagToNote('note-1', tag.id)

  assert.deepEqual((await store.getTagsForNote('note-1')).map((item) => item.name), ['AI'])

  await store.removeTagFromNote('note-1', tag.id)
  assert.deepEqual(await store.getTagsForNote('note-1'), [])
})
