import type {
  AiToolCallEvent,
  AiToolResultEvent,
  ChatGenerationResult,
  ChatMessage,
  ElectronAPI,
  GenerateRequest,
  TokenUsage,
  Unsubscribe,
} from '@/types/ipc'

export interface UsageInfo {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
}

export interface ChatCompletionResult extends ChatGenerationResult {
  fullContent: string
  usageInfo: UsageInfo | null
}

export interface StreamChatCompletionOptions {
  profile?: unknown
  messages: ChatMessage[]
  options?: Record<string, unknown>
  signal?: AbortSignal
  onToken?: (token: string) => void
  onReasoningToken?: (token: string) => void
  onToolCall?: (payload: AiToolCallEvent) => void
  onToolResult?: (payload: AiToolResultEvent) => void
}

function createRequestId(): string {
  return `ai_${Date.now()}_${Math.random().toString(36).slice(2)}`
}

function ensureApi(): ElectronAPI['aiGeneration'] {
  if (!window.electronAPI?.aiGeneration) {
    throw new Error('AI generation IPC API is unavailable')
  }

  return window.electronAPI.aiGeneration
}

export function toPlainIpcData<T>(value: T): T {
  if (value === undefined) {
    return value
  }

  return JSON.parse(JSON.stringify(value)) as T
}

function toUsageInfo(usage: TokenUsage | null | undefined): UsageInfo | null {
  if (!usage) {
    return null
  }

  return {
    prompt_tokens: usage.promptTokens,
    completion_tokens: usage.completionTokens,
    total_tokens: usage.totalTokens,
  }
}

function toCompletionResult(result: ChatGenerationResult): ChatCompletionResult {
  return {
    ...result,
    fullContent: result.text,
    usageInfo: toUsageInfo(result.usage),
  }
}

export async function generateChatCompletion(payload: GenerateRequest): Promise<ChatCompletionResult> {
  const api = ensureApi()
  const result = await api.generate(toPlainIpcData(payload))
  return toCompletionResult(result)
}

export async function streamChatCompletion({
  profile,
  messages,
  options = {},
  signal,
  onToken,
  onReasoningToken,
  onToolCall,
  onToolResult,
}: StreamChatCompletionOptions): Promise<ChatCompletionResult> {
  const api = ensureApi()
  const requestId = createRequestId()

  return new Promise<ChatCompletionResult>((resolve, reject) => {
    const cleanupFns: Unsubscribe[] = []

    const cleanup = (): void => {
      cleanupFns.forEach((fn) => fn())
    }

    cleanupFns.push(api.onChunk((payload) => {
      if (payload.requestId === requestId) {
        onToken?.(payload.token)
      }
    }))

    if (onReasoningToken && api.onReasoning) {
      cleanupFns.push(api.onReasoning((payload) => {
        if (payload.requestId !== requestId) return
        onReasoningToken(payload.token)
      }))
    }

    cleanupFns.push(api.onDone((payload) => {
      if (payload.requestId !== requestId) return
      cleanup()
      resolve(toCompletionResult(payload.result))
    }))

    cleanupFns.push(api.onError((payload) => {
      if (payload.requestId !== requestId) return
      cleanup()
      reject(new Error(payload.error?.message || 'AI generation failed'))
    }))

    if (onToolCall && api.onToolCall) {
      cleanupFns.push(api.onToolCall((payload) => {
        if (payload.requestId !== requestId) return
        onToolCall(payload)
      }))
    }

    if (onToolResult && api.onToolResult) {
      cleanupFns.push(api.onToolResult((payload) => {
        if (payload.requestId !== requestId) return
        onToolResult(payload)
      }))
    }

    if (signal) {
      const abortHandler = (): void => {
        void api.abort(requestId)
      }

      signal.addEventListener('abort', abortHandler, { once: true })
      cleanupFns.push(() => signal.removeEventListener('abort', abortHandler))
    }

    const request: GenerateRequest & { requestId: string } = {
      requestId,
      profile,
      messages,
      options,
    }
    api.stream(toPlainIpcData(request)).catch((error: unknown) => {
      cleanup()
      reject(error)
    })
  })
}
