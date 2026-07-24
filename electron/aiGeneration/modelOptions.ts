interface StoredModelOptions {
  max_tokens?: unknown
  temperature?: unknown
  top_p?: unknown
  presence_penalty?: unknown
  frequency_penalty?: unknown
  stop?: unknown
}

export interface AiSdkModelOptions {
  maxOutputTokens?: unknown
  temperature?: unknown
  topP?: unknown
  presencePenalty?: unknown
  frequencyPenalty?: unknown
  stopSequences?: unknown[]
  [field: string]: unknown
}

interface UsageLike {
  inputTokens?: unknown
  prompt_tokens?: unknown
  outputTokens?: unknown
  completion_tokens?: unknown
  totalTokens?: unknown
  total_tokens?: unknown
  raw?: unknown
}

export interface NormalizedUsage {
  promptTokens: unknown | null
  completionTokens: unknown | null
  totalTokens: unknown | null
  raw: unknown | null
}

function hasValue(value: unknown): boolean {
  return value !== undefined && value !== null && value !== ''
}

function mapModelOptions(modelOptions: StoredModelOptions | null | undefined = {}, overrides: AiSdkModelOptions = {}): AiSdkModelOptions {
  const options = modelOptions ?? {}
  const mapped: AiSdkModelOptions = {}
  if (hasValue(options.max_tokens)) mapped.maxOutputTokens = options.max_tokens
  if (hasValue(options.temperature)) mapped.temperature = options.temperature
  if (hasValue(options.top_p)) mapped.topP = options.top_p
  if (hasValue(options.presence_penalty)) mapped.presencePenalty = options.presence_penalty
  if (hasValue(options.frequency_penalty)) mapped.frequencyPenalty = options.frequency_penalty
  if (Array.isArray(options.stop) && options.stop.length > 0) mapped.stopSequences = options.stop
  return { ...mapped, ...overrides }
}

function normalizeUsage(usage: UsageLike | null | undefined): NormalizedUsage {
  if (!usage) {
    return { promptTokens: null, completionTokens: null, totalTokens: null, raw: null }
  }
  return {
    promptTokens: usage.inputTokens ?? usage.prompt_tokens ?? null,
    completionTokens: usage.outputTokens ?? usage.completion_tokens ?? null,
    totalTokens: usage.totalTokens ?? usage.total_tokens ?? null,
    raw: usage.raw ?? usage,
  }
}

function toOpenAIUsageInfo(usage: UsageLike | null | undefined): { prompt_tokens: unknown | null; completion_tokens: unknown | null; total_tokens: unknown | null } {
  const normalized = normalizeUsage(usage)
  return {
    prompt_tokens: normalized.promptTokens,
    completion_tokens: normalized.completionTokens,
    total_tokens: normalized.totalTokens,
  }
}

export { mapModelOptions, normalizeUsage, toOpenAIUsageInfo }
