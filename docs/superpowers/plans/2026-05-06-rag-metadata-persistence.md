# RAG Metadata Persistence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist structured RAG chunk metadata into LanceDB, return it from `performRAG`, and fail fast when the saved RAG index was built with a different embedding profile or an older schema.

**Architecture:** Add pure CommonJS helper modules under `electron/embedding/`: `indexProfile` owns the sidecar file, `vectorTableSchema` validates LanceDB schemas, and `ragVectorIndex` owns RAG-specific profile checks plus result metadata mapping. Keep renderer metadata camelCase and LanceDB columns lowercase; the bridge remains in `electron/workers/vectorWorker.js`, and `performRAG` maps lowercase columns back to renderer-facing metadata through a tested helper.

**Tech Stack:** Electron main process, LanceDB, Apache Arrow, worker_threads, Ollama embeddings, Node built-in `node:test`, CommonJS modules under `electron/**`.

---

## File Structure

- Create `electron/embedding/indexProfile.js`
  - Pure CommonJS sidecar helpers: `readProfile(dir)`, `writeProfile(dir, profile)`, `deleteProfile(dir)`, `compareProfile(stored, current)`.
  - Owns `index-profile.json` and atomic `.tmp` write cleanup.
- Create `electron/embedding/indexProfile.test.js`
  - Node tests for missing file, corrupt JSON, missing required fields, round-trip write/read, atomic temp cleanup, sidecar deletion, exact mismatch reasons, and timestamp-ignore behavior.
- Modify `electron/embedding/vectorTableSchema.js`
  - Keep `validateVectorTableDimension` behavior.
  - Add `validateVectorTableColumns(table, tableName, requiredColumns, vectorStoreDirectory)`.
- Create `electron/embedding/vectorTableSchema.test.js`
  - Node tests for column validation and dimension-validation regression coverage.
- Create `electron/embedding/ragVectorIndex.js`
  - RAG-specific pure helpers for profile creation, existing-table validation/self-heal, profile mismatch messaging, `headingpath` normalization, and search-result mapping.
- Create `electron/embedding/ragVectorIndex.test.js`
  - Node tests for embedding provider mapping, existing-table missing-sidecar self-heal, profile mismatch, Arrow-vector-like `headingpath` conversion to `string[]`, and null `headingpath` fallback.
- Modify `electron/RagVector.js`
  - Add 11-column `rag_vectors` schema for new tables.
  - Delegate existing-table dimension, required metadata column, and sidecar profile checks to `ragVectorIndex`.
  - Create `index-profile.json` for new tables; self-heal missing sidecar for existing valid tables with a warning.
  - Return full chunk metadata from `performRAG`, with `headingPath` always normalized to a plain JS array.
  - Delete `index-profile.json` when `deleteSavedRagIndex()` drops the RAG table.
- Modify `electron/workers/vectorWorker.js`
  - Persist `chunkid`, `headingpath`, `blocktype`, `tokenestimate`, and `contenthash` in each LanceDB record.

No `package.json` script change is needed: `test:embedding` already runs `node --test electron/embedding/*.test.js`.

---

## Task 1: Index Profile Sidecar Module

**Files:**
- Create: `electron/embedding/indexProfile.test.js`
- Create: `electron/embedding/indexProfile.js`

- [ ] **Step 1: Write failing sidecar tests**

