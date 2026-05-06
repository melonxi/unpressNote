const DEFAULT_OLLAMA_EMBEDDING_CONFIG = {
  interfaceType: 'ollama',
  model: 'bge-m3',
  baseUrl: 'http://localhost:11434',
}

function trimTrailingSlash(value) {
  return value.replace(/\/+$/, '')
}

function normalizeOllamaEmbeddingConfig(config = null) {
  if (config?.interfaceType && config.interfaceType !== 'ollama') {
    throw new Error('Only Ollama embeddings are supported for RAG indexing')
  }

  const nested = config?.ollama || {}
  const model = config?.model || nested.model || DEFAULT_OLLAMA_EMBEDDING_CONFIG.model
  const baseUrl = config?.baseUrl || nested.baseUrl || DEFAULT_OLLAMA_EMBEDDING_CONFIG.baseUrl

  return {
    interfaceType: 'ollama',
    model,
    baseUrl,
  }
}

function parseEmbeddingResponse(data) {
  if (Array.isArray(data.embeddings)) {
    return data.embeddings
  }

  if (Array.isArray(data.embedding)) {
    return [data.embedding]
  }

  throw new Error('Ollama embedding response did not include embeddings')
}

function createOllamaEmbeddings(config = null, dependencies = {}) {
  const normalized = normalizeOllamaEmbeddingConfig(config)
  const fetchImpl = dependencies.fetch || globalThis.fetch

  if (!fetchImpl) {
    throw new Error('Global fetch is unavailable for Ollama embeddings')
  }

  async function embed(input) {
    const inputs = Array.isArray(input) ? input : [input]
    const url = `${trimTrailingSlash(normalized.baseUrl)}/api/embed`
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: normalized.model,
        input: Array.isArray(input) ? inputs : input,
      }),
    })

    if (!response.ok) {
      const body = await response.text().catch(() => '')
      throw new Error(
        `Ollama embedding request failed for model ${normalized.model} at ${normalized.baseUrl}: ${response.status} ${body}`.trim(),
      )
    }

    const data = await response.json()
    const vectors = parseEmbeddingResponse(data)

    if (vectors.length < inputs.length) {
      throw new Error(`Ollama returned ${vectors.length} embeddings for ${inputs.length} inputs`)
    }

    return vectors
  }

  return {
    config: normalized,
    async embedQuery(text) {
      const vectors = await embed(text)
      return vectors[0]
    },
    async embedDocuments(texts) {
      if (!Array.isArray(texts)) {
        throw new Error('embedDocuments expects an array of strings')
      }

      return embed(texts)
    },
  }
}

module.exports = {
  DEFAULT_OLLAMA_EMBEDDING_CONFIG,
  createOllamaEmbeddings,
  normalizeOllamaEmbeddingConfig,
}
