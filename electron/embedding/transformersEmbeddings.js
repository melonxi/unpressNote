const DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG = {
  interfaceType: 'transformers',
  model: 'bge-m3',
  dtype: 'q8',
}

function normalizeTransformersEmbeddingConfig(config = null) {
  if (!config) return { ...DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG }
  if (config.interfaceType && config.interfaceType !== 'transformers' && config.interfaceType !== 'ollama') {
    throw new Error(`Unsupported embedding interfaceType: ${config.interfaceType}`)
  }
  const model = config.model || config.ollama?.model || DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG.model
  const dtype = config.dtype || DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG.dtype
  return { interfaceType: 'transformers', model, dtype }
}

function createTransformersEmbeddings(config = null, deps = {}) {
  const normalized = normalizeTransformersEmbeddingConfig(config)
  const client = deps.inferenceClient || require('../inference/inferenceClient').getInferenceClient()

  return {
    config: normalized,
    async embedQuery(text) {
      const { vectors } = await client.embed([text])
      return vectors[0]
    },
    async embedDocuments(texts) {
      if (!Array.isArray(texts)) throw new Error('embedDocuments expects an array of strings')
      const { vectors } = await client.embed(texts)
      return vectors
    },
  }
}

module.exports = {
  DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG,
  createTransformersEmbeddings,
  normalizeTransformersEmbeddingConfig,
}