Create `electron/embedding/indexProfile.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  readProfile,
  writeProfile,
  deleteProfile,
  compareProfile,
} = require('./indexProfile')

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-index-profile-'))
}

function removeTempDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true })
}

function makeProfile(overrides = {}) {
  return Object.assign({
    schemaVersion: 2,
    embeddingProvider: 'ollama',
    embeddingModel: 'bge-m3',
    embeddingDim: 1024,
    createdAt: '2026-05-06T12:00:00.000Z',
    updatedAt: '2026-05-06T12:00:00.000Z',
  }, overrides)
}

test('indexProfile readProfile returns null when file is absent', () => {
  const dir = makeTempDir()

  try {
    assert.equal(readProfile(dir), null)
  } finally {
    removeTempDir(dir)
  }
})

test('indexProfile readProfile throws on unparseable JSON and names the file', () => {
  const dir = makeTempDir()
  const file = path.join(dir, 'index-profile.json')

  try {
    fs.writeFileSync(file, '{broken json', 'utf8')

    assert.throws(
      () => readProfile(dir),
      new RegExp(`index profile at ${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} is corrupted`),
    )
  } finally {
    removeTempDir(dir)
  }
})

test('indexProfile readProfile throws when a required field is missing', () => {
  const dir = makeTempDir()
  const file = path.join(dir, 'index-profile.json')
  const profile = makeProfile()
  delete profile.embeddingModel

  try {
    fs.writeFileSync(file, JSON.stringify(profile), 'utf8')

    assert.throws(
      () => readProfile(dir),
      /missing required field 'embeddingModel'/,
    )
  } finally {
    removeTempDir(dir)
  }
})

test('indexProfile writeProfile round-trips through readProfile', () => {
  const dir = makeTempDir()
  const profile = makeProfile()

  try {
    writeProfile(dir, profile)

    assert.deepEqual(readProfile(dir), profile)
  } finally {
    removeTempDir(dir)
  }
})

test('indexProfile writeProfile removes temp file when rename fails', () => {
  const dir = makeTempDir()
  const originalRenameSync = fs.renameSync

  try {
    fs.renameSync = () => {
      throw new Error('rename denied')
    }

    assert.throws(
      () => writeProfile(dir, makeProfile()),
      /Failed to write index profile.*rename denied/,
    )
    assert.equal(fs.existsSync(path.join(dir, 'index-profile.json.tmp')), false)
  } finally {
    fs.renameSync = originalRenameSync
    removeTempDir(dir)
  }
})

test('indexProfile deleteProfile removes profile file and ignores missing files', () => {
  const dir = makeTempDir()

  try {
    writeProfile(dir, makeProfile())
    deleteProfile(dir)
    assert.equal(readProfile(dir), null)

    assert.doesNotThrow(() => deleteProfile(dir))
  } finally {
    removeTempDir(dir)
  }
})

test('indexProfile compareProfile returns match when profile identity fields agree', () => {
  assert.deepEqual(
    compareProfile(makeProfile(), makeProfile({
      createdAt: '2030-01-01T00:00:00.000Z',
      updatedAt: '2030-01-01T00:00:00.000Z',
    })),
    { match: true, reasons: [] },
  )
})

test('indexProfile compareProfile reports every profile identity mismatch', () => {
  const comparison = compareProfile(makeProfile(), makeProfile({
    schemaVersion: 3,
    embeddingProvider: 'openai',
    embeddingModel: 'nomic-embed-text',
    embeddingDim: 768,
  }))

  assert.equal(comparison.match, false)
  assert.deepEqual(comparison.reasons, [
    'schemaVersion: stored 2, current 3',
    'embeddingProvider: stored "ollama", current "openai"',
    'embeddingModel: stored "bge-m3", current "nomic-embed-text"',
    'embeddingDim: stored 1024, current 768',
  ])
})
```

- [ ] **Step 2: Run the sidecar tests to verify they fail**

Run:

```bash
npm run test:embedding -- --test-name-pattern='indexProfile'
```

Expected: `FAIL` because `electron/embedding/indexProfile.js` does not exist yet.

- [ ] **Step 3: Implement the sidecar module**

Create `electron/embedding/indexProfile.js`:

```js
const fs = require('node:fs')
const path = require('node:path')

const PROFILE_FILENAME = 'index-profile.json'
const REQUIRED_FIELDS = ['schemaVersion', 'embeddingProvider', 'embeddingModel', 'embeddingDim']
const COMPARED_FIELDS = ['schemaVersion', 'embeddingProvider', 'embeddingModel', 'embeddingDim']

function getProfilePath(dir) {
  return path.join(dir, PROFILE_FILENAME)
}

function formatValue(value) {
  return typeof value === 'string' ? `"${value}"` : String(value)
}

function validateProfile(profile, filePath) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    throw new Error(`index profile at ${filePath} is corrupted: expected a JSON object`)
  }

  for (const field of REQUIRED_FIELDS) {
    if (profile[field] === undefined || profile[field] === null) {
      throw new Error(`index profile at ${filePath} is corrupted: missing required field '${field}'`)
    }
  }
}

function readProfile(dir) {
  const filePath = getProfilePath(dir)

  if (!fs.existsSync(filePath)) {
    return null
  }

  let profile
  try {
    profile = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch (error) {
    throw new Error(`index profile at ${filePath} is corrupted: ${error.message}`)
  }

  validateProfile(profile, filePath)
  return profile
}

function writeProfile(dir, profile) {
  fs.mkdirSync(dir, { recursive: true })

  const filePath = getProfilePath(dir)
  const tempPath = `${filePath}.tmp`

  try {
    fs.writeFileSync(tempPath, `${JSON.stringify(profile, null, 2)}\n`, 'utf8')
    fs.renameSync(tempPath, filePath)
  } catch (error) {
    throw new Error(`Failed to write index profile at ${filePath}: ${error.message}`)
  } finally {
    if (fs.existsSync(tempPath)) {
      fs.rmSync(tempPath, { force: true })
    }
  }
}

function deleteProfile(dir) {
  fs.rmSync(getProfilePath(dir), { force: true })
}

function compareProfile(stored, current) {
  const reasons = []

  for (const field of COMPARED_FIELDS) {
    if (stored[field] !== current[field]) {
      reasons.push(
        `${field}: stored ${formatValue(stored[field])}, current ${formatValue(current[field])}`,
      )
    }
  }

  return {
    match: reasons.length === 0,
    reasons,
  }
}

module.exports = {
  readProfile,
  writeProfile,
  deleteProfile,
  compareProfile,
}
```

