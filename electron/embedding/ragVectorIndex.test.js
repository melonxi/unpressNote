const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { readProfile, writeProfile } = require('./indexProfile')
const {
  REQUIRED_RAG_METADATA_COLUMNS,
  createRagIndexProfile,
  ensureRagIndexProfile,
  mapRagSearchResultItem,
  normalizeHeadingPath,
} = require('./ragVectorIndex')

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-rag-vector-index-'))
}

function removeTempDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true })
}

function stubTable(fields) {
  return { schema: async () => ({ fields }) }
}

function fullRagSchemaFields(vectorDimension = 1024) {
  return [
    { name: 'vector', type: { listSize: vectorDimension } },
    { name: 'text' },
    { name: 'noteid' },
    { name: 'source' },
    { name: 'timestamp' },
    { name: 'chunkindex' },
    ...REQUIRED_RAG_METADATA_COLUMNS.map((name) => ({ name })),
  ]
}

function makeProfile(overrides = {}) {
  return Object.assign({
    schemaVersion: 3,
    embeddingProvider: 'transformers.js',
    embeddingModel: 'bge-m3',
    embeddingDim: 1024,
    embeddingDtype: 'q8',
    embeddingRevision: '4de13258303883538bd53b696b452bf8099f0858',
    createdAt: '2026-05-06T12:00:00.000Z',
    updatedAt: '2026-05-06T12:00:00.000Z',
    migrationVerifiedOnce: false,
  }, overrides)
}

test('ragVectorIndex createRagIndexProfile writes transformers.js provider with dtype/revision', () => {
  assert.deepEqual(
    createRagIndexProfile(
      { interfaceType: 'transformers', model: 'bge-m3', dtype: 'q8', revision: '4de13258303883538bd53b696b452bf8099f0858' },
      1024,
      '2026-05-06T12:00:00.000Z',
    ),
    makeProfile(),
  )
})

test('ragVectorIndex ensureRagIndexProfile self-heals missing sidecar for an existing valid table', async () => {
  const dir = makeTempDir()
  const warnings = []

  try {
    await ensureRagIndexProfile({
      table: stubTable(fullRagSchemaFields()),
      vectorStoreDirectory: dir,
      embeddingConfig: { interfaceType: 'transformers', model: 'bge-m3', dtype: 'q8', revision: '4de13258303883538bd53b696b452bf8099f0858' },
      embeddingDimension: 1024,
      timestamp: '2026-05-06T12:00:00.000Z',
      logger: { warn: (message) => warnings.push(message) },
    })

    assert.deepEqual(readProfile(dir), makeProfile())
    assert.equal(warnings.length, 1)
    assert.match(warnings[0], /Created missing rag_vectors index profile/)
    assert.match(warnings[0], /If the embedding model was changed recently/)
  } finally {
    removeTempDir(dir)
  }
})

test('ragVectorIndex ensureRagIndexProfile rejects existing table profile mismatch', async () => {
  const dir = makeTempDir()

  try {
    writeProfile(dir, makeProfile({ embeddingModel: 'other-1024-dim-model' }))

    await assert.rejects(
      () => ensureRagIndexProfile({
        table: stubTable(fullRagSchemaFields()),
        vectorStoreDirectory: dir,
        embeddingConfig: { interfaceType: 'transformers', model: 'bge-m3', dtype: 'q8', revision: '4de13258303883538bd53b696b452bf8099f0858' },
        embeddingDimension: 1024,
        timestamp: '2026-05-06T12:00:00.000Z',
      }),
      (error) => {
        assert.match(error.message, /embeddingModel: stored "other-1024-dim-model", current "bge-m3"/)
        assert.match(error.message, /Delete the directory below/)
        assert.match(error.message, new RegExp(dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
        return true
      },
    )
  } finally {
    removeTempDir(dir)
  }
})

test('ragVectorIndex normalizeHeadingPath converts Arrow-vector-like iterables to arrays', () => {
  const arrowLike = new Set(['Chapter 1', 'Section 2'])

  assert.deepEqual(normalizeHeadingPath(arrowLike), ['Chapter 1', 'Section 2'])
})

test('ragVectorIndex normalizeHeadingPath returns empty array for nullish values', () => {
  assert.deepEqual(normalizeHeadingPath(null), [])
  assert.deepEqual(normalizeHeadingPath(undefined), [])
})

test('ragVectorIndex mapRagSearchResultItem returns renderer-facing metadata and distance tuple', () => {
  const item = {
    text: 'Chunk text',
    noteid: 'note-1',
    source: 'Daily Note',
    timestamp: 1777777777,
    chunkindex: 3,
    chunkid: 'note-1:3',
    headingpath: new Set(['Daily Note', 'Tasks']),
    blocktype: 'paragraph',
    tokenestimate: 42,
    contenthash: 'abc123',
    _distance: 0.125,
  }

  assert.deepEqual(mapRagSearchResultItem(item), [
    {
      pageContent: 'Chunk text',
      metadata: {
        noteId: 'note-1',
        source: 'Daily Note',
        timestamp: 1777777777,
        chunkIndex: 3,
        chunkId: 'note-1:3',
        headingPath: ['Daily Note', 'Tasks'],
        blockType: 'paragraph',
        tokenEstimate: 42,
        contentHash: 'abc123',
      },
    },
    0.125,
  ])
})
