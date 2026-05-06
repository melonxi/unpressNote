const test = require('node:test')
const assert = require('node:assert/strict')

const {
  createLanguageModel,
  validateGenerationProfile,
} = require('./profileAdapters')

test('validateGenerationProfile accepts openaiCompatible profiles', () => {
  const config = validateGenerationProfile({
    interfaceType: 'openaiCompatible',
    provider: 'DeepSeek',
    openaiCompatible: {
      model: 'deepseek-chat',
      baseURL: 'https://api.deepseek.com/v1',
      apiKey: 'test-key',
    },
  })

  assert.deepEqual(config, {
    interfaceType: 'openaiCompatible',
    provider: 'DeepSeek',
    model: 'deepseek-chat',
    baseURL: 'https://api.deepseek.com/v1',
    apiKey: 'test-key',
  })
})

test('validateGenerationProfile accepts legacy openai profiles as openaiCompatible', () => {
  const config = validateGenerationProfile({
    interfaceType: 'openai',
    openai: {
      model: 'gpt-4.1',
      baseURL: 'https://api.openai.com/v1',
      apiKey: 'test-key',
    },
  })

  assert.deepEqual(config, {
    interfaceType: 'openaiCompatible',
    provider: 'OpenAI',
    model: 'gpt-4.1',
    baseURL: 'https://api.openai.com/v1',
    apiKey: 'test-key',
  })
})

test('validateGenerationProfile accepts anthropic profiles', () => {
  const config = validateGenerationProfile({
    interfaceType: 'anthropic',
    anthropic: {
      model: 'claude-sonnet-4-5',
      apiKey: 'test-key',
    },
  })

  assert.deepEqual(config, {
    interfaceType: 'anthropic',
    provider: 'Anthropic',
    model: 'claude-sonnet-4-5',
    baseURL: undefined,
    apiKey: 'test-key',
  })
})

test('validateGenerationProfile rejects azureOpenai profiles', () => {
  assert.throws(
    () => validateGenerationProfile({ interfaceType: 'azureOpenai' }),
    /Unsupported generation provider: azureOpenai/,
  )
})

test('validateGenerationProfile rejects ollama profiles', () => {
  assert.throws(
    () => validateGenerationProfile({ interfaceType: 'ollama' }),
    /Unsupported generation provider: ollama/,
  )
})

test('validateGenerationProfile rejects incomplete openaiCompatible profiles', () => {
  assert.throws(
    () => validateGenerationProfile({
      interfaceType: 'openaiCompatible',
      openaiCompatible: {
        model: 'deepseek-chat',
        apiKey: 'test-key',
      },
    }),
    /openaiCompatible baseURL is required/,
  )
})

test('createLanguageModel creates openaiCompatible chat models with injected providers', async () => {
  const calls = []
  const result = await createLanguageModel(
    {
      interfaceType: 'openaiCompatible',
      provider: 'Qwen',
      openaiCompatible: {
        model: 'qwen-plus',
        baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        apiKey: 'test-key',
      },
    },
    {
      createOpenAICompatible(options) {
        calls.push(options)
        return {
          chatModel(model) {
            return { kind: 'openai-compatible-model', model }
          },
        }
      },
    },
  )

  assert.deepEqual(calls, [{
    name: 'Qwen',
    apiKey: 'test-key',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  }])
  assert.deepEqual(result.model, {
    kind: 'openai-compatible-model',
    model: 'qwen-plus',
  })
  assert.equal(result.config.interfaceType, 'openaiCompatible')
})

test('createLanguageModel creates anthropic models with injected providers', async () => {
  const calls = []
  const result = await createLanguageModel(
    {
      interfaceType: 'anthropic',
      anthropic: {
        model: 'claude-sonnet-4-5',
        baseURL: 'https://anthropic.example/v1',
        apiKey: 'test-key',
      },
    },
    {
      createAnthropic(options) {
        calls.push(options)
        return (model) => ({ kind: 'anthropic-model', model })
      },
    },
  )

  assert.deepEqual(calls, [{
    apiKey: 'test-key',
    baseURL: 'https://anthropic.example/v1',
  }])
  assert.deepEqual(result.model, {
    kind: 'anthropic-model',
    model: 'claude-sonnet-4-5',
  })
  assert.equal(result.config.interfaceType, 'anthropic')
})