- [ ] **Step 4: Run the sidecar tests to verify they pass**

Run:

```bash
npm run test:embedding -- --test-name-pattern='indexProfile'
```

Expected: `PASS` with the eight `indexProfile` tests passing.

- [ ] **Step 5: Commit the sidecar module**

Run:

```bash
git add electron/embedding/indexProfile.js electron/embedding/indexProfile.test.js
git commit -m "feat: add rag index profile sidecar"
```

---

## Task 2: Vector Table Column Validator

**Files:**
- Create: `electron/embedding/vectorTableSchema.test.js`
- Modify: `electron/embedding/vectorTableSchema.js`

- [ ] **Step 1: Write failing validator tests**

Create `electron/embedding/vectorTableSchema.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  validateVectorTableDimension,
  validateVectorTableColumns,
} = require('./vectorTableSchema')

function stubTable(fields) {
  return {
    schema: async () => ({ fields }),
  }
}

function vectorField(listSize) {
  return {
    name: 'vector',
    type: { listSize },
  }
}

test('vectorTableSchema validateVectorTableColumns passes when all required columns are present', async () => {
  const table = stubTable([
    { name: 'chunkid' },
    { name: 'headingpath' },
    { name: 'blocktype' },
    { name: 'tokenestimate' },
    { name: 'contenthash' },
  ])

  await assert.doesNotReject(
    () => validateVectorTableColumns(
      table,
      'rag_vectors',
      ['chunkid', 'headingpath', 'blocktype', 'tokenestimate', 'contenthash'],
      '/tmp/ragVectorStore',
    ),
  )
})

test('vectorTableSchema validateVectorTableColumns throws with missing column and index path', async () => {
  const table = stubTable([
    { name: 'chunkid' },
    { name: 'headingpath' },
  ])

  await assert.rejects(
    () => validateVectorTableColumns(
      table,
      'rag_vectors',
      ['chunkid', 'headingpath', 'blocktype'],
      '/tmp/ragVectorStore',
    ),
    /missing required columns: blocktype[\s\S]*\/tmp\/ragVectorStore/,
  )
})

test('vectorTableSchema validateVectorTableColumns lists every missing column', async () => {
  const table = stubTable([
    { name: 'chunkid' },
  ])

  await assert.rejects(
    () => validateVectorTableColumns(
      table,
      'rag_vectors',
      ['chunkid', 'headingpath', 'blocktype', 'tokenestimate', 'contenthash'],
      '/tmp/ragVectorStore',
    ),
    /headingpath, blocktype, tokenestimate, contenthash/,
  )
})

test('vectorTableSchema validateVectorTableDimension passes when dimensions match', async () => {
  const table = stubTable([
    vectorField(1024),
  ])

  await assert.doesNotReject(
    () => validateVectorTableDimension(table, 'rag_vectors', 1024),
  )
})

test('vectorTableSchema validateVectorTableDimension throws when dimensions differ', async () => {
  const table = stubTable([
    vectorField(768),
  ])

  await assert.rejects(
    () => validateVectorTableDimension(table, 'rag_vectors', 1024),
    /Existing LanceDB table rag_vectors has vector dimension 768/,
  )
})
```

- [ ] **Step 2: Run the validator tests to verify they fail**

Run:

```bash
npm run test:embedding -- --test-name-pattern='vectorTableSchema'
```

Expected: `FAIL` because `validateVectorTableColumns` is not exported yet.

- [ ] **Step 3: Add column validation while preserving dimension validation**

Replace `electron/embedding/vectorTableSchema.js` with:

```js
async function validateVectorTableDimension(table, tableName, embeddingDimension) {
  const schema = await table.schema()
  const vectorField = schema.fields.find((field) => field.name === 'vector')
  const actualDimension = vectorField?.type?.listSize

  if (actualDimension !== embeddingDimension) {
    throw new Error(
      `Existing LanceDB table ${tableName} has vector dimension ${actualDimension ?? 'missing'}, but current Ollama embedding dimension is ${embeddingDimension}. Delete and rebuild the saved vector index.`,
    )
  }
}

async function validateVectorTableColumns(table, tableName, requiredColumns, vectorStoreDirectory) {
  const schema = await table.schema()
  const present = new Set(schema.fields.map((field) => field.name))
  const missing = requiredColumns.filter((column) => !present.has(column))

  if (missing.length) {
    throw new Error(
      `LanceDB table ${tableName} is missing required columns: ${missing.join(', ')}.\n` +
      'This table was built with an older schema. Delete the directory below and restart the app to rebuild:\n' +
      `  ${vectorStoreDirectory}`,
    )
  }
}

module.exports = {
  validateVectorTableDimension,
  validateVectorTableColumns,
}
```

