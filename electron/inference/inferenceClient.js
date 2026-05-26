const EventEmitter = require('node:events')

function createInferenceClient({ modelManager, spawnWorker, manifest }) {
  const emitter = new EventEmitter()
  let worker = null
  let initialized = false
  let shutdownFlag = false
  let nextId = 0
  const pending = new Map()
  let restartCount = 0
  const MAX_RESTART = 1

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
      restartCount += 1
      if (restartCount > MAX_RESTART) {
        for (const p of pendingList) p.reject(new Error(`worker exited (code ${code}) after ${MAX_RESTART + 1} attempts`))
      } else {
        for (const p of pendingList) p.reject(new Error(`worker exited (code ${code}), will respawn on next call`))
      }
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
    return send('embed', { texts })
  }

  async function rerank({ query, passages }) {
    return send('rerank', { query, passages })
  }

  async function shutdown() {
    shutdownFlag = true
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
