const test = require('node:test')
const assert = require('node:assert/strict')

const {
  generateChatCompletion,
  streamChatCompletion,
} = require('./generationClient')

const profile = {
  interfaceType: 'openaiCompatible',
  provider: 'Example',
  openaiCompatible: {
    model: 'example-chat',
    baseURL: 'https://api.example.com/v1',
    apiKey: 'key',
  },
  modelOptions: {
    temperature: 0.2,
  },
}

const providers = {
  createOpenAICompatible: () => ({
    chatModel: (modelId) => ({ provider: 'example', modelId }),
  }),
}

test('generateChatCompletion normalizes generated text result', async () => {
  const result = await generateChatCompletion({
    profile,
    messages: [{ role: 'user', content: 'hello' }],
    ai: {
      generateText: async (params) => {
        assert.equal(params.messages[0].content, 'hello')
        assert.equal(params.temperature, 0.2)
        return {
          text: 'hi',
          usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
          finishReason: 'stop',
        }
      },
    },
    providers,
  })

  assert.deepEqual(result, {
    text: 'hi',
    usage: {
      promptTokens: 1,
      completionTokens: 2,
      totalTokens: 3,
      raw: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
    },
    finishReason: 'stop',
    provider: 'openaiCompatible',
    model: 'example-chat',
  })
})

test('streamChatCompletion streams tokens and returns final text', async () => {
  const tokens = []
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: 'hello' }],
    onToken: (token) => tokens.push(token),
    ai: {
      streamText: () => ({
        textStream: ['a', 'b', 'c'],
        usage: Promise.resolve({ inputTokens: 4, outputTokens: 5, totalTokens: 9 }),
        finishReason: Promise.resolve('stop'),
      }),
    },
    providers,
  })

  assert.deepEqual(tokens, ['a', 'b', 'c'])
  assert.equal(result.text, 'abc')
  assert.equal(result.usage.totalTokens, 9)
})

test('streamChatCompletion returns partial text after abort', async () => {
  const controller = new AbortController()
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: 'hello' }],
    signal: controller.signal,
    onToken: (token) => {
      if (token === 'a') {
        controller.abort()
      }
    },
    ai: {
      streamText: () => ({
        textStream: ['a', 'b'],
        usage: Promise.resolve(null),
        finishReason: Promise.resolve('abort'),
      }),
    },
    providers,
  })

  assert.equal(result.text, 'a')
  assert.equal(result.finishReason, 'abort')
})

test('final guard buffers high-risk grounded output and replaces an unproven completeness claim', async () => {
  const tokens = []
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: '所有笔记是什么？' }],
    options: {
      finalGuard: {
        enforce: true,
        citationIds: [1],
        evidenceState: {
          answerPolicy: 'answer_supported_parts_only',
          completeness: { required: true, proven: false },
        },
      },
    },
    finalGuardEnabled: true,
    onToken: (token) => tokens.push(token),
    ai: {
      streamText: () => ({
        textStream: ['所有笔记只有这一篇。[1]'],
        usage: Promise.resolve(null),
        finishReason: Promise.resolve('stop'),
      }),
    },
    providers,
  })

  assert.equal(tokens.length, 1)
  assert.match(tokens[0], /不足以证明/)
  assert.match(result.text, /不足以证明/)
  assert.equal(result.guardOutcome.reason, 'unproven_completeness')
})

test('final guard provider reads the latest Agent evidence state after the tool loop', async () => {
  const tokens = []
  let guardReads = 0
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: '所有笔记是什么？' }],
    options: {
      finalGuard: () => {
        guardReads += 1
        return {
          enforce: true,
          citationIds: [1],
          evidenceState: {
            answerPolicy: 'answer_supported_parts_only',
            completeness: { required: true, proven: false },
          },
        }
      },
    },
    finalGuardEnabled: true,
    onToken: (token) => tokens.push(token),
    ai: {
      streamText: () => ({
        textStream: ['所有笔记只有这一篇。[1]'],
        usage: Promise.resolve(null),
        finishReason: Promise.resolve('stop'),
      }),
    },
    providers,
  })

  assert.equal(guardReads, 1)
  assert.equal(tokens.length, 1)
  assert.match(result.text, /不足以证明/)
})

test('final guard is enabled by default with non-destructive structural checks', async () => {
  const tokens = []
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: '所有笔记是什么？' }],
    options: {
      finalGuard: {
        enforce: true,
        citationIds: [1],
        evidenceState: {
          answerPolicy: 'answer_supported_parts_only',
          completeness: { required: true, proven: false },
        },
      },
    },
    onToken: (token) => tokens.push(token),
    ai: {
      streamText: () => ({
        textStream: ['所有', '笔记只有这一篇。[1]'],
        usage: Promise.resolve(null),
        finishReason: Promise.resolve('stop'),
      }),
    },
    providers,
  })

  assert.deepEqual(tokens.length, 1)
  assert.match(result.text, /不足以证明/)
  assert.equal(result.guardOutcome?.reason, 'unproven_completeness')
})

