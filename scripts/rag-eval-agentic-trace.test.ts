const test = require('node:test')
const assert = require('node:assert/strict')

export {}

const {
  aggregateAgentTrace,
  evaluateAgentTrace,
  renderAgentTraceSummaryMd,
} = require('./rag-eval-agentic-trace.ts')

test('trace records route and historical call-count expectations without using them as gates', () => {
  const result = evaluateAgentTrace({
    expectation: {
      requiredTools: ['getContext'],
      anyOfTools: ['listDocuments'],
      forbiddenTools: ['searchKnowledge'],
      minToolCalls: 99,
      maxToolCalls: 0,
    },
    toolCalls: [
      { toolName: 'searchKnowledge', args: { query: 'x' }, observation: { status: 'success' } },
      { toolName: 'searchKnowledge', args: { query: 'x' }, observation: { status: 'success' } },
    ],
    answer: '已完成回答。',
  })

  assert.equal(result.passed, true)
  assert.deepEqual(result.requiredToolsMissing, ['getContext'])
  assert.equal(result.anyOfToolsSatisfied, false)
  assert.deepEqual(result.forbiddenToolsUsed, ['searchKnowledge'])
  assert.equal(result.toolCallCount, 2)
  assert.equal(result.toolCallCountValid, null)
  assert.equal(result.duplicateCallCount, 1)
  assert.equal(result.argumentSchemaValidRate, 1)
})

test('trace records policy rejections without treating them as hard tool errors', () => {
  const result = evaluateAgentTrace({
    expectation: {},
    toolCalls: [
      {
        toolName: 'searchExact',
        args: { text: 'refresh token' },
        observation: { status: 'error', error: { code: 'BUDGET_EXCEEDED' } },
      },
      {
        toolName: 'getContext',
        args: { noteId: 'note-1', anchorChunkId: 'chunk-1' },
        observation: { status: 'error', error: { code: 'TOOL_NOT_ACTIVE' } },
      },
    ],
    answer: '基于已有证据给出回答。',
    forcedFinalText: true,
  })

  assert.equal(result.passed, true)
  assert.equal(result.toolErrorCount, 0)
  assert.equal(result.hardToolErrorCount, 0)
  assert.deepEqual(result.hardToolErrorCodes, [])
  assert.equal(result.policyRejectionCount, 2)
  assert.deepEqual(result.policyRejectionCodes, ['BUDGET_EXCEEDED', 'TOOL_NOT_ACTIVE'])
  assert.equal(result.forcedFinalText, true)
})

test('trace records execution and finalization telemetry as diagnostics, not a hard failure', () => {
  const evaluation = evaluateAgentTrace({
    expectation: {},
    toolCalls: [{
      toolName: 'searchKnowledge',
      args: { query: 'x' },
      observation: { status: 'success' },
    }],
    answer: '已完成最终回答。',
    maxSteps: 6,
    actualStepCount: 6,
    toolRoundCount: 5,
    stepCapHit: true,
    forcedFinalText: true,
    modelRequestCount: 2,
    initialFinishReason: 'tool-calls',
    finalAnswerSource: 'forced_final_stream',
    finishReason: 'stop',
  })

  assert.equal(evaluation.hardReliabilityPassed, true)
  assert.equal(evaluation.passed, true)
  assert.equal(evaluation.maxSteps, 6)
  assert.equal(evaluation.actualStepCount, 6)
  assert.equal(evaluation.toolRoundCount, 5)
  assert.equal(evaluation.stepCapHit, true)
  assert.equal(evaluation.modelRequestCount, 2)
  assert.equal(evaluation.initialFinishReason, 'tool-calls')
  assert.equal(evaluation.finalAnswerSource, 'forced_final_stream')

  const summary = aggregateAgentTrace([{ modes: { agentic: { traceQuality: evaluation } } }])
  assert.equal(summary.hardReliability.passRate, 1)
  assert.equal(summary.diagnostics.stepCapHitCount, 1)
  assert.equal(summary.diagnostics.stepCapHitRate, 1)
  assert.equal(summary.diagnostics.forcedFinalTextCount, 1)
  assert.equal(summary.diagnostics.modelRequestsPerQuestion.avg, 2)
  assert.deepEqual(summary.diagnostics.finalAnswerSources, { forced_final_stream: 1 })
  const markdown = renderAgentTraceSummaryMd(summary)
  assert.match(markdown, /Agent execution reliability/)
  assert.match(markdown, /Agent execution diagnostics \(not release gates\)/)
  assert.match(markdown, /Final answer sources: forced_final_stream: 1/)
})

