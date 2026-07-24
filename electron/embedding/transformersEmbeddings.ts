import { createQueryEmbeddingCache, type QueryEmbeddingCache } from './queryEmbeddingCache'

export const DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG = {
  interfaceType: 'transformers',
  model: 'bge-m3',
  dtype: 'q8',
} as const

export interface TransformersEmbeddingConfig {
  interfaceType?: 'transformers' | 'ollama' | string
  model?: string
  dtype?: string
  revision?: string
  ollama?: { model?: string }
}

export interface NormalizedTransformersEmbeddingConfig {
  interfaceType: 'transformers'
  model: string
  dtype: string
  revision: string
}

interface InferenceClient {
  embed(texts: string[]): Promise<{ vectors: number[][] }>
}

interface TransformersEmbeddingDependencies {
  inferenceClient?: InferenceClient
  cache?: QueryEmbeddingCache
}

export interface TransformersEmbeddings {
  config: NormalizedTransformersEmbeddingConfig
  cache: QueryEmbeddingCache
  embedQuery(text: string): Promise<number[]>
  embedDocuments(texts: string[]): Promise<number[][]>
  getDiagnostics(): { cache: ReturnType<QueryEmbeddingCache['stats']> }
}

function normalizeTransformersEmbeddingConfig(config: TransformersEmbeddingConfig | null = null): NormalizedTransformersEmbeddingConfig {
  if (!config) return { ...DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG, revision: 'unknown' }
  if (config.interfaceType && config.interfaceType !== 'transformers' && config.interfaceType !== 'ollama') {
    throw new Error(`Unsupported embedding interfaceType: ${config.interfaceType}`)
  }
  const model = config.model || config.ollama?.model || DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG.model
  const dtype = config.dtype || DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG.dtype
  const revision = typeof config.revision === 'string' && config.revision.length > 0 ? config.revision : 'unknown'
  return { interfaceType: 'transformers', model, dtype, revision }
}

function normalizeText(text: unknown): string {
  return String(text).trim().replace(/\s+/g, ' ')
}

function createTransformersEmbeddings(
  config: TransformersEmbeddingConfig | null = null,
  deps: TransformersEmbeddingDependencies = {},
): TransformersEmbeddings {
  const normalized = normalizeTransformersEmbeddingConfig(config)
  const client = deps.inferenceClient ?? (require('../inference/inferenceClient').getInferenceClient() as InferenceClient)
  const cache = deps.cache ?? createQueryEmbeddingCache({ maxEntries: 256 })
  const cacheEnabled = (): boolean => process.env.EMBED_QUERY_CACHE_DISABLE !== '1'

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
      if (!vector) throw new Error('inference embedding response returned no vector')
      if (cacheEnabled() && vector.length > 0) cache.set(key, vector.slice())
      return vector
    },
    async embedDocuments(texts) {
      if (!Array.isArray(texts)) throw new Error('embedDocuments expects an array of strings')
      return (await client.embed(texts)).vectors
    },
    getDiagnostics() {
      return { cache: cache.stats() }
    },
  }
}

export { createTransformersEmbeddings, normalizeTransformersEmbeddingConfig }
