import test from 'node:test'
import assert from 'node:assert/strict'

import { toPlainIpcData } from './ipcClient.js'

test('toPlainIpcData removes proxy-like wrappers before IPC payloads are cloned', () => {
  const profile = new Proxy({
    id: 'chat-profile',
    interfaceType: 'openaiCompatible',
    openaiCompatible: {
      model: 'deepseek-v4-flash',
      baseURL: 'https://api.deepseek.com',
      apiKey: 'test-key',
    },
  }, {})

  const plain = toPlainIpcData({
    profile,
    messages: [{ role: 'user', content: 'hello', extra: { streaming: false } }],
    options: { temperature: 0.2 },
  })

  assert.deepEqual(plain, {
    profile: {
      id: 'chat-profile',
      interfaceType: 'openaiCompatible',
      openaiCompatible: {
        model: 'deepseek-v4-flash',
        baseURL: 'https://api.deepseek.com',
        apiKey: 'test-key',
      },
    },
    messages: [{ role: 'user', content: 'hello', extra: { streaming: false } }],
    options: { temperature: 0.2 },
  })
  assert.doesNotThrow(() => structuredClone(plain))
})
