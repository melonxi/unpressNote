# RAG Chunk Metadata Persistence Design

> Status: Draft
> Date: 2026-05-06
> Scope: Persist the structured chunk metadata produced by `tiptapChunker` into LanceDB, return it through `performRAG`, and add an embedding-profile sidecar to detect index/embedding mismatch at startup.

## Goal

The structural chunker shipped on 2026-05-06 (`src/rag/chunking/tiptapChunker.js`) emits `chunkId / headingPath / blockType / tokenEstimate / contentHash` for every chunk. These fields currently die at the IPC boundary: `electron/workers/vectorWorker.js` reads only the four legacy fields (`noteId / source / timestamp / chunkIndex`), so the LanceDB table `rag_vectors` never sees the new metadata, and `RagVector.performRAG` cannot return it to the renderer.

This spec closes that gap end-to-end:

1. Upgrade the `rag_vectors` schema to carry the five new fields.
2. Have `vectorWorker.js` write them; have `performRAG` read them back.
3. Add a small sidecar file `index-profile.json` next to the LanceDB table that records the embedding profile (provider / model / dim / schemaVersion). Validate it on startup so a model swap or schema bump fails fast with a clear error rather than producing silent garbage.

This is a foundational data-layer change. It does not deliver any new user-facing feature on its own. Its value comes from unblocking three follow-up specs that all depend on having the new metadata persisted: citation UI, contentHash-based incremental indexing cache, and a graceful index-rebuild flow.

## Current Context

The current ingest path is:

1. Renderer's `ragStore.addDocumentToVectorStore(noteId)` chunks the note via `chunkTipTapDocument()` and produces docs of shape:
   ```js
   {
     pageContent,
     metadata: {
       noteId, chunkId, chunkIndex,
       headingPath, blockType, tokenEstimate, contentHash,
       source, timestamp,
     },
   }
   ```
2. `window.electronAPI.addDocumentToVectorStore(docs)` ships the docs to Electron via IPC.
3. `RagVector.addDocuments(docs)` spawns a `worker_threads` worker pointing at `electron/workers/vectorWorker.js`.
4. `vectorWorker.js:83-89` builds records with only **six** fields:
   ```js
   { vector, text, noteid, source, timestamp, chunkindex }
   ```
   The new five metadata fields are silently dropped.
5. The LanceDB table `rag_vectors` is created in `RagVector.initialize()` (`electron/RagVector.js:42-56`) with a six-column schema:
   ```
   vector  (FixedSizeList<float32>)
   text    (Utf8)
   noteid  (Utf8)
   source  (Utf8)
   timestamp (Int64)
   chunkindex (Int32)
   ```
6. `performRAG` (`electron/RagVector.js:193-210`) returns metadata of only the four legacy fields plus `_distance`.

Existing integrity checks:

- `validateVectorTableDimension` (`electron/embedding/vectorTableSchema.js`) throws when an existing table's vector dimension does not match the live embedding model. Good fail-fast behavior, but it cannot detect a model swap that preserves the dimension (e.g., `bge-m3` ↔ `bge-large-en` if both happen to be 1024-dim).
- No persisted record of which embedding model built the index, so a user changing models silently can produce a corrupt search experience.

## Non-Goals

This phase will **not**:

- Persist metadata for `notes` table (`electron/noteVector.js`) or `chats` table (`electron/chatVector.js`). Those are summary-level (one row per note/chat), not chunk-level, and the new five fields do not apply. The reusable `indexProfile` module designed here is structured so they can adopt it later in a 5-line follow-up.
- Implement content-hash-based embedding cache (incremental indexing). The infrastructure (persisted `contentHash`) lands here; the cache logic is its own spec.
- Implement citation rendering UI, click-to-jump, or LLM prompt changes. The data layer to support citation lands here; the UI is its own spec.
- Implement an in-app index-rebuild flow with progress and cancel. Mismatch produces a clear error directing the developer/user to delete the LanceDB directory; rebuild is manual until a future spec adds UX.
- Migrate existing `rag_vectors` rows. The project is in development; existing dev data is disposable. The implementation throws on schema mismatch and instructs the developer to delete the LanceDB directory.
- Refactor existing camelCase metadata field names on the renderer side (`noteId / chunkIndex / ...`). LanceDB uses lowercased column names by existing convention (`noteid / chunkindex`). The naming bridge stays where it is today: in `vectorWorker.js`'s `docs.map` and in `performRAG`'s result mapper.
- Deduplicate the local `extractAllTextContent` copies in `TagsSection.vue / SummarySection.vue / FlashcardsSection.vue`. Those are independent of this work.

