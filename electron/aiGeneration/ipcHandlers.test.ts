const test = require('node:test')
const assert = require('node:assert/strict')
const {
  createAgenticPrepareStep,
  deriveAgentAnswerPolicy,
  deriveAgentCitationPolicy,
  requiresPrivateKnowledge,
  resolveAgenticContractVersion,
  resolveAgenticStepCount,
} = require('./ipcHandlers')
const {
  deriveCompleteness,
  inferCompletenessIntent,
} = require('./tools/assessmentEngine')

test('Agent final policy does not abstain when no knowledge retrieval was attempted', () => {
  assert.equal(deriveAgentAnswerPolicy({
    attempts: [{ toolName: 'proposeCreateNote' }],
    evidence: [],
  }), null)
})

test('Agent final policy separates private no-evidence from open-domain fallback', () => {
  assert.equal(deriveAgentAnswerPolicy({
    attempts: [{ toolName: 'searchKnowledge' }],
    evidence: [],
  }), 'abstain_no_evidence')
  assert.equal(deriveAgentAnswerPolicy({
    attempts: [{ toolName: 'searchKnowledge' }],
    evidence: [],
  }, null, { privateKnowledgeRequired: false }), 'general_knowledge')
  assert.equal(deriveAgentAnswerPolicy({
    attempts: [{ toolName: 'searchKnowledge' }],
    evidence: [{ citationId: 1 }],
  }), 'answer_supported_parts_only')
})

test('private knowledge detection is narrow and source-oriented', () => {
  assert.equal(requiresPrivateKnowledge('什么是元气森林'), false)
  assert.equal(requiresPrivateKnowledge('我的笔记里如何定义 RAG？'), true)
  assert.equal(requiresPrivateKnowledge('我们之前为什么选择 LanceDB？'), true)
  assert.equal(requiresPrivateKnowledge('Based on my notes, why did our project choose LanceDB?'), true)
  assert.equal(requiresPrivateKnowledge('解释 JavaScript 闭包', { noteIdHint: 'note-1' }), true)
})

test('Agent final policy permits a zero-hit conclusion backed by exhaustive completeness proof', () => {
  assert.equal(deriveAgentAnswerPolicy({
    attempts: [{ toolName: 'searchExact' }],
    evidence: [],
  }, { proven: true }), 'answer_from_evidence')
})

test('Agent citation policy forbids semantic-candidate citations for a bound zero-match proof', () => {
  assert.equal(deriveAgentCitationPolicy({
    attempts: [
      { attemptId: 'semantic-1', status: 'ok', total: 5, returned: 5, exhaustive: false },
      { attemptId: 'exact-1', status: 'no_evidence', total: 0, returned: 0, exhaustive: true },
    ],
  }, {
    required: true,
    proven: true,
    proofAttemptIds: ['exact-1'],
  }), 'forbidden_for_zero_match')
})

// 复合问题：子问题 A 证到了 4 条，无关子问题 B 扫描零命中。
// 以前用 .some() 扫全部 attempts，B 会把整份回答判成「没找到匹配记录」。
test('Agent citation policy ignores a zero-hit scan outside the bound proof', () => {
  assert.equal(deriveAgentCitationPolicy({
    attempts: [
      { attemptId: 'positive-y', status: 'ok', total: 4, returned: 4, exhaustive: true },
      { attemptId: 'zero-x', status: 'no_evidence', total: 0, returned: 0, exhaustive: true },
    ],
  }, {
    required: true,
    proven: true,
    proofAttemptIds: ['positive-y'],
  }), null)
})

test('Agent citation policy stays silent when no completeness proof was established', () => {
  assert.equal(deriveAgentCitationPolicy({
    attempts: [{ attemptId: 'zero-x', status: 'no_evidence', total: 0, returned: 0, exhaustive: true }],
  }, { required: true, proven: false, proofAttemptIds: [] }), null)
})