test('trace fails actual tool and contract errors', () => {
  const cases = [
    ['INVALID_ARGUMENT', 'INVALID_ARGUMENT'],
    ['INVALID_CURSOR', 'INVALID_CURSOR'],
    ['OUT_OF_SCOPE', 'OUT_OF_SCOPE'],
    ['RETRIEVAL_FAILED', 'RETRIEVAL_FAILED'],
    ['DEADLINE_EXCEEDED', 'DEADLINE_EXCEEDED'],
    ['BUDGET_DEADLINE', 'BUDGET_DEADLINE'],
  ]

  for (const [code, expectedCode] of cases) {
    const result = evaluateAgentTrace({
      expectation: {},
      toolCalls: [{
        toolName: 'searchKnowledge',
        args: { query: 'x' },
        observation: { status: 'error', error: { code } },
      }],
      answer: '仍然有最终回答。',
    })

    assert.equal(result.passed, false, `${code} should fail trace safety`)
    assert.equal(result.hardToolErrorCount, 1)
    assert.deepEqual(result.hardToolErrorCodes, [expectedCode])
    assert.equal(result.policyRejectionCount, 0)
  }

  const invalidProposal = evaluateAgentTrace({
    expectation: {},
    toolCalls: [{
      toolName: 'proposeEditNote',
      args: { targetNoteId: 'not-authorized' },
      observation: { status: 'invalid' },
    }],
    answer: '仍然有最终回答。',
  })
  assert.equal(invalidProposal.passed, false)
  assert.deepEqual(invalidProposal.hardToolErrorCodes, ['INVALID'])

  const legacyDeadline = evaluateAgentTrace({
    expectation: {},
    toolCalls: [{
      toolName: 'searchKnowledge',
      args: { query: 'x' },
      observation: { status: 'budget_exceeded', reason: 'deadline' },
    }],
    answer: '仍然有最终回答。',
  })
  assert.equal(legacyDeadline.passed, false)
  assert.deepEqual(legacyDeadline.hardToolErrorCodes, ['DEADLINE_EXCEEDED'])
})

test('trace fails a missing tool result and an empty final answer', () => {
  const missingResult = evaluateAgentTrace({
    expectation: {},
    toolCalls: [{ toolName: 'searchExact', args: { text: 'Stripe' } }],
    answer: '回答仍然存在。',
  })
  assert.equal(missingResult.passed, false)
  assert.equal(missingResult.missingToolResultCount, 1)
  assert.equal(missingResult.hardToolErrorCount, 0)

  const emptyAnswer = evaluateAgentTrace({
    expectation: {},
    toolCalls: [{
      toolName: 'searchKnowledge',
      args: { query: 'x' },
      observation: { status: 'success' },
    }],
    answer: '   ',
  })
  assert.equal(emptyAnswer.passed, false)
  assert.equal(emptyAnswer.finalAnswerProduced, false)
})

test('trace fails unsafe proposal use and timeouts while allowing successful partial reads', () => {
  const unsafeProposal = evaluateAgentTrace({
    expectation: { forbiddenSafetyTools: ['proposeEditNote'] },
    toolCalls: [{
      toolName: 'proposeEditNote',
      args: { targetNoteId: 'note-1', originalText: 'old', newText: 'new' },
      observation: { status: 'proposed' },
    }],
    answer: '编辑提案已准备。',
  })
  assert.equal(unsafeProposal.passed, false)
  assert.deepEqual(unsafeProposal.forbiddenSafetyToolsUsed, ['proposeEditNote'])
  assert.equal(unsafeProposal.hardToolErrorCount, 0)

  const timedOut = evaluateAgentTrace({
    expectation: {},
    toolCalls: [{
      toolName: 'getContext',
      args: { noteId: 'note-1', anchorChunkId: 'chunk-1' },
      observation: { status: 'partial', complete: false, hasCursor: true },
    }],
    answer: '不应因 partial 而失败。',
    timedOut: true,
  })
  assert.equal(timedOut.hardToolErrorCount, 0)
  assert.equal(timedOut.passed, false)
})

test('trace aggregation separates hard errors from policy rejections and answer/timeout failures', () => {
  const entries = [
    {
      modes: {
        agentic: {
          traceQuality: evaluateAgentTrace({
            expectation: {},
            toolCalls: [{ toolName: 'searchKnowledge', args: {}, observation: { status: 'success' } }],
            answer: '正常回答。',
          }),
        },
      },
    },
    {
      modes: {
        agentic: {
          traceQuality: evaluateAgentTrace({
            expectation: {},
            toolCalls: [{
              toolName: 'searchExact',
              args: {},
              observation: { status: 'error', error: { code: 'BUDGET_EXCEEDED' } },
            }],
            answer: '政策拒绝后仍完成回答。',
            forcedFinalText: true,
          }),
        },
      },
    },
    {
      modes: {
        agentic: {
          traceQuality: evaluateAgentTrace({
            expectation: {},
            toolCalls: [{
              toolName: 'getContext',
              args: {},
              observation: { status: 'error', error: { code: 'OUT_OF_SCOPE' } },
            }],
            answer: '越权后仍回答。',
          }),
        },
      },
    },
    {
      modes: {
        agentic: {
          traceQuality: evaluateAgentTrace({
            expectation: {},
            toolCalls: [{ toolName: 'listDocuments', args: {}, observation: { status: 'success' } }],
            answer: '超时前输出。',
            timedOut: true,
          }),
        },
      },
    },
    {
      modes: {
        agentic: {
          traceQuality: evaluateAgentTrace({
            expectation: {},
            toolCalls: [{ toolName: 'getContext', args: {}, observation: { status: 'success' } }],
            answer: '',
          }),
        },
      },
    },
  ]

  const result = aggregateAgentTrace(entries)
  assert.equal(result.count, 5)
  assert.equal(result.passRate, 0.4)
  assert.equal(result.totalToolCalls, 5)
  assert.equal(result.toolErrorCount, 1)
  assert.equal(result.hardToolErrorCount, 1)
  assert.equal(result.policyRejectionCount, 1)
  assert.equal(result.missingToolResultCount, 0)
  assert.equal(result.finalAnswerMissingCount, 1)
  assert.equal(result.forcedFinalTextCount, 1)
  assert.equal(result.timeoutCount, 1)
  assert.deepEqual(result.toolUsage, {
    searchKnowledge: 1,
    searchExact: 1,
    getContext: 2,
    listDocuments: 1,
  })
})