## Proposed Architecture

```text
┌────────────────────── Renderer (Vue/Pinia) ──────────────────────┐
│  ragStore.addDocumentToVectorStore(noteId)                       │
│    └── chunkTipTapDocument() → docs[] (9-field metadata)         │
│          IPC: window.electronAPI.addDocumentToVectorStore(docs)  │
└─────────────────────────────┬────────────────────────────────────┘
                              ▼
┌──────────────────── Electron Main / RagVector ───────────────────┐
│  initialize(embeddingConfig):                                    │
│    1. open or create rag_vectors with NEW 11-column schema       │
│    2. validate dim, columns, profile sidecar — fail-fast         │
│    3. write profile sidecar on creation or self-heal             │
│  addDocuments(docs)  → spawn vectorWorker                        │
│  performRAG(query, k, noteId?) → results with full 9-field meta  │
└──────────────────────────────┬───────────────────────────────────┘
                               ▼
                 ┌─────────────────────────────────┐
                 │  vectorWorker.js                │
                 │   - embed pageContent           │
                 │   - write 11 columns per chunk  │
                 │     (6 existing + 5 new)        │
                 └─────────────────────────────────┘

┌──────────────── electron/embedding/indexProfile.js ──────────────┐
│  Pure module, no class, no state:                                │
│    readProfile(dir)         → Profile | null                     │
│    writeProfile(dir, p)     → void   (atomic: tmp + rename)      │
│    compareProfile(a, b)     → { match: boolean, reasons: [] }    │
│  Sidecar path: <vectorStoreDirectory>/index-profile.json         │
└──────────────────────────────────────────────────────────────────┘
```

Key boundaries:

- All cross-process data shape is defined in two places: chunker output (renderer) and vectorWorker record shape (electron). The IPC docs payload bridges them with a single map.
- `indexProfile.js` is a pure-functions module — no class, no singleton, no Electron coupling. Reusable by `noteVector.js` / `chatVector.js` in future work without modification.
- `RagVector.initialize` adds two startup checks (column presence, profile match) and the result mapper in `performRAG` is widened to expose all nine metadata fields.

## Components

### New File: `electron/embedding/indexProfile.js`

CommonJS, no class, no state.

```js
// Profile shape
// {
//   schemaVersion: number,          // bump when columns added
//   embeddingProvider: string,      // 'ollama'
//   embeddingModel: string,         // 'bge-m3'
//   embeddingDim: number,           // 1024
//   createdAt: string,              // ISO
//   updatedAt: string               // ISO
// }

const REQUIRED_FIELDS = ['schemaVersion', 'embeddingProvider', 'embeddingModel', 'embeddingDim']

function readProfile(dir) { /* returns Profile | null; throws on corrupt JSON or missing fields */ }
function writeProfile(dir, profile) { /* atomic: tmp file + rename */ }
function compareProfile(stored, current) { /* returns { match, reasons[] }; ignores timestamps */ }

module.exports = { readProfile, writeProfile, compareProfile }
```

Sidecar path: `<vectorStoreDirectory>/index-profile.json`. The exact dir is supplied by the caller, so the same module serves any LanceDB table.

`writeProfile` writes to `index-profile.json.tmp` then `fs.renameSync` to `index-profile.json`. On rename failure, the tmp file is removed in a `finally` block to avoid leaving stale tmp files.

