/**
 * Resolve embedding vector dimension without probing the model on every startup.
 * Order: explicit override → model manifest → index profile → probe embed (last resort).
 */

const modelManifest = require('../inference/modelManifest')
const { readProfile } = require('./indexProfile')

function dimensionFromManifest(manifest = modelManifest) {
  const dims = manifest?.embed?.dims
  if (Number.isInteger(dims) && dims > 0) return dims
  return null
}

function dimensionFromProfile(vectorStoreDirectory) {
  if (!vectorStoreDirectory) return null
  try {
    const profile = readProfile(vectorStoreDirectory)
    const dims = profile?.embeddingDim
    if (Number.isInteger(dims) && dims > 0) return dims
  } catch {
    // Corrupted/missing profile is fine; caller may probe.
  }
  return null
}

/**
 * @param {object} options
 * @param {{ embedQuery: (text: string) => Promise<number[]> }} [options.embeddings]
 * @param {string} [options.vectorStoreDirectory]
 * @param {boolean} [options.forceProbe]
 * @param {object} [options.manifest]
 * @returns {Promise<number>}
 */
async function resolveEmbeddingDimension({
  embeddings = null,
  vectorStoreDirectory = null,
  forceProbe = false,
  manifest = modelManifest,
} = {}) {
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

module.exports = {
  dimensionFromManifest,
  dimensionFromProfile,
  resolveEmbeddingDimension,
}
