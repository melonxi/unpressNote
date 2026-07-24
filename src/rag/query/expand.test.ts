import test from 'node:test'
import assert from 'node:assert/strict'

import { expandQuery } from './expand'
import type { QueryGenerationRequest } from './types'

function neverGenerate() {
  throw new Error('generate must not be called in this scenario')
}

test('throws synchronously when generate is missing', () => {
  assert.throws(
    () => expandQuery({ question: 'q' }),
    /generate/,
  )
})

test('skips LLM and returns [question] when question is empty or whitespace', async () => {
  for (const q of ['', '   ', '\n\t']) {
    const result = await expandQuery({
      question: q,
      generate: neverGenerate,
      now: () => 0,
    })
    assert.equal(result.skipped, true)
    assert.deepEqual(result.queries, [q])
    assert.deepEqual(result.rewrites, [])
    assert.equal(result.original, q)
    assert.equal(result.error, 'empty question')
    assert.equal(result.ms, 0)
  }
})

test('skips LLM when question.length < minLength (default 12)', async () => {
  const result = await expandQuery({
    question: '太短了',
    generate: neverGenerate,
    now: () => 0,
  })
  assert.equal(result.skipped, true)
  assert.deepEqual(result.queries, ['太短了'])
  assert.deepEqual(result.rewrites, [])
  assert.equal(result.error, null)
  assert.equal(result.ms, 0)
})

test('honors a custom minLength override', async () => {
  let called = 0
  const result = await expandQuery({
    question: '短问题',
    generate: async () => { called += 1; return { text: '改写一\n改写二' } },
    minLength: 1,
    now: () => 0,
  })
  assert.equal(called, 1)
  assert.equal(result.skipped, false)
  assert.equal(result.queries.length, 3)
  assert.deepEqual(result.rewrites, ['改写一', '改写二'])
  assert.equal(result.original, '短问题')
})

test('happy path: 2 rewrites returned by default count=2', async () => {
  let receivedMessages: QueryGenerationRequest['messages'] = []
  const generate = async ({ messages }: QueryGenerationRequest) => {
    receivedMessages = messages
    return { text: 'bge-m3 在多语言场景下的优势？\n相对 e5，bge-m3 的中英文表现如何？' }
  }
  const result = await expandQuery({
    question: 'bge-m3 在中英文混合场景下相对 e5 的优势是什么？',
    generate,
    now: () => 0,
  })
  assert.equal(result.skipped, false)
  assert.equal(result.error, null)
  assert.equal(result.queries.length, 3)
  assert.equal(result.queries[0], 'bge-m3 在中英文混合场景下相对 e5 的优势是什么？')
  assert.equal(result.queries[1], 'bge-m3 在多语言场景下的优势？')
  assert.equal(result.queries[2], '相对 e5，bge-m3 的中英文表现如何？')
  assert.deepEqual(result.rewrites, [
    'bge-m3 在多语言场景下的优势？',
    '相对 e5，bge-m3 的中英文表现如何？',
  ])
  assert.equal(result.original, 'bge-m3 在中英文混合场景下相对 e5 的优势是什么？')
  assert.equal(receivedMessages.length, 2)
  assert.equal(receivedMessages[0].role, 'system')
  assert.equal(receivedMessages[1].role, 'user')
})

test('honors custom count override (count=3)', async () => {
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => ({ text: '改写A\n改写B\n改写C' }),
    count: 3,
    now: () => 0,
  })
  assert.equal(result.queries.length, 4)
  assert.deepEqual(result.rewrites, ['改写A', '改写B', '改写C'])
})

test('caps to count when LLM returns more lines than requested', async () => {
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => ({ text: 'A\nB\nC\nD\nE' }),
    count: 2,
    now: () => 0,
  })
  assert.equal(result.rewrites.length, 2)
  assert.deepEqual(result.rewrites, ['A', 'B'])
})

test('returns what is available when LLM returns fewer than count', async () => {
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => ({ text: '只有一个改写' }),
    count: 2,
    now: () => 0,
  })
  assert.equal(result.rewrites.length, 1)
  assert.deepEqual(result.rewrites, ['只有一个改写'])
  assert.equal(result.queries.length, 2)
})

test('strips bullets, numbering, and quotes from rewrites', async () => {
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => ({
      text: [
        '1. 第一个改写',
        '2) 第二个改写',
        '3、第三个改写',
        '- 第四个改写',
        '* 第五个改写',
        '"第六个改写"',
        '「第七个改写」',
      ].join('\n'),
    }),
    count: 7,
    now: () => 0,
  })
  assert.deepEqual(result.rewrites, [
    '第一个改写',
    '第二个改写',
    '第三个改写',
    '第四个改写',
    '第五个改写',
    '第六个改写',
    '第七个改写',
  ])
})

