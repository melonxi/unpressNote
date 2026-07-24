/** Resolve embedding vector dimensions without probing on every startup. */
import modelManifest = require('../inference/modelManifest')
import { readProfile } from './indexProfile'

interface EmbeddingManifest {
  embed?: { dims?: unknown }
}

interface QueryEmbedder {
  embedQuery(text: string): Promise<number[]>
}

function dimensionFromManifest(manifest: EmbeddingManifest = modelManifest as EmbeddingManifest): number | null {
  const dims = manifest?.embed?.dims
  return Number.isInteger(dims) && (dims as number) > 0 ? dims as number : null
}

function dimensionFromProfile(vectorStoreDirectory?: string | null): number | null {
  if (!vectorStoreDirectory) return null
  try {
    const dims = readProfile(vectorStoreDirectory)?.embeddingDim
    return Number.isInteger(dims) && (dims as number) > 0 ? dims as number : null
  } catch {
    return null
  }
}

async function resolveEmbeddingDimension({
  embeddings = null,
  vectorStoreDirectory = null,
  forceProbe = false,
  manifest = modelManifest as EmbeddingManifest,
}: {
  embeddings?: QueryEmbedder | null
  vectorStoreDirectory?: string | null
  forceProbe?: boolean
  manifest?: EmbeddingManifest
} = {}): Promise<number> {
  if (!forceProbe) {
    const fromManifest = dimensionFromManifest(manifest)
    if (fromManifest) return fromManifest
    const fromProfile = dimensionFromProfile(vectorStoreDirectory)
    if (fromProfile) return fromProfile
  }
  if (!embeddings || typeof embeddings.embedQuery !== 'function') {
    throw new Error('resolveEmbeddingDimension requires embeddings.embedQuery when probing')
  }
  const testEmbedding = await embeddings.embedQuery('测试文本')
  if (!Array.isArray(testEmbedding) || testEmbedding.length === 0) {
    throw new Error('probe embed returned empty vector')
  }
  return testEmbedding.length
}

export { dimensionFromManifest, dimensionFromProfile, resolveEmbeddingDimension }
