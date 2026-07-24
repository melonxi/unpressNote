import { createQueryEmbeddingCache, type QueryEmbeddingCache } from './queryEmbeddingCache'

const DEFAULT_BATCH_SIZE = 16

interface RemoteEmbeddingConfig {
  baseURL?: string
  apiKey?: string
  model?: string
}

interface FetchResponse {
  ok: boolean
  status: number
  text(): Promise<string>
  json(): Promise<unknown>
}

interface FetchOptions {
  method: string
  headers: Record<string, string>
  body: string
}

type FetchImplementation = (input: string, init: FetchOptions) => Promise<FetchResponse>

interface RemoteEmbeddingDependencies {
  fetch?: FetchImplementation
  cache?: QueryEmbeddingCache
  batchSize?: number
}

interface RemoteEmbeddingResponse {
  data?: Array<{ embedding?: unknown }>
}

export interface RemoteEmbeddings {
  config: { interfaceType: 'remote'; model: string; baseURL: string }
  cache: QueryEmbeddingCache
  embedQuery(text: string): Promise<number[]>
  embedDocuments(texts: string[]): Promise<number[][]>
  getDiagnostics(): { cache: ReturnType<QueryEmbeddingCache['stats']> }
}

function normalizeText(text: unknown): string {
  return String(text).trim().replace(/\s+/g, ' ')
}

function cacheEnabled(): boolean {
  return process.env.EMBED_QUERY_CACHE_DISABLE !== '1'
}

function parseEmbeddingResponse(value: unknown): number[][] {
  const data = (value as RemoteEmbeddingResponse)?.data
  if (!Array.isArray(data)) throw new Error('remote embedding response is missing data')
  return data.map((item) => {
    if (!Array.isArray(item?.embedding) || !item.embedding.every((number) => typeof number === 'number')) {
      throw new Error('remote embedding response contains an invalid vector')
    }
    return item.embedding
  })
}

function createRemoteEmbeddings(config: RemoteEmbeddingConfig = {}, deps: RemoteEmbeddingDependencies = {}): RemoteEmbeddings {
  const { baseURL, apiKey, model } = config
  if (!baseURL || !apiKey || !model) {
    throw new Error('createRemoteEmbeddings requires baseURL, apiKey, and model')
  }
  const fetchImpl = deps.fetch ?? globalThis.fetch.bind(globalThis)
  const cache = deps.cache ?? createQueryEmbeddingCache({ maxEntries: 256 })
  const batchSize = Number(deps.batchSize) > 0 ? Number(deps.batchSize) : DEFAULT_BATCH_SIZE

  async function embedBatch(texts: string[]): Promise<number[][]> {
    const response = await fetchImpl(`${baseURL}/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, input: texts }),
    })
    if (!response.ok) {
      const body = await response.text().catch(() => '')
      throw new Error(`remote embedding request failed: HTTP ${response.status} ${body.slice(0, 300)}`)
    }
    return parseEmbeddingResponse(await response.json())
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
      if (!vector) throw new Error('remote embedding response returned no vector')
      if (cacheEnabled() && vector.length > 0) cache.set(key, vector.slice())
      return vector
    },
    async embedDocuments(texts) {
      if (!Array.isArray(texts)) throw new Error('embedDocuments expects an array of strings')
      const vectors: number[][] = []
      for (let index = 0; index < texts.length; index += batchSize) {
        vectors.push(...await embedBatch(texts.slice(index, index + batchSize)))
      }
      return vectors
    },
    getDiagnostics() {
      return { cache: cache.stats() }
    },
  }
}

export { createRemoteEmbeddings }
