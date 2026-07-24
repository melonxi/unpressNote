import assert from 'node:assert/strict'
import test from 'node:test'

import { createPinia, setActivePinia } from 'pinia'

import { useSettingsStore } from './settingsStore'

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

function setupStore(storage = createMemoryStorage()) {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: storage,
  })
  setActivePinia(createPinia())
  return { storage, store: useSettingsStore() }
}

test('legacy OpenAI chat profiles normalize to a selectable OpenAI-compatible profile', () => {
  const { storage, store } = setupStore()
  const profileId = store.addProfile({
    apiKey: 'secret-key',
    interfaceType: 'openai',
    model: 'gpt-test',
    openai: { model: 'gpt-test' },
    provider: 'openai',
    status: 'enabled',
    type: 'chat',
  })

  store.setCurrentChatProfile(profileId)

  assert.equal(store.currentChatProfileId, profileId)
  assert.equal(store.currentChatProfile?.interfaceType, 'openaiCompatible')
  assert.equal(store.currentChatProfile?.openaiCompatible.model, 'gpt-test')
  assert.doesNotMatch(storage.getItem('aiProfiles') || '', /secret-key/)
})

test('loading a non-transformers embedding profile disables it and clears the persisted selection', () => {
  const storage = createMemoryStorage()
  storage.setItem('aiProfiles', JSON.stringify([{
    id: 'unsupported-embedding',
    interfaceType: 'openaiCompatible',
    provider: 'openai',
    status: 'enabled',
    type: 'embedding',
  }]))
  storage.setItem('currentEmbeddingProfileId', 'unsupported-embedding')

  const { store } = setupStore(storage)

  assert.equal(store.aiProfiles[0]?.status, 'disabled')
  assert.equal(store.currentEmbeddingProfileId, null)
  assert.equal(storage.getItem('currentEmbeddingProfileId'), null)
})