`readProfile` distinguishes three cases:
- file missing → `return null`
- file exists, parses as JSON, has all required fields → return it
- file exists but unparseable, or parses but is missing required fields → throw with explicit reason in the message

`compareProfile` checks `schemaVersion / embeddingProvider / embeddingModel / embeddingDim`. Ignores `createdAt / updatedAt`. Returns `{ match: false, reasons: ['embeddingModel: stored "bge-m3", current "nomic-embed-text"', ...] }` on diff.

### New File: `electron/embedding/indexProfile.test.js`

CommonJS, `node --test`, runs as part of `npm run test:embedding` (existing script picks up `electron/embedding/*.test.js` automatically).

Test cases:

1. `readProfile` returns `null` when file is absent.
2. `readProfile` throws when JSON is unparseable; error message identifies the file.
3. `readProfile` throws when JSON is parseable but is missing a required field.
4. `writeProfile` then `readProfile` returns the same profile (round-trip).
5. `writeProfile` is atomic — when the rename step is forced to fail (test mocks `fs.renameSync` to throw), no `index-profile.json.tmp` is left behind on disk.
6. `compareProfile` returns `{ match: true, reasons: [] }` when stored and current agree on all four fields.
7. `compareProfile` returns mismatch with a specific reason for each of: `embeddingProvider`, `embeddingModel`, `embeddingDim`, `schemaVersion`.
8. `compareProfile` ignores `createdAt` / `updatedAt` differences.

Tests use `os.tmpdir()` + `fs.mkdtempSync` per case, with `try/finally` cleanup.

### Modified File: `electron/embedding/vectorTableSchema.js`

Adds a sibling validator. The existing `validateVectorTableDimension` is unchanged.

```js
async function validateVectorTableColumns(table, tableName, requiredColumns, vectorStoreDirectory) {
  const schema = await table.schema()
  const present = new Set(schema.fields.map(f => f.name))
  const missing = requiredColumns.filter(col => !present.has(col))

  if (missing.length) {
    throw new Error(
      `LanceDB table ${tableName} is missing required columns: ${missing.join(', ')}.\n` +
      `This table was built with an older schema. Delete the directory below and restart the app to rebuild:\n` +
      `  ${vectorStoreDirectory}`
    )
  }
}

module.exports = {
  validateVectorTableDimension,
  validateVectorTableColumns,
}
```

The `vectorStoreDirectory` is threaded through so the error message can name the exact path the user must delete. Without it, the error would only say "delete the LanceDB directory" without telling the developer where it is.

### New File: `electron/embedding/vectorTableSchema.test.js`

`node --test`, CommonJS, picked up by `test:embedding`.

Test cases:

1. `validateVectorTableColumns` does not throw when all required columns are present in the stub schema.
2. `validateVectorTableColumns` throws when one column is missing; error message contains the missing column name and the supplied path.
3. `validateVectorTableColumns` throws and lists every missing column when multiple are absent.
4. `validateVectorTableDimension` does not throw when dimensions match (regression baseline).
5. `validateVectorTableDimension` throws when dimensions differ (regression baseline).

Tests build stub `table` objects:

```js
const stubTable = (fields) => ({
  schema: async () => ({ fields }),
})
```

### Modified File: `electron/RagVector.js`

Three changes inside `initialize()`:

1. **Schema for new tables**: when `createEmptyTable("rag_vectors", schema)` is called (i.e., the table did not exist), use the new 11-column schema:
   ```js
   const schema = new arrow.Schema([
     new arrow.Field("vector",
       new arrow.FixedSizeList(embeddingDimension,
         new arrow.Field("item", new arrow.Float32(), true)), true),
     new arrow.Field("text",          new arrow.Utf8(), true),
     new arrow.Field("noteid",        new arrow.Utf8(), true),
     new arrow.Field("source",        new arrow.Utf8(), true),
     new arrow.Field("timestamp",     new arrow.Int64(), true),
     new arrow.Field("chunkindex",    new arrow.Int32(), true),
     new arrow.Field("chunkid",       new arrow.Utf8(), true),
     new arrow.Field("headingpath",
       new arrow.List(new arrow.Field("item", new arrow.Utf8(), true)), true),
     new arrow.Field("blocktype",     new arrow.Utf8(), true),
     new arrow.Field("tokenestimate", new arrow.Int32(), true),
     new arrow.Field("contenthash",   new arrow.Utf8(), true),
   ])
   ```

