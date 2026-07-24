import assert from 'node:assert/strict'
import test from 'node:test'
import { createPinia, setActivePinia } from 'pinia'

import { usePromptStore } from './promptStore'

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
  return { storage, store: usePromptStore() }
}

test('initializeStore writes the default commands only when storage is empty', () => {
  const { storage, store } = setupStore()

  store.initializeStore()

  assert.equal(store.aiCommands.length, 7)
  assert.equal(store.aiCommands[0].label, '翻译')
  assert.deepEqual(JSON.parse(storage.getItem('aiCommands') || '[]'), store.aiCommands)
})

test('initializeStore keeps persisted commands instead of replacing them with defaults', () => {
  const storage = createMemoryStorage()
  storage.setItem('aiCommands', JSON.stringify([{ label: 'Custom', prompt: 'Use custom text' }]))
  const { store } = setupStore(storage)

  store.initializeStore()

  assert.deepEqual(store.aiCommands, [{ label: 'Custom', prompt: 'Use custom text' }])
})

test('command mutations persist and identifiers are stable', () => {
  const { storage, store } = setupStore()
  store.initializeStore()

  store.addCommand({ label: '  Custom Prompt  ', prompt: 'custom' })
  store.updateCommand(0, { label: 'Translate', prompt: 'translate' })
  store.moveCommand(store.aiCommands.length - 1, 1)
  store.removeCommand(2)

  assert.equal(store.aiCommands[1].label, '  Custom Prompt  ')
  assert.equal(store.getCommandIdentifier('  Custom Prompt  '), '_custom_prompt_')
  assert.deepEqual(JSON.parse(storage.getItem('aiCommands') || '[]'), store.aiCommands)
})
