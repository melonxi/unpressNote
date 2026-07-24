const test = require('node:test')
const assert = require('node:assert/strict')

const {
  needsRewrite,
  needsExpand,
  parseCombinedPrepareText,
  prepareQueries,
} = require('./prepareQueries')

test('needsRewrite only when dialog history is present', () => {
  assert.equal(needsRewrite([]), false)
  assert.equal(needsRewrite([{ role: 'system', content: 'x' }]), false)
  assert.equal(needsRewrite([{ role: 'user', content: 'prev' }]), true)
})

test('needsExpand respects min length', () => {
  assert.equal(needsExpand('短', 12), false)
  assert.equal(needsExpand('这是一个足够长的检索问题吗', 12), true)
})

test('parseCombinedPrepareText accepts JSON and de-dupes expansions', () => {
  const parsed = parseCombinedPrepareText(
    '{"rewritten":"独立问题","expansions":["独立问题","同义 A","同义 B","同义 A"]}',
    { original: '原问', expandCount: 2 },
  )
  assert.equal(parsed.rewritten, '独立问题')
  assert.deepEqual(parsed.expansions, ['同义 A', '同义 B'])
  assert.deepEqual(parsed.queries, ['独立问题', '同义 A', '同义 B'])
})

test('prepareQueries still invokes injectables for short questions (they may skip LLM)', async () => {
  const calls = { standalone: 0, expand: 0 }
  const result = await prepareQueries({
    question: '短问',
    history: [],
    generate: async () => ({ text: '{}' }),
    standaloneQuery: async ({ question }) => {
      calls.standalone += 1
      return { rewritten: question, skipped: true }
    },
    expandQuery: async ({ question }) => {
      calls.expand += 1
      return { queries: [question], skipped: true }
    },
  })
  assert.equal(result.mode, 'skip-all')
  assert.equal(result.generateCalls, 0)
  assert.equal(calls.standalone, 1)
  assert.equal(calls.expand, 1)
  assert.deepEqual(result.expandedQueries, ['短问'])
})

test('prepareQueries uses one combined generate call when rewrite and expand are both needed', async () => {
  const calls = []
  const result = await prepareQueries({
    question: '再详细说说那个阈值是多少？这是一个足够长的问题',
    history: [
      { role: 'user', content: 'context-aware compaction 怎么分档？' },
      { role: 'assistant', content: '有三档阈值。' },
    ],
    generate: async ({ messages }) => {
      calls.push(messages)
      return {
        text: JSON.stringify({
          rewritten: 'context-aware compaction 的分档阈值是多少？',
          expansions: [
            'context-aware compaction 阈值分档',
            'compaction 三档阈值分别是什么',
          ],
        }),
      }
    },
    standaloneQuery: async () => {
      throw new Error('should not sequential standalone when combined works')
    },
    expandQuery: async () => {
      throw new Error('should not sequential expand when combined works')
    },
  })

  assert.equal(result.mode, 'combined')
  assert.equal(result.generateCalls, 1)
  assert.equal(calls.length, 1)
  assert.equal(result.rewrittenQuery, 'context-aware compaction 的分档阈值是多少？')
  assert.equal(result.expandedQueries.length, 3)
  assert.ok(result.timings.combinedMs >= 0)
})

test('prepareQueries degrades to original after combined parse fail (no extra LLM)', async () => {
  const seq = { standalone: 0, expand: 0, generate: 0 }
  const question = '再详细说说那个阈值是多少？这是一个足够长的问题'
  const result = await prepareQueries({
    question,
    history: [{ role: 'user', content: 'prev about thresholds' }],
    generate: async () => {
      seq.generate += 1
      return { text: 'not-json' }
    },
    standaloneQuery: async () => {
      seq.standalone += 1
      throw new Error('should not sequential after combined fail')
    },
    expandQuery: async () => {
      seq.expand += 1
      throw new Error('should not sequential after combined fail')
    },
  })

  assert.equal(result.mode, 'combined-degraded')
  assert.equal(seq.generate, 1)
  assert.equal(seq.standalone, 0)
  assert.equal(seq.expand, 0)
  assert.equal(result.generateCalls, 1)
  assert.equal(result.rewrittenQuery, question)
  assert.deepEqual(result.expandedQueries, [question.trim()])
})