2. **Existing table validation** (when `openedExistingTable === true`), check in this order:
   - `validateVectorTableDimension(table, "rag_vectors", embeddingDimension)` — existing check, unchanged
   - `validateVectorTableColumns(table, "rag_vectors", REQUIRED_NEW_COLUMNS, this.vectorStoreDirectory)` — new
   - profile sidecar comparison — new:
     ```js
     const stored = readProfile(this.vectorStoreDirectory)
     const current = {
       schemaVersion: 2,
       embeddingProvider: 'ollama',
       embeddingModel: this.embeddings.config.model,
       embeddingDim: embeddingDimension,
     }
     if (stored === null) {
       // table existed without sidecar (e.g. pre-spec dev state with already-correct schema)
       writeProfile(this.vectorStoreDirectory, { ...current, createdAt: now, updatedAt: now })
     } else {
       const cmp = compareProfile(stored, current)
       if (!cmp.match) {
         throw new Error(buildProfileMismatchMessage(cmp.reasons, this.vectorStoreDirectory))
       }
     }
     ```
   The constant `REQUIRED_NEW_COLUMNS = ['chunkid', 'headingpath', 'blocktype', 'tokenestimate', 'contenthash']` is declared at the top of `RagVector.js`.

3. **Profile sidecar on table creation** (when `openedExistingTable === false`):
   ```js
   const now = new Date().toISOString()
   writeProfile(this.vectorStoreDirectory, {
     schemaVersion: 2,
     embeddingProvider: 'ollama',
     embeddingModel: this.embeddings.config.model,
     embeddingDim: embeddingDimension,
     createdAt: now,
     updatedAt: now,
   })
   ```

`performRAG`'s result mapper is widened to include the new metadata:

```js
return [
  {
    pageContent: item.text,
    metadata: {
      noteId:        item.noteid,
      source:        item.source,
      timestamp:     item.timestamp,
      chunkIndex:    item.chunkindex,
      chunkId:       item.chunkid,
      headingPath:   item.headingpath || [],
      blockType:     item.blocktype,
      tokenEstimate: item.tokenestimate,
      contentHash:   item.contenthash,
    },
  },
  item._distance,
]
```

The `headingPath || []` guard is defensive in case LanceDB returns null for the list field. Old camelCase field names are preserved on the renderer side; nothing in the IPC contract changes for existing consumers.

### Modified File: `electron/workers/vectorWorker.js`

The `records = docs.map(...)` block expands from six fields to eleven:

```js
const records = docs.map((doc, index) => ({
  vector:        allVectors[index],
  text:          doc.pageContent,
  noteid:        doc.metadata.noteId.toString(),
  source:        doc.metadata.source,
  timestamp:     doc.metadata.timestamp,
  chunkindex:    doc.metadata.chunkIndex,
  chunkid:       doc.metadata.chunkId,
  headingpath:   Array.isArray(doc.metadata.headingPath) ? doc.metadata.headingPath : [],
  blocktype:     doc.metadata.blockType,
  tokenestimate: doc.metadata.tokenEstimate,
  contenthash:   doc.metadata.contentHash,
}))
```

The `Array.isArray` guard prevents a non-array `headingPath` from corrupting LanceDB's List<Utf8> column; a missing or malformed path becomes an empty array.

No other changes to the worker.

### Files Not Modified

- `src/rag/chunking/tiptapChunker.js` — output contract is correct already.
- `src/store/ragStore.js` — produces the full 9-field metadata already; no IPC contract change.
- `electron/noteVector.js` / `electron/chatVector.js` — out of scope.
- `electron/embedding/ollamaEmbeddings.js` — unaffected.

