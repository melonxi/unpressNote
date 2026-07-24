import assert from 'node:assert/strict'
import test from 'node:test'

import { createPinia, setActivePinia } from 'pinia'

import { useAIStore } from './aiChatStore'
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

function setupStore(generate: (payload: unknown) => Promise<unknown>) {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: createMemoryStorage(),
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      electronAPI: {
        aiGeneration: {
          generate,
        },
      },
    },
  })
  setActivePinia(createPinia())
  const settingsStore = useSettingsStore()
  const profileId = settingsStore.addProfile({
    interfaceType: 'openaiCompatible',
    model: 'gpt-test',
    openaiCompatible: { model: 'gpt-test' },
    provider: 'openai',
    status: 'enabled',
    type: 'chat',
  })
  settingsStore.setCurrentChatProfile(profileId)
  return useAIStore()
}

test('single-turn chat sends the selected profile and maps IPC usage', async () => {
  const requests: unknown[] = []
  const store = setupStore(async (payload) => {
    requests.push(payload)
    return {
      text: 'answer',
      usage: { totalTokens: 7 },
    }
  })

  const result = await store.singleTurnConversation('question')

  assert.equal(result.response, 'answer')
  assert.equal(result.usage?.total_tokens, 7)
  assert.equal(result.isComplete, true)
  assert.equal(store.isGenerating, false)
  assert.equal(requests.length, 1)
  assert.deepEqual(
    (requests[0] as { messages?: unknown }).messages,
    [{ role: 'user', content: 'question' }],
  )
})

test('single-turn chat returns a failed result when generation rejects', async () => {
  const store = setupStore(async () => { throw new Error('offline') })
  const originalConsoleError = console.error
  console.error = () => undefined
  try {
    const result = await store.singleTurnConversation('question')
    assert.equal(result.response, '')
    assert.equal(result.isComplete, false)
    assert.equal(result.error, 'offline')
  } finally {
    console.error = originalConsoleError
  }
})
