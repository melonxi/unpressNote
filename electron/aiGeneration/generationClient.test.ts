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

// AI SDK 的 fullStream 分片，正文一路走 text-delta。
const textParts = (...chunks) => chunks.map((text) => ({ type: 'text-delta', id: 't1', text }))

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
    modelRequestCount: 1,
    initialFinishReason: 'stop',
    finishReason: 'stop',
    finalAnswerSource: 'initial_stream',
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
        fullStream: textParts('a', 'b', 'c'),
        usage: Promise.resolve({ inputTokens: 4, outputTokens: 5, totalTokens: 9 }),
        finishReason: Promise.resolve('stop'),
      }),
    },
    providers,
  })

  assert.deepEqual(tokens, ['a', 'b', 'c'])
  assert.equal(result.text, 'abc')
  assert.equal(result.usage.totalTokens, 9)
  assert.equal(result.modelRequestCount, 1)
  assert.equal(result.initialFinishReason, 'stop')
  assert.equal(result.finalAnswerSource, 'initial_stream')
})

test('streamChatCompletion separates reasoning from the answer and reports tool calls before their results', async () => {
  const tokens = []
  const reasoning = []
  const events = []
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: 'hello' }],
    tools: { searchKnowledge: {} },
    onToken: (token) => tokens.push(token),
    onReasoningToken: (token) => reasoning.push(token),
    onToolCall: (call) => events.push(`call:${call.toolName}`),
    onToolResult: (toolResult) => events.push(`result:${toolResult.toolName}`),
    ai: {
      streamText: () => ({
        fullStream: [
          { type: 'reasoning-start', id: 'r1' },
          { type: 'reasoning-delta', id: 'r1', text: '先查一下' },
          { type: 'reasoning-end', id: 'r1' },
          { type: 'tool-call', toolCallId: 'c1', toolName: 'searchKnowledge', input: {} },
          { type: 'tool-result', toolCallId: 'c1', toolName: 'searchKnowledge', output: {} },
          { type: 'text-delta', id: 't1', text: '答案' },
        ],
        usage: Promise.resolve(null),
        finishReason: Promise.resolve('stop'),
      }),
    },
    providers,
  })

  assert.deepEqual(tokens, ['答案'])
  assert.deepEqual(reasoning, ['先查一下'])
  assert.deepEqual(events, ['call:searchKnowledge', 'result:searchKnowledge'])
  assert.equal(result.text, '答案')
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
        fullStream: textParts('a', 'b'),
        usage: Promise.resolve(null),
        finishReason: Promise.resolve('abort'),
      }),
    },
    providers,
  })

  assert.equal(result.text, 'a')
  assert.equal(result.finishReason, 'abort')
})

test('final guard streams the draft and replaces an unproven completeness claim in the result', async () => {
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
        fullStream: textParts('所有笔记只有这一篇。[1]'),
        usage: Promise.resolve(null),
        finishReason: Promise.resolve('stop'),
      }),
    },
    providers,
  })

  assert.deepEqual(tokens, ['所有笔记只有这一篇。[1]'])
  assert.match(result.text, /不足以证明/)
  assert.equal(result.guardOutcome.reason, 'unproven_completeness')
  assert.equal(result.guardOutcome.originalAnswer, '所有笔记只有这一篇。[1]')
  assert.equal(result.finalAnswerSource, 'guard_safe_replace')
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
        fullStream: textParts('所有笔记只有这一篇。[1]'),
        usage: Promise.resolve(null),
        finishReason: Promise.resolve('stop'),
      }),
    },
    providers,
  })

  assert.equal(guardReads, 1)
  assert.deepEqual(tokens, ['所有笔记只有这一篇。[1]'])
  assert.match(result.text, /不足以证明/)
})

// 漏引用不触发第二次生成去补引用（那是弱模型兜底，代价是每次都多花一整轮），
// 也不再整段没收：回答保留，结尾附一行"未标注笔记引用"的提示。
test('final guard amends an uncited answer without spending a second model call', async () => {
  let extraGenerateCalls = 0
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: '项目使用什么数据库？' }],
    options: {
      finalGuard: {
        enforce: true,
        citationIds: [1],
        evidence: [{ citationId: 1, noteTitle: '架构', content: '项目使用 SQLite 数据库。' }],
        evidenceState: {
          answerPolicy: 'answer_from_evidence',
          completeness: { required: false, proven: false },
        },
      },
    },
    ai: {
      streamText: () => ({
        fullStream: textParts('项目使用 SQLite 数据库。'),
        usage: Promise.resolve({ inputTokens: 10, outputTokens: 5, totalTokens: 15 }),
        finishReason: Promise.resolve('stop'),
      }),
      generateText: async () => {
        extraGenerateCalls += 1
        return { text: '项目使用 SQLite 数据库。[1]', usage: null, finishReason: 'stop' }
      },
    },
    providers,
  })

  assert.equal(extraGenerateCalls, 0)
  assert.match(result.text, /项目使用 SQLite 数据库。/)
  assert.match(result.text, /没有标注笔记引用/)
  assert.equal(result.guardOutcome?.action, 'amend')
  assert.equal(result.guardOutcome?.reason, 'missing_citation')
  assert.equal(result.usage.totalTokens, 15)
})