## Data Schema

### LanceDB Table `rag_vectors`

Eleven columns. New columns are marked NEW.

| Column | Arrow Type | Notes |
|---|---|---|
| `vector` | `FixedSizeList<Float32, dim>` | Existing, dim depends on model |
| `text` | `Utf8` | Existing, full chunk pageContent (heading prefix + body) |
| `noteid` | `Utf8` | Existing |
| `source` | `Utf8` | Existing |
| `timestamp` | `Int64` | Existing |
| `chunkindex` | `Int32` | Existing |
| `chunkid` | `Utf8` | NEW. e.g. `note-1:0003:9d5d1f83` |
| `headingpath` | `List<Utf8>` | NEW. e.g. `['Project', 'RAG', 'Embedding']`. Empty placeholder strings allowed when heading levels are skipped (see chunker spec). |
| `blocktype` | `Utf8` | NEW. One of: `paragraph`, `list`, `code`, `table`, `blockquote` |
| `tokenestimate` | `Int32` | NEW |
| `contenthash` | `Utf8` | NEW. SHA-256 prefix, 8 hex chars |

### Sidecar `index-profile.json`

Lives at `<vectorStoreDirectory>/index-profile.json` (e.g., `~/Library/Application Support/<app>/LanceDB/ragVectorStore/index-profile.json`).

```json
{
  "schemaVersion": 2,
  "embeddingProvider": "ollama",
  "embeddingModel": "bge-m3",
  "embeddingDim": 1024,
  "createdAt": "2026-05-06T12:00:00.000Z",
  "updatedAt": "2026-05-06T12:00:00.000Z"
}
```

`schemaVersion` starts at `2`. Version `1` (implicit) is the pre-spec six-column schema; nothing actually carries that version, but reserving it makes future migrations clearer.

## Data Flow

### Initialize (`RagVector.initialize`)

```text
1. embeddings = createOllamaEmbeddings(config)
2. db = lancedb.connect(vectorStoreDirectory)
3. dim = await embeddings.embedQuery("测试文本").length
4. try open table "rag_vectors":
     hit  → openedExistingTable = true
     miss → create empty table with 11-column schema
5. if openedExistingTable:
     a. validateVectorTableDimension(table, "rag_vectors", dim)
     b. validateVectorTableColumns(table, "rag_vectors",
                                   REQUIRED_NEW_COLUMNS,
                                   vectorStoreDirectory)
     c. stored = readProfile(vectorStoreDirectory)
        current = { schemaVersion: 2, provider, model, dim }
        if stored is null:
          writeProfile(vectorStoreDirectory, {...current, createdAt, updatedAt})
        else:
          cmp = compareProfile(stored, current)
          if !cmp.match: throw with cmp.reasons + path-to-delete
   if !openedExistingTable:
     writeProfile(vectorStoreDirectory, {...current, createdAt, updatedAt})
```

Order matters: dim check is cheapest, schema column check is mid, profile check involves file IO. Any failure aborts the rest.

### Ingest

```text
[Renderer]
  ragStore.addDocumentToVectorStore(noteId)
    └── chunks = chunkTipTapDocument(noteContent, { noteId, source, timestamp })
        docs = chunks.map → { pageContent, metadata: 9 fields }
        IPC: addDocumentToVectorStore(docs)

[Main]
  RagVector.addDocuments(docs) → spawn worker

[Worker] vectorWorker.processDocuments
  embed pageContent (batch=5)
  records = docs.map → 11-column shape
  table.add(records)
```

The renderer-side metadata uses camelCase; the worker maps to lowercased LanceDB columns at the point of `table.add`. This mapping happens in exactly one place — `vectorWorker.js`'s `records = docs.map(...)` — so changing column names in the future requires a one-file edit.

### Retrieval

