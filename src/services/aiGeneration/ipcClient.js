function createRequestId() {
  return `ai_${Date.now()}_${Math.random().toString(36).slice(2)}`
}

function ensureApi() {
  if (!window.electronAPI?.aiGeneration) {
    throw new Error('AI generation IPC API is unavailable')
  }

  return window.electronAPI.aiGeneration
}

export function toPlainIpcData(value) {
  if (value === undefined) {
    return undefined
  }

  return JSON.parse(JSON.stringify(value))
}

function toUsageInfo(usage) {
  if (!usage) {
    return null
  }

  return {
    prompt_tokens: usage.promptTokens,
    completion_tokens: usage.completionTokens,
    total_tokens: usage.totalTokens,
  }
}

export async function generateChatCompletion(payload) {
  const api = ensureApi()
  const result = await api.generate(toPlainIpcData(payload))

  return {
    ...result,
    fullContent: result.text,
    usageInfo: toUsageInfo(result.usage),
  }
}

export async function streamChatCompletion({
  profile,
  messages,
  options = {},
  signal,
  onToken,
  onToolCall,
  onToolResult,
}) {
  const api = ensureApi()
  const requestId = createRequestId()

  return new Promise((resolve, reject) => {
    const cleanupFns = []

    const cleanup = () => {
      cleanupFns.forEach((fn) => fn())
    }

    cleanupFns.push(api.onChunk((payload) => {
      if (payload.requestId === requestId) {
        onToken?.(payload.token)
      }
    }))

    cleanupFns.push(api.onDone((payload) => {
      if (payload.requestId !== requestId) return
      cleanup()
      resolve({
        ...payload.result,
        fullContent: payload.result.text,
        usageInfo: toUsageInfo(payload.result.usage),
      })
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
      const abortHandler = () => {
        api.abort(requestId)
      }

      signal.addEventListener('abort', abortHandler, { once: true })
      cleanupFns.push(() => signal.removeEventListener('abort', abortHandler))
    }

    api.stream(toPlainIpcData({
      requestId,
      profile,
      messages,
      options,
    })).catch((error) => {
      cleanup()
      reject(error)
    })
  })
}