test('default final guard does not rewrite a claim solely from semantic overlap heuristics', async () => {
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: '回答' }],
    options: {
      finalGuard: {
        enforce: true,
        citationIds: [1],
        evidence: [{ citationId: 1, content: '证据只说明地球是圆的。' }],
        evidenceState: { answerPolicy: 'answer_from_evidence' },
      },
    },
    ai: {
      streamText: () => ({
        textStream: ['月亮是奶酪做的。[1]'], usage: Promise.resolve(null), finishReason: Promise.resolve('stop'),
      }),
    },
    providers,
  })

  assert.equal(result.text, '月亮是奶酪做的。[1]')
  assert.equal(result.guardOutcome?.reason, 'ok')
})

test('streamChatCompletion 不让 options.tools 数组覆盖真正的 tools 对象（回归：toolName=0 bug）', async () => {
  let captured = null
  const realTools = { proposeCreateNote: { description: 'x' }, searchNotes: { description: 'y' } }
  await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: 'hi' }],
    tools: realTools,
    // 渲染进程真实会传的 app 层 options —— tools 是名称数组，不是模型参数
    options: { tools: ['searchNotes'], maxSteps: 4, noteId: 'note-123', temperature: 0.3 },
    ai: {
      stepCountIs: (n) => ({ __stop: n }),
      streamText: (params) => {
        captured = params
        return { textStream: [], usage: Promise.resolve(null), finishReason: Promise.resolve('stop') }
      },
    },
    providers,
  })

  // tools 必须是真正的工具对象，不能被 options.tools 数组覆盖
  assert.deepEqual(captured.tools, realTools)
  // app 层字段不能泄漏进 streamText 参数
  assert.equal(captured.maxSteps, undefined)
  assert.equal(captured.noteId, undefined)
  assert.equal(Array.isArray(captured.tools), false)
  // 合法模型参数（temperature）仍应透传
  assert.equal(captured.temperature, 0.3)
})

test('searchKnowledge V2 contextTargets never trigger a harness getContext fallback', async () => {
  const executeArgs = []
  const toolEvents = []
  let streamCalls = 0

  async function* firstTextStream(params) {
    await params.onStepFinish({
      toolCalls: [{ toolName: 'searchKnowledge', input: { query: 'q' } }],
      toolResults: [{
        toolName: 'searchKnowledge',
        output: {
          contextTargets: [{ noteId: 'note-2', anchorChunkId: 'note-2:0042', rank: 1 }],
        },
      }],
    })
    yield '未补读草稿'
  }
  async function* followUpTextStream() {
    yield '已补读答案'
  }

  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: '具体有哪些？' }],
    tools: {
      searchKnowledge: {},
      getContext: {
        execute: async (args) => {
          executeArgs.push(args)
          return { status: 'ok', evidence: [{ content: '完整上下文' }] }
        },
      },
    },
    onToolCall: (event) => toolEvents.push(event),
    ai: {
      stepCountIs: (n) => ({ __stop: n }),
      streamText: (params) => {
        streamCalls += 1
        return {
          textStream: streamCalls === 1 ? firstTextStream(params) : followUpTextStream(),
          usage: Promise.resolve(null),
          finishReason: Promise.resolve('stop'),
          response: Promise.resolve({ messages: [] }),
        }
      },
    },
    providers,
  })

  assert.deepEqual(executeArgs, [])
  assert.equal(toolEvents.some((event) => event.toolName === 'getContext'), false)
  assert.equal(streamCalls, 1)
  assert.equal(result.text, '未补读草稿')
})

test('streamChatCompletion passes prepareStep, activeTools and toolChoice to AI SDK', async () => {
  let captured = null
  const prepareStep = () => ({ activeTools: [], toolChoice: 'auto' })
  await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: 'hello' }],
    tools: { searchKnowledge: {} },
    prepareStep,
    activeTools: ['searchKnowledge'],
    toolChoice: 'required',
    ai: {
      streamText: (params) => {
        captured = params
        return {
          textStream: [],
          usage: Promise.resolve(null),
          finishReason: Promise.resolve('stop'),
        }
      },
    },
    providers,
  })

  assert.equal(captured.prepareStep, prepareStep)
  assert.deepEqual(captured.activeTools, ['searchKnowledge'])
  assert.equal(captured.toolChoice, 'required')
})