- [ ] **Step 4: Run the validator tests to verify they pass**

Run:

```bash
npm run test:embedding -- --test-name-pattern='vectorTableSchema'
```

Expected: `PASS` with five `vectorTableSchema` tests passing.

- [ ] **Step 5: Run all embedding tests**

Run:

```bash
npm run test:embedding
```

Expected: `PASS` for existing Ollama tests plus the new sidecar and validator tests.

- [ ] **Step 6: Commit the validator**

Run:

```bash
git add electron/embedding/vectorTableSchema.js electron/embedding/vectorTableSchema.test.js
git commit -m "feat: validate rag vector table metadata columns"
```

---

## Task 3: RagVector Schema, Startup Profile, and Retrieval Mapping

**Files:**
- Create: `electron/embedding/ragVectorIndex.test.js`
- Create: `electron/embedding/ragVectorIndex.js`
- Modify: `electron/RagVector.js`

- [ ] **Step 1: Write failing RAG index helper tests**

Create `electron/embedding/ragVectorIndex.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  RAG_TABLE_NAME,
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
  return {
    schema: async () => ({ fields }),
  }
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
    schemaVersion: 2,
    embeddingProvider: 'ollama',
    embeddingModel: 'bge-m3',
    embeddingDim: 1024,
    createdAt: '2026-05-06T12:00:00.000Z',
    updatedAt: '2026-05-06T12:00:00.000Z',
  }, overrides)
}

test('ragVectorIndex createRagIndexProfile maps normalized interfaceType to embeddingProvider', () => {
  assert.deepEqual(createRagIndexProfile(
    { interfaceType: 'ollama', model: 'bge-m3' },
    1024,
    '2026-05-06T12:00:00.000Z',
  ), makeProfile())
})

test('ragVectorIndex ensureRagIndexProfile self-heals missing sidecar for valid existing table', async () => {
  const dir = makeTempDir()
  const warnings = []

  try {
    await ensureRagIndexProfile({
      table: stubTable(fullRagSchemaFields()),
      tableName: RAG_TABLE_NAME,
      vectorStoreDirectory: dir,
      embeddingConfig: { interfaceType: 'ollama', model: 'bge-m3' },
      embeddingDimension: 1024,
      timestamp: '2026-05-06T12:00:00.000Z',
      logger: {
        warn: (message) => warnings.push(message),
      },
    })

    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(dir, 'index-profile.json'), 'utf8')),
      makeProfile(),
    )
    assert.match(warnings[0], /Created missing rag_vectors index profile/)
    assert.match(warnings[0], /If the embedding model was changed recently/)
  } finally {
    removeTempDir(dir)
  }
})

test('ragVectorIndex ensureRagIndexProfile rejects existing table profile mismatch', async () => {
  const dir = makeTempDir()

  try {
    fs.writeFileSync(
      path.join(dir, 'index-profile.json'),
      JSON.stringify(makeProfile({ embeddingModel: 'other-1024-dim-model' })),
      'utf8',
    )

    await assert.rejects(
      () => ensureRagIndexProfile({
        table: stubTable(fullRagSchemaFields()),
        vectorStoreDirectory: dir,
        embeddingConfig: { interfaceType: 'ollama', model: 'bge-m3' },
        embeddingDimension: 1024,
        timestamp: '2026-05-06T12:00:00.000Z',
      }),
      /embeddingModel: stored "other-1024-dim-model", current "bge-m3"[\s\S]*Delete the directory below/,
    )
  } finally {
    removeTempDir(dir)
  }
})

test('ragVectorIndex normalizeHeadingPath converts Arrow-vector-like iterables to arrays', () => {
  const arrowVectorLike = {
    *[Symbol.iterator]() {
      yield 'Project'
      yield 'RAG'
    },
  }

  assert.deepEqual(normalizeHeadingPath(arrowVectorLike), ['Project', 'RAG'])
})

test('ragVectorIndex normalizeHeadingPath returns empty array for nullish values', () => {
  assert.deepEqual(normalizeHeadingPath(null), [])
  assert.deepEqual(normalizeHeadingPath(undefined), [])
})

test('ragVectorIndex mapRagSearchResultItem returns renderer-facing metadata with array headingPath', () => {
  const arrowVectorLike = {
    *[Symbol.iterator]() {
      yield 'Project'
      yield 'RAG'
    },
  }

  assert.deepEqual(mapRagSearchResultItem({
    text: '# Project\n## RAG\n\nThe pipeline uses structured chunks.',
    noteid: 'note-smoke',
    source: 'note',
    timestamp: 1778064000000,
    chunkindex: 0,
    chunkid: 'note-smoke:0000:9d5d1f83',
    headingpath: arrowVectorLike,
    blocktype: 'paragraph',
    tokenestimate: 12,
    contenthash: '9d5d1f83',
    _distance: 0.1234,
  }), [
    {
      pageContent: '# Project\n## RAG\n\nThe pipeline uses structured chunks.',
      metadata: {
        noteId: 'note-smoke',
        source: 'note',
        timestamp: 1778064000000,
        chunkIndex: 0,
        chunkId: 'note-smoke:0000:9d5d1f83',
        headingPath: ['Project', 'RAG'],
        blockType: 'paragraph',
        tokenEstimate: 12,
        contentHash: '9d5d1f83',
      },
    },
    0.1234,
  ])
})
```

