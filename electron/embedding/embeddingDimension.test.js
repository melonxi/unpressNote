const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  dimensionFromManifest,
  dimensionFromProfile,
  resolveEmbeddingDimension,
} = require('./embeddingDimension')
const { writeProfile } = require('./indexProfile')

test('dimensionFromManifest reads embed.dims', () => {
  assert.equal(dimensionFromManifest({ embed: { dims: 1024 } }), 1024)
  assert.equal(dimensionFromManifest({ embed: {} }), null)
})

test('resolveEmbeddingDimension prefers manifest over probe', async () => {
  let probes = 0
  const dim = await resolveEmbeddingDimension({
    embeddings: {
      async embedQuery() {
        probes += 1
        return new Array(32).fill(0)
      },
    },
    manifest: { embed: { dims: 1024 } },
  })
  assert.equal(dim, 1024)
  assert.equal(probes, 0)
})

test('resolveEmbeddingDimension falls back to profile then probe', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-dim-'))
  writeProfile(dir, {
    schemaVersion: 3,
    embeddingProvider: 'transformers.js',
    embeddingModel: 'bge-m3',
    embeddingDim: 768,
    embeddingDtype: 'q8',
    embeddingRevision: 'rev',
  })
  assert.equal(dimensionFromProfile(dir), 768)

  let probes = 0
  const fromProfile = await resolveEmbeddingDimension({
    embeddings: {
      async embedQuery() {
        probes += 1
        return new Array(16).fill(0)
      },
    },
    vectorStoreDirectory: dir,
    manifest: { embed: {} },
  })
  assert.equal(fromProfile, 768)
  assert.equal(probes, 0)

  const probed = await resolveEmbeddingDimension({
    embeddings: {
      async embedQuery() {
        probes += 1
        return new Array(16).fill(0.1)
      },
    },
    vectorStoreDirectory: path.join(dir, 'missing'),
    manifest: { embed: {} },
  })
  assert.equal(probed, 16)
  assert.equal(probes, 1)

  fs.rmSync(dir, { recursive: true, force: true })
})

test('forceProbe always embeds', async () => {
  let probes = 0
  const dim = await resolveEmbeddingDimension({
    forceProbe: true,
    embeddings: {
      async embedQuery() {
        probes += 1
        return new Array(8).fill(1)
      },
    },
    manifest: { embed: { dims: 1024 } },
  })
  assert.equal(dim, 8)
  assert.equal(probes, 1)
})
