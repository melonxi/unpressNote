const test = require('node:test')
const assert = require('node:assert/strict')
const { dedupeRequestTools, toolCallFingerprint } = require('./requestToolDeduper')

test('request tool deduper normalizes object keys and harmless whitespace', () => {
  assert.equal(
    toolCallFingerprint('searchKnowledge', { query: '  agent   budget ', limit: 5 }),
    toolCallFingerprint('searchKnowledge', { limit: 5, query: 'agent budget' }),
  )
})

test('request tool deduper executes an exact call once and marks the cache hit', async () => {
  let executions = 0
  const tools = dedupeRequestTools({
    searchKnowledge: {
      description: 'search',
      async execute(args) {
        executions += 1
        return { status: 'ok', args }
      },
    },
  }, ['searchKnowledge'])

  const first = await tools.searchKnowledge.execute({ query: 'same query' })
  const second = await tools.searchKnowledge.execute({ query: ' same   query ' })

  assert.equal(executions, 1)
  assert.equal(first.requestCache, undefined)
  assert.deepEqual(second.requestCache, { hit: true })
})

test('each Agent run gets an independent request cache', async () => {
  let executions = 0
  const source = {
    searchKnowledge: {
      async execute() {
        executions += 1
        return { status: 'ok' }
      },
    },
  }
  const firstRun = dedupeRequestTools(source, ['searchKnowledge'])
  const secondRun = dedupeRequestTools(source, ['searchKnowledge'])

  await firstRun.searchKnowledge.execute({ query: 'same' })
  await firstRun.searchKnowledge.execute({ query: 'same' })
  await secondRun.searchKnowledge.execute({ query: 'same' })

  assert.equal(executions, 2)
})