test('Agent step count uses the caller maxSteps without a hidden per-task ceiling', () => {
  assert.equal(resolveAgenticStepCount(undefined, 5), 5)
  assert.equal(resolveAgenticStepCount(3, 5), 3)
  assert.equal(resolveAgenticStepCount(20, 5), 20)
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

  state = { ...state, authorizedNoteIds: ['n1'] }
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

test('prepareStep hard-stops only at the wall-clock deadline', () => {
  const prepareStep = createAgenticPrepareStep({
    session: {
      getRuntimeState: () => ({
        authorizedNoteIds: ['n1'],
        deadlineExceeded: true,
      }),
    },
    initialTools: ['searchKnowledge', 'getContext'],
  })
  assert.deepEqual(prepareStep({ steps: [] }).activeTools, [])
})

test('prepareStep leaves all lawful tools open through the final tool round', () => {
  const prepareStep = createAgenticPrepareStep({
    session: {
      getRuntimeState: () => ({
        deadlineExceeded: false,
        authorizedNoteIds: ['n1'],
      }),
    },
    initialTools: ['searchKnowledge', 'getContext', 'searchExact', 'proposeCreateNote'],
  })

  assert.deepEqual(prepareStep({ steps: Array.from({ length: 5 }, () => ({})) }).activeTools, [
    'searchKnowledge',
    'getContext',
    'searchExact',
    'proposeCreateNote',
  ])
})

test('prepareStep does not hide tools merely because legacy budget telemetry is exhausted', () => {
  const prepareStep = createAgenticPrepareStep({
    session: {
      getRuntimeState: () => ({
        deadlineExceeded: false,
        authorizedNoteIds: ['n1'],
      }),
    },
    initialTools: ['searchKnowledge', 'getContext', 'searchExact', 'proposeCreateNote'],
  })

  assert.deepEqual(prepareStep({ steps: [] }).activeTools, [
    'searchKnowledge',
    'getContext',
    'searchExact',
    'proposeCreateNote',
  ])
})

// 枚举证完不等于整个问题答完。「列出所有标题，再读正文总结」这类复合任务，
// 以前证明一落地就把 getContext 一起关掉，activeTools 只剩 proposeCreateNote。
test('prepareStep keeps knowledge tools open after an enumeration proof completes', () => {
  const question = '列出所有笔记的标题，然后读正文做个总结'
  assert.equal(inferCompletenessIntent(question).required, true)
  const provenAttempt = {
    attemptId: 'a1',
    toolName: 'listDocuments',
    status: 'ok',
    exhaustive: true,
    total: 3,
    returned: 3,
    truncated: false,
    proof: {
      kind: 'document-enumeration',
      intentHash: 'i',
      subjectHash: 's',
      filtersHash: 'f',
      scopeHash: null,
      corpusRevision: 'r1',
      offset: 0,
    },
  }
  const snapshot = {
    question,
    attempts: [provenAttempt],
    scope: null,
    freshness: null,
    evidence: [{ citationId: 1 }],
  }
  assert.equal(deriveCompleteness(snapshot).proven, true)

  const prepareStep = createAgenticPrepareStep({
    session: {
      getRuntimeState: () => ({
        deadlineExceeded: false,
        authorizedNoteIds: ['n1'],
      }),
    },
    initialTools: ['searchKnowledge', 'getContext', 'searchExact', 'listDocuments', 'proposeCreateNote'],
  })

  assert.deepEqual(prepareStep({ steps: [] }).activeTools, [
    'searchKnowledge',
    'getContext',
    'searchExact',
    'listDocuments',
    'proposeCreateNote',
  ])
})

// prepareStep 不再看工具类别额度，也不替模型挑下一步。
test('prepareStep keeps every lawful tool open instead of planning for the model', () => {
  const prepareStep = createAgenticPrepareStep({
    session: {
      getRuntimeState: () => ({
        deadlineExceeded: false,
        authorizedNoteIds: ['n1'],
      }),
    },
    initialTools: ['searchKnowledge', 'searchExact', 'getContext', 'proposeCreateNote'],
  })

  const prepared = prepareStep({
    steps: [
      { toolResults: [{ toolName: 'searchKnowledge', output: { evidence: [] } }] },
      { toolResults: [{ toolName: 'getContext', output: { status: 'not_found' } }] },
    ],
  })

  assert.deepEqual(prepared.activeTools, [
    'searchKnowledge',
    'searchExact',
    'getContext',
    'proposeCreateNote',
  ])
})
