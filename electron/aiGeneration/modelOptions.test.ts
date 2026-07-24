const test = require('node:test')
const assert = require('node:assert/strict')

const {
  mapModelOptions,
  normalizeUsage,
  toOpenAIUsageInfo,
} = require('./modelOptions')

test('mapModelOptions converts stored modelOptions to AI SDK settings', () => {
  const result = mapModelOptions({
    max_tokens: 1200,
    temperature: 0.3,
    top_p: 0.9,
    presence_penalty: 0.2,
    frequency_penalty: 0.1,
    stop: ['END'],
    n: 4,
    stream: true,
    response_format: { type: 'json_object' },
  })

  assert.deepEqual(result, {
    maxOutputTokens: 1200,
    temperature: 0.3,
    topP: 0.9,
    presencePenalty: 0.2,
    frequencyPenalty: 0.1,
    stopSequences: ['END'],
  })
})

test('mapModelOptions omits empty values', () => {
  const result = mapModelOptions({
    max_tokens: null,
    temperature: undefined,
    top_p: '',
    stop: [],
  })

  assert.deepEqual(result, {})
})

test('mapModelOptions safely handles null options', () => {
  const result = mapModelOptions(null)

  assert.deepEqual(result, {})
})

test('mapModelOptions preserves zero values', () => {
  const result = mapModelOptions({
    temperature: 0,
    top_p: 0,
    presence_penalty: 0,
    frequency_penalty: 0,
  })

  assert.deepEqual(result, {
    temperature: 0,
    topP: 0,
    presencePenalty: 0,
    frequencyPenalty: 0,
  })
})

test('normalizeUsage supports AI SDK usage names', () => {
  const usage = normalizeUsage({
    inputTokens: 10,
    outputTokens: 20,
    totalTokens: 30,
    raw: { provider: 'example' },
  })

  assert.deepEqual(usage, {
    promptTokens: 10,
    completionTokens: 20,
    totalTokens: 30,
    raw: { provider: 'example' },
  })
})

test('normalizeUsage supports OpenAI-style usage names', () => {
  const usage = normalizeUsage({
    prompt_tokens: 11,
    completion_tokens: 22,
    total_tokens: 33,
  })

  assert.deepEqual(usage, {
    promptTokens: 11,
    completionTokens: 22,
    totalTokens: 33,
    raw: {
      prompt_tokens: 11,
      completion_tokens: 22,
      total_tokens: 33,
    },
  })
})

test('toOpenAIUsageInfo converts normalized usage into OpenAI-style usage info', () => {
  const usage = toOpenAIUsageInfo({
    inputTokens: 10,
    outputTokens: 20,
    totalTokens: 30,
  })

  assert.deepEqual(usage, {
    prompt_tokens: 10,
    completion_tokens: 20,
    total_tokens: 30,
  })
})

test('toOpenAIUsageInfo safely handles null usage', () => {
  const usage = toOpenAIUsageInfo(null)

  assert.deepEqual(usage, {
    prompt_tokens: null,
    completion_tokens: null,
    total_tokens: null,
  })
})