test('final guard keeps an open-domain answer when gated retrieval selects general knowledge mode', async () => {
  const tokens = []
  const answer = '以下基于通用知识回答：元气森林是一家饮料品牌。'
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: '什么是元气森林？' }],
    options: {
      finalGuard: () => ({
        enforce: true,
        citationIds: [],
        evidence: [],
        evidenceState: { answerPolicy: 'general_knowledge' },
      }),
    },
    onToken: (token) => tokens.push(token),
    ai: {
      streamText: () => ({
        fullStream: textParts(answer),
        usage: Promise.resolve(null),
        finishReason: Promise.resolve('stop'),
      }),
    },
    providers,
  })

  assert.deepEqual(tokens, [answer])
  assert.equal(result.text, answer)
  assert.equal(result.guardOutcome?.reason, 'ok')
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
        fullStream: textParts('所有', '笔记只有这一篇。[1]'),
        usage: Promise.resolve(null),
        finishReason: Promise.resolve('stop'),
      }),
    },
    providers,
  })

  assert.deepEqual(tokens, ['所有', '笔记只有这一篇。[1]'])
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
        fullStream: textParts('月亮是奶酪做的。[1]'), usage: Promise.resolve(null), finishReason: Promise.resolve('stop'),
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
        return { fullStream: [], usage: Promise.resolve(null), finishReason: Promise.resolve('stop') }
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

  async function* firstFullStream(params) {
    yield { type: 'tool-call', toolName: 'searchKnowledge', input: { query: 'q' } }
    yield {
      type: 'tool-result',
      toolName: 'searchKnowledge',
      output: {
        contextTargets: [{ noteId: 'note-2', anchorChunkId: 'note-2:0042', rank: 1 }],
      },
    }
    await params.onStepFinish({ toolCalls: [], toolResults: [] })
    yield { type: 'text-delta', id: 't1', text: '未补读草稿' }
  }
  async function* followUpFullStream() {
    yield { type: 'text-delta', id: 't1', text: '已补读答案' }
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
          fullStream: streamCalls === 1 ? firstFullStream(params) : followUpFullStream(),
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
          fullStream: [],
          usage: Promise.resolve(null),
          finishReason: Promise.resolve('stop'),
        }
      },
    },
    providers,
  })

  assert.equal(typeof captured.prepareStep, 'function')
  assert.deepEqual(captured.activeTools, ['searchKnowledge'])
  assert.equal(captured.toolChoice, 'required')
})

test('streamChatCompletion turns a tool-capped final round into one no-tools final answer', async () => {
  const calls = []
  const tokens = []
  let guardReads = 0
  let streamsCompletedWhenGuardRead = 0
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: '根据笔记回答' }],
    options: {
      finalGuard: () => {
        guardReads += 1
        streamsCompletedWhenGuardRead = calls.length
        return { enforce: false }
      },
    },
    tools: { searchKnowledge: { execute: async () => ({ status: 'success' }) } },
    activeTools: ['searchKnowledge'],
    prepareStep: () => ({ activeTools: ['searchKnowledge'], toolChoice: 'auto' }),
    stopWhen: { stepCount: 2 },
    forceFinalTextAfterToolCalls: true,
    onToken: (token) => tokens.push(token),
    ai: {
      streamText: (params) => {
        calls.push(params)
        if (calls.length === 1) {
          return {
            fullStream: [
              { type: 'tool-call', toolCallId: 'call-1', toolName: 'searchKnowledge', input: { query: 'q' } },
              { type: 'tool-result', toolCallId: 'call-1', toolName: 'searchKnowledge', output: { status: 'success' } },
            ],
            usage: Promise.resolve({ inputTokens: 10, outputTokens: 2, totalTokens: 12 }),
            finishReason: Promise.resolve('tool-calls'),
            response: Promise.resolve({
              messages: [
                { role: 'assistant', content: [{ type: 'tool-call', toolName: 'searchKnowledge', input: '{"query":"q"}' }] },
                { role: 'tool', content: [{ type: 'tool-result', toolName: 'searchKnowledge', output: { status: 'success' } }] },
              ],
            }),
          }
        }
        return {
          fullStream: textParts('最终回答'),
          usage: Promise.resolve({ inputTokens: 20, outputTokens: 3, totalTokens: 23 }),
          finishReason: Promise.resolve('stop'),
        }
      },
    },
    providers,
  })

  assert.equal(calls.length, 2)
  assert.ok(calls[0].tools)
  assert.equal(calls[1].tools, undefined)
  assert.equal(calls[1].prepareStep, undefined)
  assert.equal(calls[1].activeTools, undefined)
  assert.equal(calls[1].stopWhen, undefined)
  assert.match(calls[1].messages.at(-1).content, /不得调用工具/)
  assert.deepEqual(tokens, ['最终回答'])
  assert.equal(result.text, '最终回答')
  assert.equal(result.finishReason, 'stop')
  assert.equal(result.initialFinishReason, 'tool-calls')
  assert.equal(result.forcedFinalText, true)
  assert.equal(result.finalAnswerSource, 'forced_final_stream')
  assert.equal(result.modelRequestCount, 2)
  assert.equal(result.usage.totalTokens, 35)
  assert.equal(guardReads, 1)
  assert.equal(streamsCompletedWhenGuardRead, 2)
})

