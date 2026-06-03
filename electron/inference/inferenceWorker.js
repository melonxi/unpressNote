const { validateRequest } = require('./inferenceProtocol')
const {
  normalizeRerankDevicePreference,
  normalizeRerankMaxLength,
} = require('./devicePreference')

function createInferenceCore({ transformersLoader }) {
  let initialized = false
  let env = null
  let embedRepo = null
  let rerankRepo = null
  let embedPipe = null
  let rerankTokenizer = null
  let rerankModel = null
  let transformers = null
  let rerankDevice = 'cpu'
  let rerankMaxLength = null

  async function ensureTransformers() {
    if (!transformers) {
      transformers = await transformersLoader()
      env = transformers.env
    }
    return transformers
  }

  async function loadEmbedPipe() {
    if (embedPipe) return embedPipe
    await ensureTransformers()
    embedPipe = await transformers.pipeline('feature-extraction', embedRepo.repo, {
      dtype: embedRepo.dtype || 'q8',
      local_files_only: true,
      revision: embedRepo.revision,
    })
    return embedPipe
  }

  async function loadRerank() {
    if (rerankTokenizer && rerankModel) return { tokenizer: rerankTokenizer, model: rerankModel }
    await ensureTransformers()
    rerankTokenizer = await transformers.AutoTokenizer.from_pretrained(rerankRepo.repo, {
      local_files_only: true,
      revision: rerankRepo.revision,
    })
    const modelOptions = {
      local_files_only: true,
      revision: rerankRepo.revision,
      dtype: rerankRepo.dtype || 'q8',
      device: rerankDevice,
    }
    rerankModel = await transformers.AutoModelForSequenceClassification.from_pretrained(rerankRepo.repo, modelOptions)
    return { tokenizer: rerankTokenizer, model: rerankModel }
  }

  function result(requestId, payload) {
    return { requestId, type: 'result', payload }
  }

  function err(requestId, message) {
    return { requestId, type: 'error', payload: { message } }
  }

  async function handleInit(requestId, payload) {
    await ensureTransformers()
    if (env) {
      env.localModelPath = payload.modelDir
      env.allowRemoteModels = false
      env.allowLocalModels = true
    }
    embedRepo = payload.embedManifest
    rerankRepo = payload.rerankManifest
    rerankDevice = normalizeRerankDevicePreference(payload.devicePreference)
    rerankMaxLength = normalizeRerankMaxLength(payload.rerankMaxLength)
    initialized = true
    return result(requestId, { ready: true, rerankDevice, rerankMaxLength })
  }

  async function handleEmbed(requestId, payload) {
    if (!initialized) return err(requestId, 'inference worker not initialized — call init first')
    const pipe = await loadEmbedPipe()
    const t0 = Date.now()
    const output = await pipe(payload.texts, { pooling: 'mean', normalize: true })
    const list = output.tolist ? output.tolist() : output
    const vectors = Array.isArray(list[0]) ? list : [list]
    return result(requestId, {
      vectors,
      dim: vectors[0]?.length || 0,
      ms: Date.now() - t0,
    })
  }

  async function handleRerank(requestId, payload) {
    if (!initialized) return err(requestId, 'inference worker not initialized — call init first')
    const { tokenizer, model } = await loadRerank()
    const t0 = Date.now()
    const queries = new Array(payload.passages.length).fill(payload.query)
    const inputs = tokenizer(queries, {
      text_pair: payload.passages,
      padding: true,
      truncation: true,
      ...(rerankMaxLength ? { max_length: rerankMaxLength } : {}),
    })
    const output = await model(inputs)
    const raw = output?.logits?.data
    const scores = raw ? Array.from(raw).slice(0, payload.passages.length) : []
    return result(requestId, { scores, ms: Date.now() - t0 })
  }

  async function handleWarmup(requestId, payload) {
    if (!initialized) return err(requestId, 'inference worker not initialized — call init first')
    const t0 = Date.now()
    if (payload.kind === 'embed') await loadEmbedPipe()
    else if (payload.kind === 'rerank') await loadRerank()
    return result(requestId, { ms: Date.now() - t0 })
  }

  async function handle(message) {
    try {
      validateRequest(message)
    } catch (e) {
      return err(message?.requestId || 'unknown', e.message)
    }
    try {
      switch (message.type) {
        case 'init': return await handleInit(message.requestId, message.payload)
        case 'embed': return await handleEmbed(message.requestId, message.payload)
        case 'rerank': return await handleRerank(message.requestId, message.payload)
        case 'warmup': return await handleWarmup(message.requestId, message.payload)
        case 'shutdown': return result(message.requestId, { bye: true })
      }
    } catch (e) {
      return err(message.requestId, e.message)
    }
  }

  return { handle }
}

// worker_thread entry
if (require.main === module) {
  const { parentPort } = require('node:worker_threads')
  const core = createInferenceCore({
    transformersLoader: () => import('@huggingface/transformers'),
  })
  parentPort.on('message', async (msg) => {
    const res = await core.handle(msg)
    parentPort.postMessage(res)
    if (msg.type === 'shutdown') process.exit(0)
  })
  parentPort.postMessage({ requestId: '__ready__', type: 'progress', payload: { stage: 'worker-up' } })
}

module.exports = { createInferenceCore }
