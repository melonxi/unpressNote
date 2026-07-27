const test = require('node:test')
const assert = require('node:assert/strict')
const {
  createAgenticPrepareStep,
  deriveAgentAnswerPolicy,
  resolveAgenticContractVersion,
  resolveAgenticStepCount,
} = require('./ipcHandlers')

test('Agent final policy does not abstain when no knowledge retrieval was attempted', () => {
  assert.equal(deriveAgentAnswerPolicy({
    attempts: [{ toolName: 'proposeCreateNote' }],
    evidence: [],
  }), null)
})

test('Agent final policy abstains only after a knowledge attempt returns no evidence', () => {
  assert.equal(deriveAgentAnswerPolicy({
    attempts: [{ toolName: 'searchKnowledge' }],
    evidence: [],
  }), 'abstain_no_evidence')
  assert.equal(deriveAgentAnswerPolicy({
    attempts: [{ toolName: 'searchKnowledge' }],
    evidence: [{ citationId: 1 }],
  }), 'answer_supported_parts_only')
})

test('Agent final policy permits a zero-hit conclusion backed by exhaustive completeness proof', () => {
  assert.equal(deriveAgentAnswerPolicy({
    attempts: [{ toolName: 'searchExact' }],
    evidence: [],
  }, { proven: true }), 'answer_from_evidence')
})

test('Agent step count cannot exceed the selected task budget profile', () => {
  assert.equal(resolveAgenticStepCount(undefined, 5), 5)
  assert.equal(resolveAgenticStepCount(3, 5), 3)
  assert.equal(resolveAgenticStepCount(20, 5), 5)
})

test('V3 is the default contract while V2 remains available for explicit A/B runs', () => {
  const previous = process.env.AIDOC_AGENTIC_RAG_CONTRACT
  delete process.env.AIDOC_AGENTIC_RAG_CONTRACT
  try {
    assert.equal(resolveAgenticContractVersion(undefined), 'v3')
    assert.equal(resolveAgenticContractVersion('v2'), 'v2')
    process.env.AIDOC_AGENTIC_RAG_CONTRACT = 'v2'
    assert.equal(resolveAgenticContractVersion(undefined), 'v2')
  } finally {
    if (previous == null) delete process.env.AIDOC_AGENTIC_RAG_CONTRACT
    else process.env.AIDOC_AGENTIC_RAG_CONTRACT = previous
  }
})

// toolChoice 恒为 'auto'：DeepSeek V4 的思考模式会 400 拒收 'required'，
// 而先检索的约束由系统提示 + finalAnswerGuard 承担，不靠这个参数。
test('prepareStep 始终用 auto，写工具要等到有授权笔记之后才开放', () => {
  let state = {
    hasKnowledgeAttempt: false,
    budgetExhausted: false,
    noProgress: false,
    deadlineExceeded: false,
    authorizedNoteIds: [],
  }
  const prepareStep = createAgenticPrepareStep({
    session: { getRuntimeState: () => state },
    initialTools: ['searchKnowledge', 'proposeCreateNote', 'proposeAppendToNote'],
  })

  const initial = prepareStep({ steps: [] })
  assert.equal(initial.toolChoice, 'auto')
  assert.deepEqual(initial.activeTools, ['searchKnowledge', 'proposeCreateNote'])

  state = { ...state, hasKnowledgeAttempt: true, authorizedNoteIds: ['n1'] }
  const afterEvidence = prepareStep({ steps: [] })
  assert.equal(afterEvidence.toolChoice, 'auto')
  assert.deepEqual(afterEvidence.activeTools, [
    'searchKnowledge',
    'proposeCreateNote',
    'proposeAppendToNote',
  ])

  const afterProposal = prepareStep({
    steps: [{
      toolResults: [{
        toolName: 'proposeCreateNote',
        output: { status: 'proposed', proposal: { action: 'createNote' } },
      }],
    }],
  })
  assert.deepEqual(afterProposal.activeTools, [])
})

test('prepareStep hard-stops on hard budget or deadline state', () => {
  for (const stoppedState of [
    { budgetExhausted: true, noProgress: false, deadlineExceeded: false },
    { budgetExhausted: true, noProgress: false, deadlineExceeded: true },
  ]) {
    const prepareStep = createAgenticPrepareStep({
      session: {
        getRuntimeState: () => ({
          hasKnowledgeAttempt: true,
          authorizedNoteIds: ['n1'],
          ...stoppedState,
        }),
      },
      initialTools: ['searchKnowledge', 'getContext'],
    })
    assert.deepEqual(prepareStep({ steps: [] }).activeTools, [])
  }
})

test('prepareStep routes repeated empty results to an unused deterministic fallback', () => {
  const prepareStep = createAgenticPrepareStep({
    session: {
      getRuntimeState: () => ({
        hasKnowledgeAttempt: true,
        hasEvidence: false,
        budgetExhausted: false,
        noProgress: true,
        deadlineExceeded: false,
        authorizedNoteIds: [],
      }),
      getBudgetSnapshot: () => ({
        profile: { id: 'lookup' },
        retrievalAttemptsRemaining: 2,
        contextReadsRemaining: 1,
        enumerationPagesRemaining: 2,
      }),
    },
    initialTools: ['searchKnowledge', 'getContext', 'searchExact', 'listDocuments', 'proposeCreateNote'],
  })

  const prepared = prepareStep({
    steps: [
      { toolResults: [{ toolName: 'getContext', output: { status: 'not_found' } }] },
      { toolResults: [{ toolName: 'searchKnowledge', output: { evidence: [] } }] },
    ],
  })

  assert.deepEqual(prepared.activeTools, ['searchExact', 'proposeCreateNote'])
})

test('prepareStep hides exhausted tool categories before the model can make a rejected call', () => {
  const prepareStep = createAgenticPrepareStep({
    session: {
      getRuntimeState: () => ({
        hasKnowledgeAttempt: true,
        budgetExhausted: false,
        noProgress: false,
        deadlineExceeded: false,
        authorizedNoteIds: ['n1'],
      }),
      getBudgetSnapshot: () => ({
        profile: { id: 'multi_part' },
        retrievalAttemptsRemaining: 2,
        contextReadsRemaining: 0,
        enumerationPagesRemaining: 0,
      }),
    },
    initialTools: ['searchKnowledge', 'getContext', 'searchExact', 'proposeCreateNote'],
  })

  assert.deepEqual(prepareStep({ steps: [] }).activeTools, [
    'searchKnowledge',
    'proposeCreateNote',
  ])
})

test('prepareStep reserves the final verify retrieval for a deterministic tool', () => {
  const prepareStep = createAgenticPrepareStep({
    session: {
      getRuntimeState: () => ({
        hasKnowledgeAttempt: true,
        budgetExhausted: false,
        noProgress: false,
        deadlineExceeded: false,
        authorizedNoteIds: [],
      }),
      getBudgetSnapshot: () => ({
        profile: { id: 'verify' },
        retrievalAttemptsRemaining: 1,
        contextReadsRemaining: 1,
        enumerationPagesRemaining: 1,
      }),
    },
    initialTools: ['searchKnowledge', 'searchExact', 'proposeCreateNote'],
  })

  assert.deepEqual(prepareStep({ steps: [] }).activeTools, [
    'searchExact',
    'proposeCreateNote',
  ])
})