- [ ] **Step 2: Run the RAG index helper tests to verify they fail**

Run:

```bash
npm run test:embedding -- --test-name-pattern='ragVectorIndex'
```

Expected: `FAIL` because `electron/embedding/ragVectorIndex.js` does not exist yet.

- [ ] **Step 3: Implement the RAG index helper module**

Create `electron/embedding/ragVectorIndex.js`:

```js
const {
  validateVectorTableDimension,
  validateVectorTableColumns,
} = require('./vectorTableSchema')
const {
  readProfile,
  writeProfile,
  compareProfile,
} = require('./indexProfile')

const RAG_TABLE_NAME = 'rag_vectors'
const RAG_INDEX_SCHEMA_VERSION = 2
const REQUIRED_RAG_METADATA_COLUMNS = [
  'chunkid',
  'headingpath',
  'blocktype',
  'tokenestimate',
  'contenthash',
]

function createRagIndexProfile(embeddingConfig, embeddingDimension, timestamp) {
  return {
    schemaVersion: RAG_INDEX_SCHEMA_VERSION,
    // The sidecar says "provider"; today's normalized config stores that as interfaceType.
    embeddingProvider: embeddingConfig.interfaceType,
    embeddingModel: embeddingConfig.model,
    embeddingDim: embeddingDimension,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}

function buildProfileMismatchMessage(reasons, vectorStoreDirectory) {
  return (
    `${RAG_TABLE_NAME} index profile does not match current embedding configuration.\n` +
    'Differences:\n' +
    reasons.map((reason) => `  - ${reason}`).join('\n') +
    '\nDelete the directory below and restart the app to rebuild:\n' +
    `  ${vectorStoreDirectory}`
  )
}

function normalizeHeadingPath(value) {
  if (value == null) {
    return []
  }

  if (Array.isArray(value)) {
    return value
  }

  if (typeof value === 'string') {
    return [value]
  }

  if (typeof value[Symbol.iterator] !== 'function') {
    return []
  }

  return Array.from(value)
}

function mapRagSearchResultItem(item) {
  return [
    {
      pageContent: item.text,
      metadata: {
        noteId: item.noteid,
        source: item.source,
        timestamp: item.timestamp,
        chunkIndex: item.chunkindex,
        chunkId: item.chunkid,
        headingPath: normalizeHeadingPath(item.headingpath),
        blockType: item.blocktype,
        tokenEstimate: item.tokenestimate,
        contentHash: item.contenthash,
      },
    },
    item._distance,
  ]
}

async function ensureRagIndexProfile({
  table,
  tableName = RAG_TABLE_NAME,
  vectorStoreDirectory,
  embeddingConfig,
  embeddingDimension,
  timestamp = new Date().toISOString(),
  logger = console,
}) {
  await validateVectorTableDimension(table, tableName, embeddingDimension)
  await validateVectorTableColumns(
    table,
    tableName,
    REQUIRED_RAG_METADATA_COLUMNS,
    vectorStoreDirectory,
  )

  const currentProfile = createRagIndexProfile(embeddingConfig, embeddingDimension, timestamp)
  const storedProfile = readProfile(vectorStoreDirectory)

  if (storedProfile === null) {
    logger.warn(
      `Created missing ${tableName} index profile from the current embedding configuration. ` +
      'If the embedding model was changed recently, delete the RAG vector store and rebuild it.',
    )
    writeProfile(vectorStoreDirectory, currentProfile)
    return
  }

  const comparison = compareProfile(storedProfile, currentProfile)
  if (!comparison.match) {
    throw new Error(buildProfileMismatchMessage(comparison.reasons, vectorStoreDirectory))
  }
}

module.exports = {
  RAG_TABLE_NAME,
  RAG_INDEX_SCHEMA_VERSION,
  REQUIRED_RAG_METADATA_COLUMNS,
  createRagIndexProfile,
  buildProfileMismatchMessage,
  normalizeHeadingPath,
  mapRagSearchResultItem,
  ensureRagIndexProfile,
}
```

- [ ] **Step 4: Run the RAG index helper tests to verify they pass**

