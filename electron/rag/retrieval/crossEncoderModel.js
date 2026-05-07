const path = require('node:path')

const DEFAULT_MODEL_ID = 'Xenova/bge-reranker-base'

function resolveModelDir(app) {
  if (!app) return null
  return app.isPackaged
    ? path.join(process.resourcesPath, 'transformers')
    : path.join(__dirname, '..', '..', '..', 'resources', 'transformers')
}

async function defaultLoadPipeline({ modelId = DEFAULT_MODEL_ID, modelDir = null } = {}) {
  const transformers = await import('@xenova/transformers')
  const { pipeline, env } = transformers
  if (modelDir) {
    env.allowLocalModels = true
    env.localModelPath = modelDir
    env.cacheDir = modelDir
    env.allowRemoteModels = false
  }
  return pipeline('text-classification', modelId, { quantized: true })
}

function extractScore(output) {
  if (Array.isArray(output)) {
    if (output.length > 0 && typeof output[0]?.score === 'number') {
      return Number(output[0].score)
    }
    return 0
  }
  if (output && Array.isArray(output.data) && typeof output.data[0] === 'number') {
    return Number(output.data[0])
  }
  return 0
}

function createCrossEncoderScoreFn({ loadPipeline = defaultLoadPipeline, app = null } = {}) {
  let pipelinePromise = null

  async function getPipeline() {
    if (!pipelinePromise) {
      pipelinePromise = loadPipeline({ modelDir: resolveModelDir(app) })
    }
    return pipelinePromise
  }

  return async function scoreFn({ query, passage }) {
    const pipe = await getPipeline()
    const output = await pipe({ text: query, text_pair: passage })
    return extractScore(output)
  }
}

module.exports = {
  DEFAULT_MODEL_ID,
  createCrossEncoderScoreFn,
  resolveModelDir,
  extractScore,
}