test('drops case-insensitive duplicates of the original question', async () => {
  const original = 'How to make local KB more accurate?'
  const result = await expandQuery({
    question: original,
    generate: async () => ({
      text: [
        original,
        original.toUpperCase(),
        original.toLowerCase(),
        'A genuinely different paraphrase about local KB accuracy',
      ].join('\n'),
    }),
    count: 2,
    now: () => 0,
  })
  assert.deepEqual(result.rewrites, [
    'A genuinely different paraphrase about local KB accuracy',
  ])
  assert.equal(result.queries.length, 2)
  assert.equal(result.queries[0], original)
})

test('dedupes case-insensitive duplicates across rewrites', async () => {
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => ({ text: 'Foo\nFOO\nfoo\nBar' }),
    count: 4,
    now: () => 0,
  })
  assert.deepEqual(result.rewrites, ['Foo', 'Bar'])
})

test('ms is computed from injected now()', async () => {
  let calls = 0
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => ({ text: '改写一\n改写二' }),
    now: () => {
      calls += 1
      return calls === 1 ? 1000 : 1042
    },
  })
  assert.equal(result.ms, 42)
})

test('falls back to [question] when generate throws', async () => {
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => { throw new Error('network down') },
    now: () => 0,
  }).catch((e) => e)
  assert.ok(!(result instanceof Error), 'expandQuery must not propagate generate() errors')
  assert.deepEqual(result.queries, ['如何让本地知识库回答得更准？'])
  assert.deepEqual(result.rewrites, [])
  assert.equal(result.skipped, false)
  assert.equal(result.error, 'network down')
})

test('falls back to [question] when generate returns empty/whitespace text', async () => {
  for (const text of ['', '   ', '\n\t  ']) {
    const result = await expandQuery({
      question: '如何让本地知识库回答得更准？',
      generate: async () => ({ text }),
      now: () => 0,
    })
    assert.deepEqual(result.queries, ['如何让本地知识库回答得更准？'])
    assert.deepEqual(result.rewrites, [])
    assert.equal(result.error, 'no valid rewrites')
    assert.equal(result.skipped, false)
  }
})

test('falls back to [question] when generate returns null/undefined/missing-text shapes', async () => {
  for (const value of [null, undefined, {}, { text: null }, { text: undefined }]) {
    const out = await expandQuery({
      question: '如何让本地知识库回答得更准？',
      generate: async () => value,
      now: () => 0,
    })
    assert.deepEqual(out.queries, ['如何让本地知识库回答得更准？'])
    assert.deepEqual(out.rewrites, [])
    assert.equal(out.error, 'no valid rewrites')
  }
})

test('returns rewrites=[] with error=null when LLM only echoes the original (case-insensitive)', async () => {
  const original = '如何让本地知识库回答得更准？'
  const result = await expandQuery({
    question: original,
    generate: async () => ({ text: `${original}\n${original.toUpperCase()}\n  ${original}  ` }),
    now: () => 0,
  })
  assert.deepEqual(result.queries, [original])
  assert.deepEqual(result.rewrites, [])
  assert.equal(result.error, null)
  assert.equal(result.skipped, false)
})

test('prompt structure: system message includes count, user prompt has 原问题/改写 markers', async () => {
  let captured: QueryGenerationRequest['messages'] = []
  await expandQuery({
    question: 'bge-m3 在中英文场景下的优势是什么？',
    generate: async ({ messages }) => { captured = messages; return { text: 'r1\nr2' } },
    now: () => 0,
  })
  assert.equal(captured.length, 2)
  assert.equal(captured[0].role, 'system')
  assert.ok(captured[0].content.includes('生成 2 个'),
    'system prompt must declare the count requested')
  assert.ok(captured[0].content.includes('每行一个'))
  assert.ok(captured[0].content.includes('不要输出原问题'))
  assert.equal(captured[1].role, 'user')
  assert.ok(captured[1].content.startsWith('原问题：'))
  assert.ok(captured[1].content.includes('bge-m3 在中英文场景下的优势是什么？'))
  assert.ok(captured[1].content.endsWith('改写：'))
})

test('count override propagates into system prompt', async () => {
  let captured: QueryGenerationRequest['messages'] = []
  await expandQuery({
    question: 'bge-m3 在中英文场景下的优势是什么？',
    generate: async ({ messages }) => { captured = messages; return { text: 'r1\nr2\nr3' } },
    count: 3,
    now: () => 0,
  })
  assert.ok(captured[0].content.includes('生成 3 个'),
    'system prompt must reflect overridden count')
})