test('streamChatCompletion still forces a no-tools final answer when a compatible provider omits response messages', async () => {
  const calls = []
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: '根据笔记回答' }],
    tools: { searchKnowledge: { execute: async () => ({ status: 'success' }) } },
    forceFinalTextAfterToolCalls: true,
    ai: {
      streamText: (params) => {
        calls.push(params)
        return calls.length === 1
          ? {
              fullStream: [],
              usage: Promise.resolve(null),
              finishReason: Promise.resolve('tool-calls'),
            }
          : {
              fullStream: textParts('保守的最终回答'),
              usage: Promise.resolve(null),
              finishReason: Promise.resolve('stop'),
            }
      },
    },
    providers,
  })

  assert.equal(calls.length, 2)
  assert.equal(calls[1].tools, undefined)
  assert.equal(calls[1].messages.length, 2)
  assert.match(calls[1].messages[1].content, /不得调用工具/)
  assert.equal(result.text, '保守的最终回答')
  assert.equal(result.forcedFinalText, true)
  assert.equal(result.modelRequestCount, 2)
  assert.equal(result.initialFinishReason, 'tool-calls')
  assert.equal(result.finalAnswerSource, 'forced_final_stream')
})

test('streamChatCompletion does not add a final call after a normal textual tool-loop answer', async () => {
  let streamCalls = 0
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: '根据笔记回答' }],
    tools: { searchKnowledge: { execute: async () => ({ status: 'success' }) } },
    forceFinalTextAfterToolCalls: true,
    ai: {
      streamText: () => {
        streamCalls += 1
        return {
          fullStream: textParts('第一阶段已经直接回答。'),
          usage: Promise.resolve(null),
          finishReason: Promise.resolve('stop'),
        }
      },
    },
    providers,
  })

  assert.equal(streamCalls, 1)
  assert.equal(result.text, '第一阶段已经直接回答。')
  assert.equal(result.forcedFinalText, undefined)
  assert.equal(result.modelRequestCount, 1)
  assert.equal(result.initialFinishReason, 'stop')
  assert.equal(result.finalAnswerSource, 'initial_stream')
})

test('streamChatCompletion rejects a provider tool call outside the current activeTools', async () => {
  let captured = null
  let executions = 0
  await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: 'hello' }],
    tools: {
      searchKnowledge: { execute: async () => ({ status: 'success' }) },
      getContext: {
        execute: async () => {
          executions += 1
          return { status: 'success' }
        },
      },
    },
    prepareStep: () => ({ activeTools: ['searchKnowledge'], toolChoice: 'auto' }),
    activeTools: ['searchKnowledge', 'getContext'],
    ai: {
      streamText: (params) => {
        captured = params
        return { fullStream: [], usage: Promise.resolve(null), finishReason: Promise.resolve('stop') }
      },
    },
    providers,
  })

  await captured.prepareStep({ steps: [] })
  const result = await captured.tools.getContext.execute({})
  assert.equal(executions, 0)
  assert.equal(result.status, 'error')
  assert.equal(result.error.code, 'TOOL_NOT_ACTIVE')
})

// 模型没调提案工具时，系统不再替它伪造一次调用：草稿卡只在模型自己调用
// proposeCreateNote 时出现，避免关键词猜错就弹出用户没要的卡片。
test('streamChatCompletion never fabricates a proposal the model did not call', async () => {
  let proposalExecutions = 0
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: '准备一篇新的“缓存友好的 Agent 工具设计”笔记草稿。' }],
    tools: {
      proposeCreateNote: {
        execute: async () => {
          proposalExecutions += 1
          return { status: 'proposed', proposal: { action: 'createNote' } }
        },
      },
    },
    ai: {
      streamText: () => ({
        fullStream: textParts('# 缓存友好的 Agent 工具设计\n\n正文内容。'),
        usage: Promise.resolve(null),
        finishReason: Promise.resolve('stop'),
      }),
    },
    providers,
  })

  assert.equal(proposalExecutions, 0)
  assert.equal(result.text, '# 缓存友好的 Agent 工具设计\n\n正文内容。')
})
