const { createQueryEmbeddingCache } = require('./queryEmbeddingCache')

const DEFAULT_BATCH_SIZE = 16

function normalizeText(text) {
  return String(text).trim().replace(/\s+/g, ' ')
}

function cacheEnabled() {
  return process.env.EMBED_QUERY_CACHE_DISABLE !== '1'
}

// Eval-only OpenAI-compatible remote embedding provider. Not wired into the
// default app path; only used when explicitly selected via env (see
// RagVector.createEmbeddings). Notes are sent to a third-party API — opt-in only.
function createRemoteEmbeddings(config = {}, deps = {}) {
  const { baseURL, apiKey, model } = config
  if (!baseURL || !apiKey || !model) {
    throw new Error('createRemoteEmbeddings requires baseURL, apiKey, and model')
  }
  const fetchImpl = deps.fetch || globalThis.fetch
  const cache = deps.cache || createQueryEmbeddingCache({ maxEntries: 256 })
  const batchSize = Number(deps.batchSize) > 0 ? Number(deps.batchSize) : DEFAULT_BATCH_SIZE

  async function embedBatch(texts) {
    const res = await fetchImpl(`${baseURL}/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, input: texts }),
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(`remote embedding request failed: HTTP ${res.status} ${body.slice(0, 300)}`)
    }
    const json = await res.json()
    return json.data.map((item) => item.embedding)
  }

  return {
    config: { interfaceType: 'remote', model, baseURL },
    cache,
    async embedQuery(text) {
      const key = `remote::${model}::${normalizeText(text)}`
      if (cacheEnabled()) {
        const cached = cache.get(key)
        if (cached) return cached.slice()
      }
      const [vector] = await embedBatch([text])
      if (cacheEnabled() && Array.isArray(vector) && vector.length > 0) {
        cache.set(key, vector.slice())
      }
      return vector
    },
    async embedDocuments(texts) {
      if (!Array.isArray(texts)) throw new Error('embedDocuments expects an array of strings')
      const vectors = []
      for (let i = 0; i < texts.length; i += batchSize) {
        const batch = texts.slice(i, i + batchSize)
        const batchVectors = await embedBatch(batch)
        vectors.push(...batchVectors)
      }
      return vectors
    },
    getDiagnostics() {
      return { cache: cache.stats() }
    },
  }
}

module.exports = { createRemoteEmbeddings }
