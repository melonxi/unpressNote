import assert from 'node:assert/strict'
import test from 'node:test'
import { createPinia, setActivePinia } from 'pinia'

import { useGlobalStore } from './globalStore'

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

function setupStore(initializeVectorStores: (config: unknown) => Promise<unknown>) {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: createMemoryStorage(),
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { electronAPI: { initializeVectorStores } },
  })
  setActivePinia(createPinia())
  return useGlobalStore()
}

test('global UI state tracks cursor, editor view, and browser state', () => {
  const store = setupStore(async () => undefined)

  store.saveCursorPosition('note-1', 42)
  store.saveEditorViewState('note-1', { showSearch: true, showOutline: false })
  store.updateCharacterCount(120)
  store.updateWordCount(24)
  store.setBrowserUrl('https://example.com')
  store.setBrowserLoading(true)

  assert.equal(store.getCursorPosition('note-1'), 42)
  assert.deepEqual(store.getEditorViewState('note-1'), { showSearch: true, showOutline: false })
  assert.equal(store.characterCount, 120)
  assert.equal(store.wordCount, 24)
  assert.equal(store.showBrowser, true)
  assert.equal(store.browserUrl, 'https://example.com')
  assert.equal(store.isBrowserLoading, true)

  store.removeCursorPosition('note-1')
  store.removeEditorViewState('note-1')
  assert.equal(store.getCursorPosition('note-1'), null)
  assert.deepEqual(store.getEditorViewState('note-1'), { showSearch: false, showOutline: false })
})

test('vector initialization uses the default profile once and records failures', async () => {
  const configs: unknown[] = []
  const store = setupStore(async (config) => { configs.push(config) })

  await store.initializeVectorStores()
  await store.initializeVectorStores()

  assert.equal(store.isVectorStoreInitialized, true)
  assert.deepEqual(configs, [{ interfaceType: 'transformers', model: 'bge-m3', dtype: 'q8' }])

  const failingStore = setupStore(async () => { throw new Error('offline') })
  const originalConsoleError = console.error
  console.error = () => undefined
  try {
    await assert.rejects(failingStore.initializeVectorStores(), /Failed to initialize vector stores: offline/)
  } finally {
    console.error = originalConsoleError
  }
  assert.equal(failingStore.isVectorStoreInitialized, false)
  assert.equal(failingStore.vectorStoreInitializationError, 'offline')
})
