import type {
  ChatMessage,
  ElectronAPI,
  GroundedPolicy,
  GroundedRetrievalRequest,
  GroundedRetrievalResult,
  KnowledgeRetrievalProgressEvent,
  KnowledgeScope,
  Unsubscribe,
} from '@/types/ipc'

export interface RunGroundedRetrievalOptions {
  profile?: unknown
  question: string
  history?: ChatMessage[]
  scope?: KnowledgeScope | null
  policy?: GroundedPolicy
  limits?: Record<string, unknown>
  signal?: AbortSignal | null
  onProgress?: ((payload: KnowledgeRetrievalProgressEvent) => void) | null
}

function createRequestId(): string {
  return `kr_${Date.now()}_${Math.random().toString(36).slice(2)}`
}

export function toPlainIpcData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function ensureApi(): ElectronAPI['knowledgeRetrieval'] {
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
}: RunGroundedRetrievalOptions): Promise<GroundedRetrievalResult> {
  const api = ensureApi()
  const requestId = createRequestId()
  const cleanups: Unsubscribe[] = []
  try {
    if (typeof onProgress === 'function' && typeof api.onProgress === 'function') {
      cleanups.push(api.onProgress((payload) => {
        if (payload?.requestId === requestId) onProgress(payload)
      }))
    }
    if (signal) {
      const abort = (): void => { void api.abort(requestId) }
      signal.addEventListener('abort', abort, { once: true })
      cleanups.push(() => signal.removeEventListener('abort', abort))
      if (signal.aborted) abort()
    }
    const request: GroundedRetrievalRequest = {
      requestId,
      profile,
      question,
      history,
      scope,
      policy,
      limits,
    }
    return await api.grounded(toPlainIpcData(request))
  } finally {
    cleanups.forEach((cleanup) => cleanup())
  }
}
