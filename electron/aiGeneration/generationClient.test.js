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
