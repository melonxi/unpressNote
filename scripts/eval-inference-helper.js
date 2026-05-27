const path = require('node:path')
const os = require('node:os')
const { Worker } = require('node:worker_threads')
const modelManifest = require('../electron/inference/modelManifest')
const { createModelManager } = require('../electron/inference/modelManager')
const {
  createInferenceClient,
  setInferenceClientSingleton,
  resetInferenceClientForTests,
} = require('../electron/inference/inferenceClient')
const { createTransformersEmbeddings } = require('../electron/embedding/transformersEmbeddings')

/**
 * Resolve the Electron userData dir used by the app's installed build.
 * Override with EVAL_USER_DATA_DIR for CI / custom installs.
 * Default falls back to a per-platform path matching electron-builder's
 * default productName "unpressnote".
 */
function resolveUserDataDir() {
  if (process.env.EVAL_USER_DATA_DIR) return process.env.EVAL_USER_DATA_DIR
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'unpressnote')
  }
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'unpressnote')
  }
  return path.join(os.homedir(), '.config', 'unpressnote')
}

/**
 * Bring up a real inference client (worker + ONNX model) for eval scripts.
 * Returns { client, embeddings, manifest, userDataDir, shutdown }.
 * Caller must invoke shutdown() before exit.
 */
async function setupEvalInferenceClient() {
  const userDataDir = resolveUserDataDir()
  resetInferenceClientForTests() // ensure fresh singleton per script run

  const mm = createModelManager({
    userDataDir,
    manifest: modelManifest,
    mirror: process.env.HF_MIRROR || 'hf-mirror.com',
    fetch: globalThis.fetch,
  })

  const client = createInferenceClient({
    modelManager: mm,
    spawnWorker: () => new Worker(path.join(__dirname, '..', 'electron', 'inference', 'inferenceWorker.js')),
    manifest: modelManifest,
  })
  setInferenceClientSingleton(client)

  await client.ensureReady()

  const embeddings = createTransformersEmbeddings({
    interfaceType: 'transformers',
    model: 'bge-m3',
    dtype: modelManifest.embed.dtype,
    revision: modelManifest.embed.revision,
  })

  async function shutdown() {
    try { await client.shutdown() } catch (_) {}
  }

  return { client, embeddings, manifest: modelManifest, userDataDir, shutdown }
}

module.exports = { setupEvalInferenceClient, resolveUserDataDir }
