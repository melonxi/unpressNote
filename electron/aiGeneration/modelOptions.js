function hasValue(value) {
  return value !== undefined && value !== null && value !== ''
}

function mapModelOptions(modelOptions = {}, overrides = {}) {
  const options = modelOptions ?? {}
  const mapped = {}

  if (hasValue(options.max_tokens)) {
    mapped.maxOutputTokens = options.max_tokens
  }
  if (hasValue(options.temperature)) {
    mapped.temperature = options.temperature
  }
  if (hasValue(options.top_p)) {
    mapped.topP = options.top_p
  }
  if (hasValue(options.presence_penalty)) {
    mapped.presencePenalty = options.presence_penalty
  }
  if (hasValue(options.frequency_penalty)) {
    mapped.frequencyPenalty = options.frequency_penalty
  }
  if (Array.isArray(options.stop) && options.stop.length > 0) {
    mapped.stopSequences = options.stop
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