Run:

```bash
npm run test:embedding -- --test-name-pattern='ragVectorIndex'
```

Expected: `PASS` with six `ragVectorIndex` tests passing.

- [ ] **Step 5: Import helper modules in RagVector**

In `electron/RagVector.js`, replace the existing `vectorTableSchema` import:

```js
const { validateVectorTableDimension } = require('./embedding/vectorTableSchema');
```

with:

```js
const { writeProfile, deleteProfile } = require('./embedding/indexProfile');
const {
  RAG_TABLE_NAME,
  createRagIndexProfile,
  ensureRagIndexProfile,
  mapRagSearchResultItem,
} = require('./embedding/ragVectorIndex');
```

- [ ] **Step 6: Add schema creation helper in RagVector**

Add this helper after the `process.env.LANCEDB_LIBRARY_PATH` assignment block and before `class RagVector`:

```js
function createRagVectorSchema(embeddingDimension) {
  return new arrow.Schema([
    new arrow.Field(
      'vector',
      new arrow.FixedSizeList(
        embeddingDimension,
        new arrow.Field('item', new arrow.Float32(), true),
      ),
    ),
    new arrow.Field('text', new arrow.Utf8(), true),
    new arrow.Field('noteid', new arrow.Utf8(), true),
    new arrow.Field('source', new arrow.Utf8(), true),
    new arrow.Field('timestamp', new arrow.Int64(), true),
    new arrow.Field('chunkindex', new arrow.Int32(), true),
    new arrow.Field('chunkid', new arrow.Utf8(), true),
    new arrow.Field(
      'headingpath',
      new arrow.List(new arrow.Field('item', new arrow.Utf8(), true)),
      true,
    ),
    new arrow.Field('blocktype', new arrow.Utf8(), true),
    new arrow.Field('tokenestimate', new arrow.Int32(), true),
    new arrow.Field('contenthash', new arrow.Utf8(), true),
  ]);
}
```

The `vector` field keeps the existing nullable/default call shape; the new metadata columns are the actual schema expansion.

- [ ] **Step 7: Replace initialize with schema/profile-aware startup**

Replace the full `async initialize(embeddingConfig)` method with:

```js
  async initialize(embeddingConfig) {
    this.embeddings = this.createEmbeddings(embeddingConfig);

    try {
      this.db = await lancedb.connect(this.vectorStoreDirectory);
      const embeddingDimension = await this.getEmbeddingDimension();
      let openedExistingTable = false;

      try {
        this.table = await this.db.openTable(RAG_TABLE_NAME);
        openedExistingTable = true;
      } catch (error) {
        console.log('未找到RAG向量存储表，创建新的RAG向量存储表');
        console.log(`嵌入维度为：${embeddingDimension}`);

        const schema = createRagVectorSchema(embeddingDimension);
        this.table = await this.db.createEmptyTable(RAG_TABLE_NAME, schema);
      }

      const now = new Date().toISOString();

      if (openedExistingTable) {
        await ensureRagIndexProfile({
          table: this.table,
          tableName: RAG_TABLE_NAME,
          vectorStoreDirectory: this.vectorStoreDirectory,
          embeddingConfig: this.embeddings.config,
          embeddingDimension,
          timestamp: now,
          logger: console,
        });
      } else {
        writeProfile(
          this.vectorStoreDirectory,
          createRagIndexProfile(this.embeddings.config, embeddingDimension, now),
        );
      }

      console.log('rag_vectors表初始化完成');
    } catch (error) {
      console.error('初始化LanceDB时出错：', error);
      throw error;
    }
  }
```

- [ ] **Step 8: Widen performRAG metadata mapping**

Inside `performRAG`, replace the current scored result mapper:

```js
      const scoredResults = results.map(item => {
        //console.log("处理结果项:", item.vector.length);
        //const score = this.cosineSimilarity(queryVector, item.vector);
        return [
          {
            pageContent: item.text,
            metadata: {
              noteId: item.noteid,
              source: item.source,
              timestamp: item.timestamp,
              chunkIndex: item.chunkindex
            }
            
          },
          item._distance
          
        ];
      });
```

with:

```js
      const scoredResults = results.map(mapRagSearchResultItem);
```

This makes `headingPath` pass through `normalizeHeadingPath()`, so LanceDB/Arrow iterable values become plain arrays before the renderer sees them.

- [ ] **Step 9: Remove the sidecar when deleting the saved RAG index**

Replace `deleteSavedRagIndex()` with:

```js
  async deleteSavedRagIndex() {
    await this.db.dropTable(RAG_TABLE_NAME);
    deleteProfile(this.vectorStoreDirectory);
    console.log('已删除rag_vectors表');
  }
```

This keeps `index-profile.json` lifecycle aligned with the saved RAG table. The implementation can still tolerate a missing sidecar, but deletion should not leave stale profile data behind.

