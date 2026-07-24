import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { TransformersEmbeddings } from '../electron/embedding/transformersEmbeddings'
import type { InferenceClient, InferenceManifest } from '../electron/inference/inferenceClient'
import type { ModelManager, ModelManifest } from '../electron/inference/modelManager'

interface EvaluationModelManifest extends ModelManifest {
  embed: ModelManifest['embed'] & { dtype?: string }
  rerank: ModelManifest['rerank'] & { dtype?: string }
}

type CompiledEvalRuntime = {
  modelManifest: EvaluationModelManifest
  createModelManager: typeof import('../electron/inference/modelManager').createModelManager
  createInferenceClient: typeof import('../electron/inference/inferenceClient').createInferenceClient
  setInferenceClientSingleton: typeof import('../electron/inference/inferenceClient').setInferenceClientSingleton
  resetInferenceClientForTests: typeof import('../electron/inference/inferenceClient').resetInferenceClientForTests
  createTransformersEmbeddings: typeof import('../electron/embedding/transformersEmbeddings').createTransformersEmbeddings
}

export interface EvalInferenceResources {
  client: InferenceClient
  embeddings: TransformersEmbeddings
  manifest: ModelManifest
  userDataDir: string
  shutdown(): Promise<void>
}

/**
 * Model-backed evaluation starts a worker thread, so it must use the compiled
 * Electron runtime rather than attempting to run a TypeScript worker directly.
 */
export function resolveCompiledElectronDirectory(projectRoot = path.resolve(__dirname, '..')): string {
  const electronDirectory = path.join(projectRoot, 'dist_electron', 'electron')
  const workerPath = path.join(electronDirectory, 'inference', 'inferenceWorker.js')
  if (!fs.existsSync(workerPath)) {
    throw new Error(`Compiled Electron runtime is missing at ${workerPath}. Run "npm run build:electron" before model-backed evaluations.`)
  }
  return electronDirectory
}

function loadCompiledEvalRuntime(electronDirectory: string): CompiledEvalRuntime {
  const inferenceDirectory = path.join(electronDirectory, 'inference')
  return {
    modelManifest: require(path.join(inferenceDirectory, 'modelManifest')) as EvaluationModelManifest,
    createModelManager: require(path.join(inferenceDirectory, 'modelManager')).createModelManager,
    createInferenceClient: require(path.join(inferenceDirectory, 'inferenceClient')).createInferenceClient,
    setInferenceClientSingleton: require(path.join(inferenceDirectory, 'inferenceClient')).setInferenceClientSingleton,
    resetInferenceClientForTests: require(path.join(inferenceDirectory, 'inferenceClient')).resetInferenceClientForTests,
    createTransformersEmbeddings: require(path.join(electronDirectory, 'embedding', 'transformersEmbeddings')).createTransformersEmbeddings,
  }
}

/**
 * Resolve the Electron userData dir used by the app's installed build.
 * Override with EVAL_USER_DATA_DIR for CI / custom installs.
 */
export function resolveUserDataDir(): string {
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
 * Caller must invoke shutdown() before exit.
 */
export async function setupEvalInferenceClient(): Promise<EvalInferenceResources> {
  const electronDirectory = resolveCompiledElectronDirectory()
  const runtime = loadCompiledEvalRuntime(electronDirectory)
  const userDataDir = resolveUserDataDir()
  runtime.resetInferenceClientForTests()

  const modelManager: ModelManager = runtime.createModelManager({
    userDataDir,
    manifest: runtime.modelManifest,
    mirror: process.env.HF_MIRROR || 'hf-mirror.com',
    fetch: globalThis.fetch,
  })
  const client = runtime.createInferenceClient({
    modelManager,
    spawnWorker: () => new Worker(path.join(electronDirectory, 'inference', 'inferenceWorker.js')),
    // inferenceClient only requires the repo/revision subset; the model
    // manifest includes additional files and byte-count metadata.
    manifest: runtime.modelManifest as unknown as InferenceManifest,
  })
  runtime.setInferenceClientSingleton(client)
  await client.ensureReady()

  const embeddings = runtime.createTransformersEmbeddings({
    interfaceType: 'transformers',
    model: 'bge-m3',
    dtype: runtime.modelManifest.embed.dtype,
    revision: runtime.modelManifest.embed.revision,
  })

  return {
    client,
    embeddings,
    manifest: runtime.modelManifest,
    userDataDir,
    async shutdown(): Promise<void> {
      try {
        await client.shutdown()
      } catch {
        // Shutdown is best-effort for command-line evaluation processes.
      }
    },
  }
}
