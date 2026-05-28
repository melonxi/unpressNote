const { createQueryEmbeddingCache } = require('./queryEmbeddingCache')

const DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG = {
  interfaceType: 'transformers',
  model: 'bge-m3',
  dtype: 'q8',
}

function normalizeTransformersEmbeddingConfig(config = null) {
  if (!config) return { ...DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG, revision: 'unknown' }
  if (config.interfaceType && config.interfaceType !== 'transformers' && config.interfaceType !== 'ollama') {
    throw new Error(`Unsupported embedding interfaceType: ${config.interfaceType}`)
  }
  const model = config.model || config.ollama?.model || DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG.model
  const dtype = config.dtype || DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG.dtype
  const revision = typeof config.revision === 'string' && config.revision.length > 0
    ? config.revision
    : 'unknown'
  return { interfaceType: 'transformers', model, dtype, revision }
}

function normalizeText(text) {
  return String(text).trim().replace(/\s+/g, ' ')
}

function createTransformersEmbeddings(config = null, deps = {}) {
  const normalized = normalizeTransformersEmbeddingConfig(config)
  const client = deps.inferenceClient || require('../inference/inferenceClient').getInferenceClient()
  const cache = deps.cache || createQueryEmbeddingCache({ maxEntries: 256 })

  function cacheEnabled() {
    return process.env.EMBED_QUERY_CACHE_DISABLE !== '1'
  }

  return {
    config: normalized,
    cache,
    async embedQuery(text) {
      const key = `${normalized.revision}::${normalizeText(text)}`
      if (cacheEnabled()) {
        const cached = cache.get(key)
        if (cached) return cached.slice()
      }
      const { vectors } = await client.embed([text])
      const vector = vectors[0]
      if (cacheEnabled() && Array.isArray(vector) && vector.length > 0) {
        cache.set(key, vector.slice())
      }
      return vector
    },
    async embedDocuments(texts) {
      if (!Array.isArray(texts)) throw new Error('embedDocuments expects an array of strings')
      const { vectors } = await client.embed(texts)
      return vectors
    },
    getDiagnostics() {
      return { cache: cache.stats() }
    },
  }
}

module.exports = {
  DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG,
  createTransformersEmbeddings,
  normalizeTransformersEmbeddingConfig,
}
