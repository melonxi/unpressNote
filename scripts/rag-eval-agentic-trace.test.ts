const test = require('node:test')
const assert = require('node:assert/strict')

export {}

const {
  aggregateAgentTrace,
  evaluateAgentTrace,
} = require('./rag-eval-agentic-trace.ts')

test('trace evaluation scores required, any-of, forbidden and duplicate calls', () => {
  const result = evaluateAgentTrace({
    expectation: {
      requiredTools: ['searchExact'],
      anyOfTools: ['searchKnowledge', 'listDocuments'],
      forbiddenTools: ['proposeEditNote'],
      minToolCalls: 2,
      maxToolCalls: 3,
    },
    toolCalls: [
      { toolName: 'searchKnowledge', args: { query: 'x' }, observation: { status: 'ok' } },
      { toolName: 'searchExact', args: { text: 'X' }, observation: { status: 'ok' } },
      { toolName: 'searchExact', args: { text: 'X' }, observation: { status: 'ok' } },
    ],
  })
  assert.equal(result.passed, true)
  assert.equal(result.duplicateCallCount, 1)
  assert.equal(result.argumentSchemaValidRate, 1)
})

test('trace aggregation reports tool distribution, errors and timeouts', () => {
  const entries = [
    {
      modes: {
        agentic: {
          traceQuality: evaluateAgentTrace({
            expectation: { requiredTools: ['searchKnowledge'] },
            toolCalls: [{ toolName: 'searchKnowledge', args: {}, observation: { status: 'ok' } }],
          }),
        },
      },
    },
    {
      modes: {
        agentic: {
          traceQuality: evaluateAgentTrace({
            expectation: { maxToolCalls: 0 },
            toolCalls: [{ toolName: 'searchExact', args: {}, observation: { status: 'error' } }],
            timedOut: true,
          }),
        },
      },
    },
  ]
  const result = aggregateAgentTrace(entries)
  assert.equal(result.count, 2)
  assert.equal(result.passRate, 0.5)
  assert.deepEqual(result.toolUsage, { searchKnowledge: 1, searchExact: 1 })
  assert.equal(result.toolErrorCount, 1)
  assert.equal(result.timeoutCount, 1)
})

test('trace evaluation fails when a selected tool returns an error', () => {
  const result = evaluateAgentTrace({
    expectation: { requiredTools: ['searchExact'] },
    toolCalls: [
      {
        toolName: 'searchExact',
        args: { text: 'missing identifier' },
        observation: { status: 'error', error: { code: 'BUDGET_EXCEEDED' } },
      },
    ],
  })

  assert.equal(result.toolErrorCount, 1)
  assert.equal(result.passed, false)
})

test('trace evaluation treats a paginated partial observation as a successful tool call', () => {
  const result = evaluateAgentTrace({
    expectation: { requiredTools: ['searchExact'] },
    toolCalls: [{
      toolName: 'searchExact',
      args: { text: 'AgentLoop' },
      observation: { status: 'partial', complete: false, hasCursor: true },
    }],
  })

  assert.equal(result.toolErrorCount, 0)
  assert.equal(result.passed, true)
})
