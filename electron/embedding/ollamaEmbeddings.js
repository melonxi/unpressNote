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

function formatInputCount(count) {
  return `${count} ${count === 1 ? 'input' : 'inputs'}`
}

function formatRequestContext(config, inputCount) {
  return `model ${config.model} at ${config.baseUrl} for ${formatInputCount(inputCount)}`
}

function isValidVector(vector) {
  return Array.isArray(vector) && vector.every((value) => (
    typeof value === 'number' && Number.isFinite(value)
  ))
}

function parseEmbeddingResponse(data) {
  let vectors

  if (Array.isArray(data.embeddings)) {
    vectors = data.embeddings
  } else if (Array.isArray(data.embedding)) {
    vectors = [data.embedding]
  } else {
    throw new Error('Ollama embedding response did not include embeddings')
  }

  if (!vectors.every(isValidVector)) {
    throw new Error('Ollama embedding response included an invalid vector; vectors must be arrays of finite numbers')
  }

  return vectors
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
    const requestContext = formatRequestContext(normalized, inputs.length)
    let response

    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: normalized.model,
          input: Array.isArray(input) ? inputs : input,
        }),
      })
    } catch (error) {
      throw new Error(`Ollama embedding request failed for ${requestContext}: ${error.message}`)
    }

    if (!response.ok) {
      const body = await response.text().catch(() => '')
      throw new Error(
        `Ollama embedding request failed for ${requestContext}: ${response.status} ${body}`.trim(),
      )
    }

    let data
    try {
      data = await response.json()
    } catch (error) {
      throw new Error(`Ollama embedding response parse failed for ${requestContext}: ${error.message}`)
    }

    const vectors = parseEmbeddingResponse(data)

    if (vectors.length !== inputs.length) {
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
