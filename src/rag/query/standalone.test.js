import test from 'node:test'
import assert from 'node:assert/strict'

import { standaloneQuery } from './standalone.js'

function neverGenerate() {
  throw new Error('generate must not be called in this scenario')
}

test('skips LLM and returns original when history is empty', async () => {
  const result = await standaloneQuery({
    question: 'what is bge-m3?',
    history: [],
    generate: neverGenerate,
    now: () => 100,
  })
  assert.equal(result.skipped, true)
  assert.equal(result.rewritten, 'what is bge-m3?')
  assert.equal(result.original, 'what is bge-m3?')
  assert.equal(result.error, null)
  assert.equal(result.ms, 0)
})

test('skips LLM when history contains only non-user/assistant messages', async () => {
  const result = await standaloneQuery({
    question: 'q',
    history: [
      { role: 'system', content: 'hi' },
      { role: 'tool', content: 'x' },
    ],
    generate: neverGenerate,
    now: () => 0,
  })
  assert.equal(result.skipped, true)
  assert.equal(result.rewritten, 'q')
})

test('skips LLM when question is empty or whitespace', async () => {
  for (const q of ['', '   ', '\n\t']) {
    const result = await standaloneQuery({
      question: q,
      history: [{ role: 'user', content: 'prev' }],
      generate: neverGenerate,
      now: () => 0,
    })
    assert.equal(result.skipped, true)
    assert.equal(result.rewritten, q)
    assert.equal(result.error, 'empty question')
  }
})

test('returns rewritten text from generate on a single-turn case', async () => {
  let receivedMessages = null
  const generate = async ({ messages }) => {
    receivedMessages = messages
    return { text: 'standalone form of the question' }
  }
  let t = 100
  const result = await standaloneQuery({
    question: '它和 e5 比怎么样？',
    history: [
      { role: 'user', content: 'bge-m3 在中文场景下表现如何？' },
      { role: 'assistant', content: 'bge-m3 是 BAAI 的多语言模型...' },
    ],
    generate,
    now: () => (t += 5),
  })
  assert.equal(result.skipped, false)
  assert.equal(result.error, null)
  assert.equal(result.rewritten, 'standalone form of the question')
  assert.equal(result.original, '它和 e5 比怎么样？')
  assert.equal(typeof result.ms, 'number')
  assert.ok(result.ms >= 0)
  assert.equal(receivedMessages.length, 2)
  assert.equal(receivedMessages[0].role, 'system')
  assert.equal(receivedMessages[1].role, 'user')
})
