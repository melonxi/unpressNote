function createRequestId() {
  return `kr_${Date.now()}_${Math.random().toString(36).slice(2)}`
}

function toPlainIpcData(value) {
  return JSON.parse(JSON.stringify(value))
}

function ensureApi() {
  if (!window.electronAPI?.knowledgeRetrieval) {
    throw new Error('Knowledge retrieval IPC API is unavailable')
  }
  return window.electronAPI.knowledgeRetrieval
}

export async function runGroundedRetrieval({
  profile,
  question,
  history = [],
  scope = null,
  policy = 'adaptive-grounded',
  limits = {},
  signal = null,
  onProgress = null,
}) {
  const api = ensureApi()
  const requestId = createRequestId()
  const cleanups = []
  try {
    if (typeof onProgress === 'function' && typeof api.onProgress === 'function') {
      cleanups.push(api.onProgress((payload) => {
        if (payload?.requestId === requestId) onProgress(payload)
      }))
    }
    if (signal) {
      const abort = () => { api.abort?.(requestId) }
      signal.addEventListener('abort', abort, { once: true })
      cleanups.push(() => signal.removeEventListener('abort', abort))
      if (signal.aborted) abort()
    }
    return await api.grounded(toPlainIpcData({
      requestId,
      profile,
      question,
      history,
      scope,
      policy,
      limits,
    }))
  } finally {
    cleanups.forEach((cleanup) => cleanup())
  }
}