```text
RagVector.performRAG(query, k, noteId?)
  queryVector = embeddings.embedQuery(query)
  search = table.search(queryVector).distanceType("cosine").limit(k)
  if noteId: search.where(`noteid = "${noteId}"`)
  results = await search.toArray()
  return results.map(item => [
    { pageContent: item.text,
      metadata: { noteId, source, timestamp, chunkIndex,
                  chunkId, headingPath, blockType,
                  tokenEstimate, contentHash } },
    item._distance
  ])
```

## Error Handling

All new failures surface during `RagVector.initialize` and are reported as plain `throw new Error(...)`. The error messages follow a consistent template: explanation, optional structured diff, then the literal directory path the developer must delete.

### Schema column missing

```
LanceDB table rag_vectors is missing required columns: chunkid, headingpath, blocktype, tokenestimate, contenthash.
This table was built with an older schema. Delete the directory below and restart the app to rebuild:
  /Users/<user>/Library/Application Support/<app>/LanceDB/ragVectorStore
```

Source: `validateVectorTableColumns` in `vectorTableSchema.js`.

### Profile mismatch

```
rag_vectors index profile does not match current embedding configuration.
Differences:
  - embeddingModel: stored "bge-m3", current "nomic-embed-text"
  - embeddingDim:   stored 1024, current 768
Delete the directory below and restart the app to rebuild:
  /Users/<user>/Library/Application Support/<app>/LanceDB/ragVectorStore
```

Source: `RagVector.initialize` after `compareProfile` returns `match: false`.

### Sidecar corrupted

```
rag_vectors index profile at /Users/.../index-profile.json is corrupted: <reason>.
Delete the directory below and restart the app to rebuild:
  /Users/<user>/Library/Application Support/<app>/LanceDB/ragVectorStore
```

Source: `readProfile` in `indexProfile.js`. `<reason>` is "Unexpected token..." (JSON parse error) or "missing required field 'embeddingModel'" (validation error).

`readProfile` distinguishes:
- file absent → returns `null` (legitimate "no sidecar yet" state, not an error)
- file present but unparseable → throws
- file present and parsed but missing required fields → throws

### Existing failure modes (unchanged)

- `validateVectorTableDimension` — existing, kept verbatim. Still the first check in `initialize`.
- `createOllamaEmbeddings` failures (Ollama unreachable, model not pulled) — existing.
- vectorWorker exceptions — existing `'error'` message handling preserved.
- LanceDB connection failure — existing top-level catch in `initialize`.

### Boundary case: existing table without sidecar

If `openedExistingTable === true`, dim check passes, column check passes, but `readProfile` returns `null`, the implementation calls `writeProfile` to create a sidecar from the live config. This handles dev environments that already have a correctly-schemed table from manual experimentation. No error.

## Testing Strategy

### Automated tests

Two new test files. Both run under the existing `test:embedding` script (`node --test electron/embedding/*.test.js`); no new npm script needed.

**`electron/embedding/indexProfile.test.js`** — covers the pure module exhaustively:

1. `readProfile` returns `null` when file absent.
2. `readProfile` throws on unparseable JSON; error names the file.
3. `readProfile` throws when JSON parses but required fields are missing.
4. `writeProfile` round-trips through `readProfile`.
5. `writeProfile` is atomic — when `fs.renameSync` is mocked to throw, no `.tmp` file is left behind.
6. `compareProfile` returns `{ match: true, reasons: [] }` when fields agree.
7. `compareProfile` returns mismatch with a specific reason for each of: `embeddingProvider`, `embeddingModel`, `embeddingDim`, `schemaVersion`.
8. `compareProfile` ignores `createdAt` / `updatedAt`.

Tests use `os.tmpdir()` + `fs.mkdtempSync` per case with `try/finally` cleanup.

**`electron/embedding/vectorTableSchema.test.js`** — new, also picked up by `test:embedding`:

1. `validateVectorTableColumns` passes when all required columns are present.
2. Throws when one column missing; error names the column and the supplied path.
3. Throws and lists every missing column when multiple are absent.
4. `validateVectorTableDimension` passes when dimensions match (regression baseline).
5. `validateVectorTableDimension` throws when dimensions differ (regression baseline).

Stub table:

```js
const stubTable = (fields) => ({
  schema: async () => ({ fields }),
})
```

### Manual smoke test

`RagVector.js` and `vectorWorker.js` are not unit-tested directly because they depend on Electron's `app` module, the LanceDB native binding, and a live Ollama instance. The change is verified manually before merging:

```text
1. Reset dev index:
   rm -rf "$HOME/Library/Application Support/<app-name>/LanceDB/ragVectorStore"

2. Launch:
   npm run electron:dev
   Expected: console shows "未找到RAG向量存储表，创建新的RAG向量存储表"
   Expected: index-profile.json appears on disk with current model/dim

3. Index a test note containing H1, H2, paragraph, list, and codeBlock.

4. Trigger a RAG query in-app.
   Open DevTools.
   Inspect the result: metadata should include chunkId, headingPath, blockType,
   tokenEstimate, contentHash, plus the existing four fields.

5. Manually edit index-profile.json — change embeddingModel to a fake value.
   Restart app.
   Expected: startup throws profile-mismatch error naming the model diff and
             the directory to delete.

6. Verify dim mismatch regression:
   In settings, switch embedding model to one with a different dim
   (e.g., nomic-embed-text → 768 if currently using bge-m3 → 1024).
   Restart.
   Expected: startup throws dim-mismatch error (existing behavior, must still
             fire correctly under the new code paths).
```

### Out of scope for testing

- LanceDB integration tests (require Electron app context).
- vectorWorker end-to-end tests (same).
- IPC chain e2e tests (require running app).

These are deferred to a future "E2E test infrastructure" spec.

## Success Criteria

- `electron/embedding/indexProfile.js` exists with `readProfile / writeProfile / compareProfile`.
- `electron/embedding/indexProfile.test.js` and `electron/embedding/vectorTableSchema.test.js` exist and pass under `npm run test:embedding`.
- `validateVectorTableColumns` exists in `vectorTableSchema.js` and is called from `RagVector.initialize`.
- New tables built by `RagVector.initialize` use the 11-column schema.
- `vectorWorker.js` writes all 11 columns; the five new fields land in LanceDB.
- `performRAG` returns metadata with all nine renderer-side fields.
- Existing `test:rag` (18 tests), `test:ai-generation` (19 tests), and `test:embedding` (12 + new) suites all pass.
- `npm run build` continues to succeed without `node:`-prefix errors.
- Manual smoke test (above) passes end-to-end on macOS.
- Throw-on-mismatch error messages contain the literal LanceDB directory path.

## Future Follow-Ups

After this phase, the persisted metadata enables:

1. **Citation UI**: render `[chunk_id]` markers in LLM answers; map back to `noteId / headingPath / chunkIndex` and surface a "jump to source" action in the renderer.
2. **contentHash-based incremental indexing cache**: in `vectorWorker.js`, before re-embedding, query `chunkid` + `contenthash` for the noteId; only embed chunks whose hash changed.
3. **Index-rebuild flow**: replace the throw-on-mismatch with a structured payload that the renderer can catch; show a "Rebuild RAG index" dialog with progress, cancel, and atomic recovery.
4. **Apply `indexProfile` to `noteVector` and `chatVector`**: the module is already shape-compatible; each table just needs `validateVectorTableColumns` (or just dim+profile) in its `initialize`.
5. **Vue SFC chunker dedup**: replace the local `extractAllTextContent` copies in `TagsSection.vue / SummarySection.vue / FlashcardsSection.vue` with calls to `chunkTipTapDocument` (or a `flattenTipTap` companion that doesn't chunk, just produces structured plain text).
6. **Heading-aware retrieval boosting**: with `headingpath` and `blocktype` persisted, retrieval can boost matches under specific headings or filter to specific block types ("only search inside code blocks").