- [ ] **Step 10: Run automated embedding tests after RagVector import changes**

Run:

```bash
npm run test:embedding
```

Expected: `PASS`. This now includes pure tests for sidecar deletion, missing-sidecar self-heal, profile mismatch, and Arrow-vector-like `headingpath` mapping.

- [ ] **Step 11: Commit RagVector startup and retrieval mapping**

Run:

```bash
git add electron/embedding/ragVectorIndex.js electron/embedding/ragVectorIndex.test.js electron/RagVector.js
git commit -m "feat: persist rag index profile and metadata schema"
```

---

## Task 4: Worker Metadata Persistence

**Files:**
- Modify: `electron/workers/vectorWorker.js`

- [ ] **Step 1: Expand worker records to all LanceDB columns**

In `electron/workers/vectorWorker.js`, replace the `records = docs.map` block with:

```js
    const records = docs.map((doc, index) => ({
      vector: allVectors[index],
      text: doc.pageContent,
      noteid: doc.metadata.noteId.toString(),
      source: doc.metadata.source,
      timestamp: doc.metadata.timestamp,
      chunkindex: doc.metadata.chunkIndex,
      chunkid: doc.metadata.chunkId,
      headingpath: Array.isArray(doc.metadata.headingPath) ? doc.metadata.headingPath : [],
      blocktype: doc.metadata.blockType,
      tokenestimate: doc.metadata.tokenEstimate,
      contenthash: doc.metadata.contentHash,
    }));
```

This is the only camelCase-to-LanceDB-column mapping point for chunk metadata. `headingpath` uses an array guard so malformed or missing heading data stores as `[]` instead of corrupting the Arrow `List<Utf8>` column.

- [ ] **Step 2: Run automated suites that do not require the live app**

Run:

```bash
npm run test:embedding
npm run test:rag
npm run test:ai-generation
```

Expected: all three commands exit `0`.

- [ ] **Step 3: Build the app**

Run:

```bash
npm run build
```

Expected: `vite build` exits `0` and there are no `node:`-prefix bundling errors.

- [ ] **Step 4: Commit worker persistence**

Run:

```bash
git add electron/workers/vectorWorker.js
git commit -m "feat: store rag chunk metadata in vector worker"
```

---

## Task 5: Manual Smoke Test

**Files:**
- No file edits.

- [ ] **Step 1: Reset the local RAG index**

Run:

```bash
rm -rf "$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore"
```

Expected: the command exits `0`. The directory can be absent before the command runs.

- [ ] **Step 2: Launch the Electron app**

Run:

```bash
npm run electron:dev
```

Expected console output includes:

```text
未找到RAG向量存储表，创建新的RAG向量存储表
rag_vectors表初始化完成
```

Expected file exists:

```text
$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore/index-profile.json
```

Expected JSON fields:

```json
{
  "schemaVersion": 2,
  "embeddingProvider": "ollama",
  "embeddingModel": "bge-m3",
  "embeddingDim": 1024
}
```

The exact `embeddingModel` and `embeddingDim` should match the current settings if the local app is configured away from defaults.

- [ ] **Step 3: Verify missing sidecar self-heal**

Stop the app. Delete only the sidecar, leaving the LanceDB table directory in place:

```bash
rm "$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore/index-profile.json"
```

Restart:

```bash
npm run electron:dev
```

Expected console warning includes:

```text
Created missing rag_vectors index profile from the current embedding configuration
If the embedding model was changed recently
```

Expected: `index-profile.json` is recreated with the current `schemaVersion`, `embeddingProvider`, `embeddingModel`, and `embeddingDim`.

- [ ] **Step 4: Index a mixed-structure test note**

In the app, create or open a note with this structure:

````text
# Project
## RAG
The pipeline uses structured chunks.

- citation source
- incremental index cache

```js
function metadataSmokeTest() {
  return true
}
```
````

Trigger the existing note indexing flow.

Expected: the vector worker reaches `Documents added successfully` without LanceDB schema errors.

- [ ] **Step 5: Verify RAG metadata in DevTools**

Trigger a RAG query that matches the test note, then inspect the raw `window.electronAPI.performRAG` result in DevTools:

```js
await window.electronAPI.performRAG('structured chunks metadata', 5)
```

Expected first result shape:

```js
[
  {
    pageContent: '# Project\n## RAG\n\nThe pipeline uses structured chunks.',
    metadata: {
      noteId: 'note-smoke',
      source: 'note',
      timestamp: 1778064000000,
      chunkIndex: 0,
      chunkId: 'note-smoke:0000:9d5d1f83',
      headingPath: ['Project', 'RAG'],
      blockType: 'paragraph',
      tokenEstimate: 12,
      contentHash: '9d5d1f83',
    },
  },
  0.1234,
]
```

