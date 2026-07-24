import test from 'node:test'
import assert from 'node:assert/strict'

import { standaloneQuery } from './standalone'
import type { QueryGenerationRequest } from './types'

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
  let receivedMessages: QueryGenerationRequest['messages'] = []
  const generate = async ({ messages }: QueryGenerationRequest) => {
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

test('falls back to original question when generate throws', async () => {
  const result = await standaloneQuery({
    question: 'q',
    history: [{ role: 'user', content: 'prev' }],
    generate: async () => { throw new Error('network down') },
    now: () => 0,
  }).catch((e) => e)
  assert.ok(!(result instanceof Error), 'standaloneQuery must not propagate generate() errors')
  assert.equal(result.rewritten, 'q')
  assert.equal(result.original, 'q')
  assert.equal(result.skipped, false)
  assert.equal(result.error, 'network down')
})

test('falls back to original question when generate returns empty text', async () => {
  for (const text of ['', '   ', '\n\t  ']) {
    const result = await standaloneQuery({
      question: 'q',
      history: [{ role: 'user', content: 'prev' }],
      generate: async () => ({ text }),
      now: () => 0,
    })
    assert.equal(result.rewritten, 'q')
    assert.equal(result.error, 'empty rewrite')
    assert.equal(result.skipped, false)
  }
})

test('falls back to original question when generate returns null/undefined text', async () => {
  for (const result of [null, undefined, {}, { text: null }, { text: undefined }]) {
    const out = await standaloneQuery({
      question: 'q',
      history: [{ role: 'user', content: 'prev' }],
      generate: async () => result,
      now: () => 0,
    })
    assert.equal(out.rewritten, 'q')
    assert.equal(out.error, 'empty rewrite')
  }
})

test('keeps only the last 4 user/assistant turns by default', async () => {
  let captured: QueryGenerationRequest['messages'] = []
  const history = []
  for (let i = 0; i < 12; i++) {
    history.push({ role: i % 2 === 0 ? 'user' : 'assistant', content: `turn-${i}` })
  }
  await standaloneQuery({
    question: 'q',
    history,
    generate: async ({ messages }) => {
      captured = messages
      return { text: 'rewritten' }
    },
    now: () => 0,
  })
  const userPrompt = captured[1].content
  assert.ok(userPrompt.includes('turn-4'), 'expected turn-4 to survive truncation')
  assert.ok(userPrompt.includes('turn-11'), 'expected turn-11 (most recent) to survive')
  assert.ok(!userPrompt.includes('turn-3'), 'expected turn-3 to be dropped')
  assert.ok(!userPrompt.includes('turn-0'), 'expected turn-0 to be dropped')
})

test('honors a custom maxHistoryTurns override', async () => {
  let captured: QueryGenerationRequest['messages'] = []
  const history = []
  for (let i = 0; i < 8; i++) {
    history.push({ role: i % 2 === 0 ? 'user' : 'assistant', content: `m-${i}` })
  }
  await standaloneQuery({
    question: 'q',
    history,
    generate: async ({ messages }) => { captured = messages; return { text: 'r' } },
    maxHistoryTurns: 2,
    now: () => 0,
  })
  const userPrompt = captured[1].content
  assert.ok(userPrompt.includes('m-4'))
  assert.ok(userPrompt.includes('m-7'))
  assert.ok(!userPrompt.includes('m-3'))
})

test('drops oldest messages first when over maxHistoryChars', async () => {
  let captured: QueryGenerationRequest['messages'] = []
  const big = (label: string) => ({ role: 'user' as const, content: `${label} ` + 'x'.repeat(400) })
  const history = [
    big('OLDEST'),
    big('mid1'),
    big('mid2'),
    big('NEWEST'),
  ]
  await standaloneQuery({
    question: 'q',
    history,
    generate: async ({ messages }) => { captured = messages; return { text: 'r' } },
    maxHistoryChars: 850,
    now: () => 0,
  })
  const userPrompt = captured[1].content
  assert.ok(userPrompt.includes('NEWEST'), 'most recent must survive')
  assert.ok(!userPrompt.includes('OLDEST'), 'oldest must be dropped')
})

test('skips when char cap drops everything (single oversized message)', async () => {
  const result = await standaloneQuery({
    question: 'q',
    history: [{ role: 'user', content: 'x'.repeat(2000) }],
    generate: async () => { throw new Error('should not call') },
    maxHistoryChars: 100,
    now: () => 0,
  })
  assert.equal(result.skipped, true)
  assert.equal(result.rewritten, 'q')
})

test('prompt structure: system message plus user prompt with history block', async () => {
  let captured: QueryGenerationRequest['messages'] = []
  await standaloneQuery({
    question: '它和 e5 怎么比？',
    history: [
      { role: 'user', content: 'bge-m3 中文表现？' },
      { role: 'assistant', content: 'bge-m3 是多语言模型...' },
    ],
    generate: async ({ messages }) => { captured = messages; return { text: 'r' } },
    now: () => 0,
  })
  assert.equal(captured.length, 2)
  assert.equal(captured[0].role, 'system')
  assert.ok(captured[0].content.includes('独立的'))
  assert.equal(captured[1].role, 'user')
  assert.ok(captured[1].content.startsWith('对话历史：'))
  assert.ok(captured[1].content.includes('用户：bge-m3 中文表现？'))
  assert.ok(captured[1].content.includes('助手：bge-m3 是多语言模型...'))
  assert.ok(captured[1].content.includes('最新问题：它和 e5 怎么比？'))
  assert.ok(captured[1].content.endsWith('独立问题：'))
})

test('throws synchronously when generate is missing', () => {
  assert.throws(
    () => standaloneQuery({ question: 'q', history: [], generate: undefined }),
    /generate/,
  )
})

test('ms is computed from injected now()', async () => {
  let calls = 0
  const result = await standaloneQuery({
    question: 'q',
    history: [{ role: 'user', content: 'prev' }],
    generate: async () => ({ text: 'r' }),
    now: () => {
      calls += 1
      return calls === 1 ? 1000 : 1042
    },
  })
  assert.equal(result.ms, 42)
})
