import { parentPort } from 'node:worker_threads'
import { validateRequest, type InferenceRequest } from './inferenceProtocol'
import { normalizeRerankDevicePreference, normalizeRerankMaxLength } from './devicePreference'

interface ModelEntry {
  repo: string
  revision: string
  dtype?: string
}

interface RuntimeEnvironment {
  localModelPath?: string
  allowRemoteModels?: boolean
  allowLocalModels?: boolean
}

interface TensorLike {
  tolist?(): unknown
}

type EmbedPipeline = (texts: string[], options: { pooling: string; normalize: boolean }) => Promise<TensorLike | unknown>
type RerankTokenizer = (queries: string[], options: Record<string, unknown>) => unknown
type RerankModel = (inputs: unknown) => Promise<{ logits?: { data?: ArrayLike<number> } }>

interface TransformersRuntime {
  env: RuntimeEnvironment
  pipeline(task: string, repo: string, options: Record<string, unknown>): Promise<EmbedPipeline>
  AutoTokenizer: { from_pretrained(repo: string, options: Record<string, unknown>): Promise<RerankTokenizer> }
  AutoModelForSequenceClassification: { from_pretrained(repo: string, options: Record<string, unknown>): Promise<RerankModel> }
}

interface InitPayload {
  modelDir: string
  embedManifest: ModelEntry
  rerankManifest: ModelEntry
  devicePreference?: unknown
  rerankMaxLength?: unknown
}

interface EmbedPayload { texts: string[] }
interface RerankPayload { query: string; passages: string[] }
interface WarmupPayload { kind: 'embed' | 'rerank' }

type WorkerResult = { requestId: string; type: 'result'; payload: Record<string, unknown> }
type WorkerError = { requestId: string; type: 'error'; payload: { message: string } }
type WorkerResponse = WorkerResult | WorkerError

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function asModelEntry(value: unknown): ModelEntry {
  const record = asRecord(value)
  if (typeof record.repo !== 'string' || typeof record.revision !== 'string') {
    throw new Error('model manifest is invalid')
  }
  return { repo: record.repo, revision: record.revision, dtype: typeof record.dtype === 'string' ? record.dtype : undefined }
}

