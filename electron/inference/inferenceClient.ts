import { EventEmitter } from 'node:events'
import {
  normalizeRerankDevicePreference,
  normalizeRerankMaxLength,
  resolveRerankDevicePreference,
  resolveRerankMaxLength,
} from './devicePreference'

type RequestType = 'init' | 'embed' | 'rerank' | 'shutdown'

interface ManifestEntry {
  repo: string
  revision: string
  [field: string]: unknown
}

export interface InferenceManifest {
  embed: ManifestEntry
  rerank: ManifestEntry
}

interface ModelManagerLike {
  ensureReady(): Promise<void>
  rootDir(): string
}

interface WorkerMessage {
  requestId: string
  type: 'result' | 'error' | 'progress' | string
  payload?: unknown
}

interface WorkerLike {
  on(event: 'message', listener: (message: WorkerMessage) => void): unknown
  on(event: 'exit', listener: (code: number) => void): unknown
  postMessage(message: { requestId: string; type: RequestType; payload: Record<string, unknown> }): void
  terminate?(): Promise<unknown> | unknown
}

export interface EmbedResult {
  vectors: number[][]
  dim: number
  ms: number
  batched?: boolean
}

export interface RerankResult {
  scores: number[]
  ms: number
}

interface PendingRequest {
  resolve(value: unknown): void
  reject(error: Error): void
}

interface PendingBatch {
  texts: string[]
  resolve(value: EmbedResult): void
  reject(error: Error): void
}

interface InferenceClientOptions {
  modelManager: ModelManagerLike
  spawnWorker(): WorkerLike
  manifest: InferenceManifest
  devicePreference?: string
  rerankMaxLength?: unknown
}

export interface InferenceClient {
  ensureReady(): Promise<void>
  embed(texts: string[]): Promise<EmbedResult>
  rerank(options: { query: string; passages: string[] }): Promise<RerankResult>
  shutdown(): Promise<void>
  getDiagnostics(): {
    rerankDevice: string
    rerankMaxLength: number | null
    batch: { enabled: boolean; windowMs: number; maxSize: number; batches: number; callers: number; texts: number; pendingCallers: number }
  }
  on(event: string | symbol, listener: (...args: unknown[]) => void): EventEmitter
  off(event: string | symbol, listener: (...args: unknown[]) => void): EventEmitter
  _currentWorker(): WorkerLike | null
}

function errorFromPayload(payload: unknown): Error {
  const message = typeof payload === 'object' && payload !== null && typeof (payload as { message?: unknown }).message === 'string'
    ? (payload as { message: string }).message
    : 'inference error'
  return new Error(message)
}

function asEmbedResult(payload: unknown): EmbedResult {
  const record = payload as Partial<EmbedResult>
  if (!record || !Array.isArray(record.vectors)) throw new Error('inference embed response is missing vectors')
  return { vectors: record.vectors, dim: Number(record.dim) || 0, ms: Number(record.ms) || 0 }
}

function asRerankResult(payload: unknown): RerankResult {
  const record = payload as Partial<RerankResult>
  if (!record || !Array.isArray(record.scores)) throw new Error('inference rerank response is missing scores')
  return { scores: record.scores, ms: Number(record.ms) || 0 }
}