The concrete values can differ, but all nine metadata keys must be present and `headingPath` must be an array.

- [ ] **Step 6: Verify profile mismatch error**

Stop the app. Edit:

```text
$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore/index-profile.json
```

Change:

```json
"embeddingModel": "fake-model"
```

Restart:

```bash
npm run electron:dev
```

Expected startup error includes:

```text
rag_vectors index profile does not match current embedding configuration.
Differences:
  - embeddingModel: stored "fake-model", current "bge-m3"
Delete the directory below and restart the app to rebuild:
  /Users/
```

The `current` model should match the local settings if not using `bge-m3`.

- [ ] **Step 7: Verify dimension mismatch regression**

Reset the edited profile by deleting the RAG index again:

```bash
rm -rf "$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore"
```

Launch the app once with one embedding model, index the same note, then switch to a model with a different embedding dimension and restart.

Expected startup error still comes from `validateVectorTableDimension` and includes:

```text
Existing LanceDB table rag_vectors has vector dimension
```

This confirms the existing dimension guard still fires before the new profile guard.

- [ ] **Step 8: Commit smoke notes if any docs were added**

If no files changed during smoke testing, skip this commit. If a short developer note was added to `docs/`, run:

```bash
git add docs/
git commit -m "docs: record rag metadata smoke test"
```

---

## Task 6: Final Verification

**Files:**
- No file edits.

- [ ] **Step 1: Run the full relevant automated suite**

Run:

```bash
npm run test:embedding
npm run test:rag
npm run test:ai-generation
npm run build
```

Expected: all commands exit `0`.

- [ ] **Step 2: Inspect git status**

Run:

```bash
git status --short
```

Expected: clean working tree, or only intentional files left unstaged for the next branch step.

- [ ] **Step 3: Review success criteria**

Confirm:

- `electron/embedding/indexProfile.js` exports `readProfile`, `writeProfile`, `deleteProfile`, and `compareProfile`.
- `electron/embedding/indexProfile.test.js` covers missing, corrupt, invalid, round-trip, atomic failure, sidecar deletion, mismatch, and timestamp-ignore cases.
- `electron/embedding/vectorTableSchema.js` exports both validators.
- `electron/embedding/vectorTableSchema.test.js` covers required columns and dimension regression cases.
- `electron/embedding/ragVectorIndex.js` exports RAG constants, `createRagIndexProfile`, `ensureRagIndexProfile`, `normalizeHeadingPath`, and `mapRagSearchResultItem`.
- `electron/embedding/ragVectorIndex.test.js` covers `interfaceType` to `embeddingProvider` mapping, missing-sidecar self-heal, self-heal warning, profile mismatch, Arrow-vector-like `headingpath`, and null `headingpath`.
- `electron/RagVector.js` creates an 11-column `rag_vectors` table for new indexes.
- `electron/RagVector.js` delegates existing table dimension, required metadata columns, and profile sidecar checks to `ensureRagIndexProfile` before declaring initialization complete.
- `electron/RagVector.js` writes `index-profile.json` when creating a table or when an existing valid table lacks the sidecar.
- `electron/RagVector.js` deletes `index-profile.json` when `deleteSavedRagIndex()` drops the `rag_vectors` table.
- `electron/workers/vectorWorker.js` writes all eleven LanceDB columns.
- `performRAG` returns metadata with `noteId`, `source`, `timestamp`, `chunkIndex`, `chunkId`, `headingPath`, `blockType`, `tokenEstimate`, and `contentHash`; `headingPath` is always a plain JS array.
- Error messages for schema/profile mismatch include the literal RAG vector store directory.

---

## Self-Review Notes

- Spec coverage: the plan covers the new LanceDB columns, worker write path, `performRAG` read path, sidecar module, startup validation order, missing-sidecar self-heal, self-heal warning, error message shape, automated tests, build verification, and macOS smoke test.
- Scope kept: `noteVector.js`, `chatVector.js`, renderer citation UI, incremental indexing cache, and in-app rebuild UX stay out of this implementation.
- Type consistency: renderer metadata remains camelCase; LanceDB columns remain lowercase; `headingPath` maps to `headingpath` and back through `normalizeHeadingPath()` so Arrow/LanceDB iterable values do not leak to renderer code.
- Upgrade impact: this is a breaking schema change for existing dev/user RAG indexes. Existing `rag_vectors` tables without the five metadata columns will fail startup and instruct the user/developer to delete `ragVectorStore` so it can be rebuilt.
- Known limitation: if an existing table already has the new columns and matching dimension but no sidecar, the self-heal path writes the current embedding config as historical truth. The plan mitigates this with an explicit `console.warn`; users who recently changed models should delete and rebuild the RAG index.
- Naming note: `index-profile.json` uses `embeddingProvider`; today that value comes from normalized embedding config `interfaceType`.
