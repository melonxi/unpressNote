function hasValue(value) {
  return value !== undefined && value !== null && value !== ''
}

function mapModelOptions(modelOptions = {}, overrides = {}) {
  const mapped = {}

  if (hasValue(modelOptions.max_tokens)) {
    mapped.maxOutputTokens = modelOptions.max_tokens
  }
  if (hasValue(modelOptions.temperature)) {
    mapped.temperature = modelOptions.temperature
  }
  if (hasValue(modelOptions.top_p)) {
    mapped.topP = modelOptions.top_p
  }
  if (hasValue(modelOptions.presence_penalty)) {
    mapped.presencePenalty = modelOptions.presence_penalty
  }
  if (hasValue(modelOptions.frequency_penalty)) {
    mapped.frequencyPenalty = modelOptions.frequency_penalty
  }
  if (Array.isArray(modelOptions.stop) && modelOptions.stop.length > 0) {
    mapped.stopSequences = modelOptions.stop
  }

  return {
    ...mapped,
    ...overrides,
  }
}

function normalizeUsage(usage) {
  if (!usage) {
    return {
      promptTokens: null,
      completionTokens: null,
      totalTokens: null,
      raw: null,
    }
  }

  return {
    promptTokens: usage.inputTokens ?? usage.prompt_tokens ?? null,
    completionTokens: usage.outputTokens ?? usage.completion_tokens ?? null,
    totalTokens: usage.totalTokens ?? usage.total_tokens ?? null,
    raw: usage.raw ?? usage,
  }
}

function toOpenAIUsageInfo(usage) {
  const normalized = normalizeUsage(usage)

  return {
    prompt_tokens: normalized.promptTokens,
    completion_tokens: normalized.completionTokens,
    total_tokens: normalized.totalTokens,
  }
}

module.exports = {
  mapModelOptions,
  normalizeUsage,
  toOpenAIUsageInfo,
}