function createInferenceClient({
  modelManager,
  spawnWorker,
  manifest,
  devicePreference = resolveRerankDevicePreference(),
  rerankMaxLength,
}: InferenceClientOptions): InferenceClient {
  const emitter = new EventEmitter()
  const rerankDevice = normalizeRerankDevicePreference(devicePreference)
  const resolvedRerankMaxLength = normalizeRerankMaxLength(rerankMaxLength ?? resolveRerankMaxLength({ rerankDevice }))
  let worker: WorkerLike | null = null
  let initialized = false
  let shutdownFlag = false
  let nextId = 0
  const pending = new Map<string, PendingRequest>()
  let restartCount = 0
  const MAX_RESTART = 1
  const BATCH_WINDOW_MS = 5
  const MAX_BATCH_SIZE = 32
  const pendingBatch: PendingBatch[] = []
  let batchTimer: ReturnType<typeof setTimeout> | null = null
  const batchStats = { batches: 0, callers: 0, texts: 0 }

  function attachWorker(candidate: WorkerLike): void {
    candidate.on('message', (message) => {
      if (message.requestId === '__ready__') return
      if (message.type === 'progress') {
        emitter.emit('progress', message.payload)
        return
      }
      const request = pending.get(message.requestId)
      if (!request) return
      pending.delete(message.requestId)
      if (message.type === 'error') request.reject(errorFromPayload(message.payload))
      else request.resolve(message.payload)
    })
    candidate.on('exit', (code) => {
      if (shutdownFlag) return
      worker = null
      initialized = false
      const pendingRequests = [...pending.values()]
      pending.clear()
      const batchRequests = pendingBatch.splice(0, pendingBatch.length)
      if (batchTimer !== null) {
        clearTimeout(batchTimer)
        batchTimer = null
      }
      restartCount += 1
      const reason = restartCount > MAX_RESTART
        ? new Error(`worker exited (code ${code}) after ${MAX_RESTART + 1} attempts`)
        : new Error(`worker exited (code ${code}), will respawn on next call`)
      for (const request of pendingRequests) request.reject(reason)
      for (const item of batchRequests) item.reject(reason)
    })
  }

  function postRequest<T>(type: RequestType, payload: Record<string, unknown>): Promise<T> {
    const requestId = type === 'init' ? `init-${++nextId}` : `r${++nextId}`
    if (!worker) return Promise.reject(new Error('inference worker is not available'))
    return new Promise<T>((resolve, reject) => {
      pending.set(requestId, { resolve, reject })
      worker?.postMessage({ requestId, type, payload })
    })
  }

  async function ensureReady(): Promise<void> {
    if (shutdownFlag) throw new Error('client already shutdown')
    if (restartCount > MAX_RESTART) throw new Error('worker failed permanently, no more restarts allowed')
    await modelManager.ensureReady()
    if (worker && initialized) return
    if (!worker) {
      worker = spawnWorker()
      attachWorker(worker)
    }
    if (!initialized) {
      await postRequest('init', {
        modelDir: modelManager.rootDir(),
        embedManifest: manifest.embed,
        rerankManifest: manifest.rerank,
        devicePreference: rerankDevice,
        rerankMaxLength: resolvedRerankMaxLength || undefined,
      })
      initialized = true
    }
  }

  async function send<T>(type: RequestType, payload: Record<string, unknown>): Promise<T> {
    if (shutdownFlag) throw new Error('client already shutdown')
    if (restartCount > MAX_RESTART) throw new Error('worker failed permanently, no more restarts allowed')
    if (!worker || !initialized) await ensureReady()
    return postRequest<T>(type, payload)
  }

  function flushBatchNow(): void {
    if (batchTimer !== null) {
      clearTimeout(batchTimer)
      batchTimer = null
    }
    if (pendingBatch.length === 0) return
    const batch = pendingBatch.splice(0, pendingBatch.length)
    const allTexts: string[] = []
    const slices: Array<{ start: number; length: number; resolve: PendingBatch['resolve']; reject: PendingBatch['reject'] }> = []
    for (const item of batch) {
      slices.push({ start: allTexts.length, length: item.texts.length, resolve: item.resolve, reject: item.reject })
      allTexts.push(...item.texts)
    }
    batchStats.batches += 1
    batchStats.callers += batch.length
    batchStats.texts += allTexts.length
    postRequest<unknown>('embed', { texts: allTexts }).then(
      (payload) => {
        const embedded = asEmbedResult(payload)
        for (const slice of slices) {
          slice.resolve({
            vectors: embedded.vectors.slice(slice.start, slice.start + slice.length),
            dim: embedded.dim,
            ms: embedded.ms,
            batched: batch.length > 1,
          })
        }
      },
      (error: unknown) => {
        const normalized = error instanceof Error ? error : new Error(String(error))
        for (const slice of slices) slice.reject(normalized)
      },
    )
  }

  async function embed(texts: string[]): Promise<EmbedResult> {
    if (shutdownFlag) throw new Error('client already shutdown')
    if (restartCount > MAX_RESTART) throw new Error('worker failed permanently, no more restarts allowed')
    if (process.env.INFERENCE_BATCH_DISABLE === '1') {
      if (!worker || !initialized) await ensureReady()
      return asEmbedResult(await postRequest('embed', { texts }))
    }
    if (!worker || !initialized) await ensureReady()
    return new Promise<EmbedResult>((resolve, reject) => {
      pendingBatch.push({ texts: [...texts], resolve, reject })
      const totalTexts = pendingBatch.reduce((sum, item) => sum + item.texts.length, 0)
      if (totalTexts >= MAX_BATCH_SIZE) flushBatchNow()
      else if (batchTimer === null) batchTimer = setTimeout(flushBatchNow, BATCH_WINDOW_MS)
    })
  }

  async function rerank({ query, passages }: { query: string; passages: string[] }): Promise<RerankResult> {
    return asRerankResult(await send('rerank', { query, passages }))
  }

  async function shutdown(): Promise<void> {
    shutdownFlag = true
    if (pendingBatch.length > 0) flushBatchNow()
    if (worker) {
      try {
        await postRequest('shutdown', {})
      } catch {
        // A worker that has already died needs no further shutdown request.
      }
      try {
        await worker.terminate?.()
      } catch {
        // Termination is best effort.
      }
    }
    worker = null
  }

  return {
    ensureReady,
    embed,
    rerank,
    shutdown,
    getDiagnostics() {
      return {
        rerankDevice,
        rerankMaxLength: resolvedRerankMaxLength,
        batch: {
          enabled: process.env.INFERENCE_BATCH_DISABLE !== '1',
          windowMs: BATCH_WINDOW_MS,
          maxSize: MAX_BATCH_SIZE,
          batches: batchStats.batches,
          callers: batchStats.callers,
          texts: batchStats.texts,
          pendingCallers: pendingBatch.length,
        },
      }
    },
    on: (event, listener) => emitter.on(event, listener),
    off: (event, listener) => emitter.off(event, listener),
    _currentWorker: () => worker,
  }
}

let singleton: InferenceClient | null = null
let injectedSingleton: InferenceClient | null = null

function setInferenceClientSingleton(client: InferenceClient): void {
  injectedSingleton = client
  singleton = client
}

function getInferenceClient(deps?: InferenceClientOptions): InferenceClient {
  if (singleton) return singleton
  if (injectedSingleton) {
    singleton = injectedSingleton
    return singleton
  }
  if (!deps) throw new Error('inferenceClient: no singleton, deps required on first call')
  singleton = createInferenceClient(deps)
  return singleton
}

function resetInferenceClientForTests(): void {
  singleton = null
  injectedSingleton = null
}

export { createInferenceClient, getInferenceClient, setInferenceClientSingleton, resetInferenceClientForTests }
