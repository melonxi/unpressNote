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

const READ_HINT = { requiresRead: true, noteId: 'note-1', noteTitle: 'Note One', headingHint: [] }

function buildSearchNotesStep() {
  return {
    toolCalls: [{ toolName: 'searchNotes', input: { query: 'q' } }],
    toolResults: [{ toolName: 'searchNotes', output: { readHint: READ_HINT } }],
  }
}

test('硬兜底：模型自己调用了 readNote 时不触发兜底，正文照常实时推流', async () => {
  const tokens = []
  const streamTextCalls = []
  const readNoteExecute = async () => ({ status: 'ok' })

  async function* fakeTextStream(params) {
    await params.onStepFinish(buildSearchNotesStep())
    await params.onStepFinish({
      toolCalls: [{ toolName: 'readNote', input: { noteId: 'note-1' } }],
      toolResults: [{ toolName: 'readNote', output: { status: 'ok' } }],
    })
    yield 'a'
    yield 'b'
    yield 'c'
  }

  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: 'hi' }],
    tools: { searchNotes: {}, readNote: { execute: readNoteExecute } },
    hardFallbackEnabled: true,
    onToken: (t) => tokens.push(t),
    ai: {
      stepCountIs: (n) => ({ __stop: n }),
      streamText: (params) => {
        streamTextCalls.push(params)
        return {
          textStream: fakeTextStream(params),
          usage: Promise.resolve({ inputTokens: 1, outputTokens: 1, totalTokens: 2 }),
          finishReason: Promise.resolve('stop'),
          response: Promise.resolve({ messages: [] }),
        }
      },
    },
    providers,
  })

  assert.deepEqual(tokens, ['a', 'b', 'c'])
  assert.equal(result.text, 'abc')
  assert.equal(streamTextCalls.length, 1, '模型已自行调用 readNote，不应发起续接调用')
})

test('硬兜底：模型跳过 readNote 直接作答时，harness 强制执行一次 readNote 并续接生成最终答案', async () => {
  const tokens = []
  const streamTextCalls = []
  const toolCallEvents = []
  const toolResultEvents = []
  const executeArgs = []
  const readNoteExecute = async (args) => {
    executeArgs.push(args)
    return { status: 'ok', evidence: [{ content: '笔记正文' }] }
  }

  async function* firstTextStream(params) {
    await params.onStepFinish(buildSearchNotesStep())
    yield '未读全文的草稿'
  }
  async function* followUpTextStream() {
    yield 'x'
    yield 'y'
    yield 'z'
  }

  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: 'hi' }],
    tools: { searchNotes: {}, readNote: { execute: readNoteExecute } },
    hardFallbackEnabled: true,
    onToken: (t) => tokens.push(t),
    onToolCall: (c) => toolCallEvents.push(c),
    onToolResult: (r) => toolResultEvents.push(r),
    ai: {
      stepCountIs: (n) => ({ __stop: n }),
      streamText: (params) => {
        streamTextCalls.push(params)
        const isFollowUp = streamTextCalls.length > 1
        return {
          textStream: isFollowUp ? followUpTextStream() : firstTextStream(params),
          usage: Promise.resolve({ inputTokens: 1, outputTokens: 1, totalTokens: 2 }),
          finishReason: Promise.resolve('stop'),
          response: Promise.resolve({ messages: [{ role: 'assistant', content: [{ type: 'text', text: '未读全文的草稿' }] }] }),
        }
      },
    },
    providers,
  })

  // harness 直接执行了 readNote，而不是依赖模型自觉调用
  assert.deepEqual(executeArgs, [{ noteId: 'note-1' }])
  // 未读全文的草稿绝不能推给调用方；只有续接调用生成的最终答案才可见
  assert.deepEqual(tokens, ['x', 'y', 'z'])
  assert.equal(result.text, 'xyz')
  assert.equal(streamTextCalls.length, 2, '应发起一次续接调用')

  // 续接调用的 messages 里必须带上原始对话、第一轮的 response.messages，以及注入的 readNote 调用/结果
  const followUpParams = streamTextCalls[1]
  const roles = followUpParams.messages.map((m) => m.role)
  assert.deepEqual(roles, ['user', 'assistant', 'assistant', 'tool'])
  const injectedCall = followUpParams.messages[2]
  const injectedResult = followUpParams.messages[3]
  assert.equal(injectedCall.content[0].type, 'tool-call')
  assert.equal(injectedCall.content[0].toolName, 'readNote')
  assert.deepEqual(injectedCall.content[0].input, { noteId: 'note-1' })
  assert.equal(injectedResult.content[0].type, 'tool-result')
  assert.equal(injectedResult.content[0].output.type, 'json')

  // 强制补读也应该像真实工具调用一样上报给调用方（用于 UI 展示 / 遥测）
  assert.ok(toolCallEvents.some((c) => c.toolName === 'readNote'))
  assert.ok(toolResultEvents.some((r) => r.toolName === 'readNote'))
})

test('硬兜底关闭（默认）时行为与旧版完全一致：即使有未消费的 readHint 也不拦截', async () => {
  const tokens = []
  const streamTextCalls = []

  async function* fakeTextStream(params) {
    await params.onStepFinish(buildSearchNotesStep())
    yield '未读全文但硬兜底关闭时应原样放行'
  }

  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: 'hi' }],
    tools: { searchNotes: {}, readNote: { execute: async () => ({ status: 'ok' }) } },
    // hardFallbackEnabled 未传，默认 false
    onToken: (t) => tokens.push(t),
    ai: {
      stepCountIs: (n) => ({ __stop: n }),
      streamText: (params) => {
        streamTextCalls.push(params)
        return {
          textStream: fakeTextStream(params),
          usage: Promise.resolve(null),
          finishReason: Promise.resolve('stop'),
          response: Promise.resolve({ messages: [] }),
        }
      },
    },
    providers,
  })

  assert.equal(tokens.join(''), '未读全文但硬兜底关闭时应原样放行')
  assert.equal(result.text, '未读全文但硬兜底关闭时应原样放行')
  assert.equal(streamTextCalls.length, 1)
})
