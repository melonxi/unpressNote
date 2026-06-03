const EventEmitter = require('node:events')
const {
  normalizeRerankDevicePreference,
  normalizeRerankMaxLength,
  resolveRerankDevicePreference,
  resolveRerankMaxLength,
} = require('./devicePreference')

function createInferenceClient({
  modelManager,
  spawnWorker,
  manifest,
  devicePreference = resolveRerankDevicePreference(),
  rerankMaxLength,
}) {
  const emitter = new EventEmitter()
  const rerankDevice = normalizeRerankDevicePreference(devicePreference)
  const resolvedRerankMaxLength = normalizeRerankMaxLength(
    rerankMaxLength ?? resolveRerankMaxLength({ rerankDevice }),
  )
  let worker = null
  let initialized = false
  let shutdownFlag = false
  let nextId = 0
  const pending = new Map()
  let restartCount = 0
  const MAX_RESTART = 1

  const BATCH_WINDOW_MS = 5
  const MAX_BATCH_SIZE = 32
  const pendingBatch = []
  let batchTimer = null
  const batchStats = { batches: 0, callers: 0, texts: 0 }

  function attachWorker(w) {
    w.on('message', (msg) => {
      if (msg.requestId === '__ready__') return
      if (msg.type === 'progress') {
        emitter.emit('progress', msg.payload)
        return
      }
      const p = pending.get(msg.requestId)
      if (!p) return
      pending.delete(msg.requestId)
      if (msg.type === 'error') p.reject(new Error(msg.payload?.message || 'inference error'))
      else p.resolve(msg.payload)
    })
    w.on('exit', (code) => {
      if (shutdownFlag) return
      worker = null
      initialized = false
      const pendingList = [...pending.values()]
      pending.clear()
      const batchList = pendingBatch.splice(0, pendingBatch.length)
      if (batchTimer != null) { clearTimeout(batchTimer); batchTimer = null }
      restartCount += 1
      const reason = restartCount > MAX_RESTART
        ? new Error(`worker exited (code ${code}) after ${MAX_RESTART + 1} attempts`)
        : new Error(`worker exited (code ${code}), will respawn on next call`)
      for (const p of pendingList) p.reject(reason)
      for (const item of batchList) item.reject(reason)
    })
  }

  function postRequest(type, payload) {
    const requestId = type === 'init' ? `init-${++nextId}` : `r${++nextId}`
    return new Promise((resolve, reject) => {
      pending.set(requestId, { resolve, reject })
      worker.postMessage({ requestId, type, payload })
    })
  }

  async function ensureReady() {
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

  async function send(type, payload) {
    if (shutdownFlag) throw new Error('client already shutdown')
    if (restartCount > MAX_RESTART) throw new Error('worker failed permanently, no more restarts allowed')
    if (!worker || !initialized) {
      await ensureReady()
    }
    return postRequest(type, payload)
  }

  async function embed(texts) {
    if (shutdownFlag) throw new Error('client already shutdown')
    if (restartCount > MAX_RESTART) throw new Error('worker failed permanently, no more restarts allowed')
    if (process.env.INFERENCE_BATCH_DISABLE === '1') {
      if (!worker || !initialized) await ensureReady()
      return postRequest('embed', { texts })
    }
    if (!worker || !initialized) await ensureReady()
    return new Promise((resolve, reject) => {
      pendingBatch.push({ texts: [...texts], resolve, reject })
      const totalTexts = pendingBatch.reduce((sum, item) => sum + item.texts.length, 0)
      if (totalTexts >= MAX_BATCH_SIZE) {
        flushBatchNow()
      } else if (batchTimer == null) {
        batchTimer = setTimeout(flushBatchNow, BATCH_WINDOW_MS)
      }
    })
  }

  function flushBatchNow() {
    if (batchTimer != null) { clearTimeout(batchTimer); batchTimer = null }
    if (pendingBatch.length === 0) return
    const batch = pendingBatch.splice(0, pendingBatch.length)
    const allTexts = []
    const slices = []
    for (const item of batch) {
      slices.push({ start: allTexts.length, length: item.texts.length, resolve: item.resolve, reject: item.reject })
      allTexts.push(...item.texts)
    }
    batchStats.batches += 1
    batchStats.callers += batch.length
    batchStats.texts += allTexts.length
    postRequest('embed', { texts: allTexts }).then(
      (payload) => {
        for (const s of slices) {
          s.resolve({
            vectors: payload.vectors.slice(s.start, s.start + s.length),
            dim: payload.dim,
            ms: payload.ms,
            batched: batch.length > 1,
          })
        }
      },
      (err) => {
        for (const s of slices) s.reject(err)
      },
    )
  }

  async function rerank({ query, passages }) {
    return send('rerank', { query, passages })
  }

  async function shutdown() {
    shutdownFlag = true
    if (pendingBatch.length > 0) {
      flushBatchNow()
    }
    if (worker) {
      try {
        await postRequest('shutdown', {})
      } catch (_) {}
      try { await worker.terminate?.() } catch (_) {}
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
    on: (...a) => emitter.on(...a),
    off: (...a) => emitter.off(...a),
    _currentWorker: () => worker,
  }
}

let singleton = null
let injectedSingleton = null

function setInferenceClientSingleton(client) {
  injectedSingleton = client
  singleton = client
}

function getInferenceClient(deps) {
  if (singleton) return singleton
  if (injectedSingleton) {
    singleton = injectedSingleton
    return singleton
  }
  if (!deps) throw new Error('inferenceClient: no singleton, deps required on first call')
  singleton = createInferenceClient(deps)
  return singleton
}

function resetInferenceClientForTests() {
  singleton = null
  injectedSingleton = null
}

module.exports = {
  createInferenceClient,
  getInferenceClient,
  setInferenceClientSingleton,
  resetInferenceClientForTests,
}