function createInferenceCore({ transformersLoader }: { transformersLoader(): Promise<TransformersRuntime> }): { handle(message: unknown): Promise<WorkerResponse> } {
  let initialized = false
  let env: RuntimeEnvironment | null = null
  let embedRepo: ModelEntry | null = null
  let rerankRepo: ModelEntry | null = null
  let embedPipe: EmbedPipeline | null = null
  let rerankTokenizer: RerankTokenizer | null = null
  let rerankModel: RerankModel | null = null
  let transformers: TransformersRuntime | null = null
  let rerankDevice = 'cpu'
  let rerankMaxLength: number | null = null

  async function ensureTransformers(): Promise<TransformersRuntime> {
    if (!transformers) {
      transformers = await transformersLoader()
      env = transformers.env
    }
    return transformers
  }

  async function loadEmbedPipe(): Promise<EmbedPipeline> {
    if (embedPipe) return embedPipe
    if (!embedRepo) throw new Error('embed model is not initialized')
    const runtime = await ensureTransformers()
    embedPipe = await runtime.pipeline('feature-extraction', embedRepo.repo, {
      dtype: embedRepo.dtype || 'q8',
      local_files_only: true,
      revision: embedRepo.revision,
    })
    return embedPipe
  }

  async function loadRerank(): Promise<{ tokenizer: RerankTokenizer; model: RerankModel }> {
    if (rerankTokenizer && rerankModel) return { tokenizer: rerankTokenizer, model: rerankModel }
    if (!rerankRepo) throw new Error('rerank model is not initialized')
    const runtime = await ensureTransformers()
    rerankTokenizer = await runtime.AutoTokenizer.from_pretrained(rerankRepo.repo, {
      local_files_only: true,
      revision: rerankRepo.revision,
    })
    rerankModel = await runtime.AutoModelForSequenceClassification.from_pretrained(rerankRepo.repo, {
      local_files_only: true,
      revision: rerankRepo.revision,
      dtype: rerankRepo.dtype || 'q8',
      device: rerankDevice,
    })
    return { tokenizer: rerankTokenizer, model: rerankModel }
  }

  const result = (requestId: string, payload: Record<string, unknown>): WorkerResult => ({ requestId, type: 'result', payload })
  const error = (requestId: string, message: string): WorkerError => ({ requestId, type: 'error', payload: { message } })

  async function handleInit(requestId: string, payload: InitPayload): Promise<WorkerResult> {
    await ensureTransformers()
    if (env) {
      env.localModelPath = payload.modelDir
      env.allowRemoteModels = false
      env.allowLocalModels = true
    }
    embedRepo = asModelEntry(payload.embedManifest)
    rerankRepo = asModelEntry(payload.rerankManifest)
    rerankDevice = normalizeRerankDevicePreference(payload.devicePreference)
    rerankMaxLength = normalizeRerankMaxLength(payload.rerankMaxLength)
    initialized = true
    return result(requestId, { ready: true, rerankDevice, rerankMaxLength })
  }

  async function handleEmbed(requestId: string, payload: EmbedPayload): Promise<WorkerResponse> {
    if (!initialized) return error(requestId, 'inference worker not initialized — call init first')
    const pipe = await loadEmbedPipe()
    const startedAt = Date.now()
    const output = await pipe(payload.texts, { pooling: 'mean', normalize: true })
    const list = typeof (output as TensorLike)?.tolist === 'function' ? (output as TensorLike).tolist?.() : output
    const vectors = Array.isArray((list as unknown[])[0]) ? list as number[][] : [list as number[]]
    return result(requestId, { vectors, dim: vectors[0]?.length || 0, ms: Date.now() - startedAt })
  }

  async function handleRerank(requestId: string, payload: RerankPayload): Promise<WorkerResponse> {
    if (!initialized) return error(requestId, 'inference worker not initialized — call init first')
    const { tokenizer, model } = await loadRerank()
    const startedAt = Date.now()
    const queries = new Array(payload.passages.length).fill(payload.query)
    const inputs = tokenizer(queries, {
      text_pair: payload.passages,
      padding: true,
      truncation: true,
      ...(rerankMaxLength ? { max_length: rerankMaxLength } : {}),
    })
    const raw = (await model(inputs))?.logits?.data
    const scores = raw ? Array.from(raw).slice(0, payload.passages.length) : []
    return result(requestId, { scores, ms: Date.now() - startedAt })
  }

  async function handleWarmup(requestId: string, payload: WarmupPayload): Promise<WorkerResponse> {
    if (!initialized) return error(requestId, 'inference worker not initialized — call init first')
    const startedAt = Date.now()
    if (payload.kind === 'embed') await loadEmbedPipe()
    else await loadRerank()
    return result(requestId, { ms: Date.now() - startedAt })
  }

  async function handle(message: unknown): Promise<WorkerResponse> {
    let request: InferenceRequest
    try {
      validateRequest(message)
      request = message
    } catch (caught) {
      const requestId = asRecord(message).requestId
      return error(typeof requestId === 'string' ? requestId : 'unknown', errorMessage(caught))
    }
    try {
      const payload = asRecord(request.payload)
      switch (request.type) {
        case 'init': return await handleInit(request.requestId, payload as unknown as InitPayload)
        case 'embed': return await handleEmbed(request.requestId, payload as unknown as EmbedPayload)
        case 'rerank': return await handleRerank(request.requestId, payload as unknown as RerankPayload)
        case 'warmup': return await handleWarmup(request.requestId, payload as unknown as WarmupPayload)
        case 'shutdown': return result(request.requestId, { bye: true })
      }
    } catch (caught) {
      return error(request.requestId, errorMessage(caught))
    }
  }

  return { handle }
}

if (require.main === module && parentPort) {
  const core = createInferenceCore({
    transformersLoader: () => import('@huggingface/transformers') as unknown as Promise<TransformersRuntime>,
  })
  parentPort.on('message', async (message) => {
    const response = await core.handle(message)
    parentPort?.postMessage(response)
    if (asRecord(message).type === 'shutdown') process.exit(0)
  })
  parentPort.postMessage({ requestId: '__ready__', type: 'progress', payload: { stage: 'worker-up' } })
}

export { createInferenceCore }
