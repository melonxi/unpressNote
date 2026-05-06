# RAG Structured Chunking Design

> Status: Approved design
> Date: 2026-05-06
> Scope: First productization step for the current RAG pipeline

## Goal

Build a small, testable RAG retrieval foundation by replacing the inline chunking logic in `src/store/ragStore.js` with a focused TipTap structured chunker, while keeping the existing Electron/LanceDB vector ingestion contract intact.

This is not a full RAG productization pass. It is the first safe slice: better chunks, stable metadata, tests, and a baseline evaluation entry point.

## Current Context

The current RAG path is:

1. `src/store/ragStore.js` loads a note through `noteStore.getNoteContent(noteId)`.
2. `ragStore` recursively extracts text from TipTap JSON with `extractAllTextContent()`.
3. `ragStore` chunks text with `splitDocumentIntoChunks()`.
4. It maps chunks into:

```js
{
  pageContent: chunk,
  metadata: {
    noteId,
    source: 'your_app_name',
    timestamp: Date.now(),
    chunkIndex: index
  }
}
```

5. Renderer sends those docs to Electron through `window.electronAPI.addDocumentToVectorStore(docs)`.
6. Electron worker embeds `pageContent` with Ollama and stores the existing fields in LanceDB.

Problems:

- Chunking is embedded in a Pinia store, so it is hard to test independently.
- Heading hierarchy is shallow and fragile.
- List/code/table semantics are not explicitly represented.
- Metadata is too thin for future citation, rerank, evaluation, and index lifecycle work.
- The current approach cannot produce stable `chunkId` / `contentHash` values.

## Non-Goals

This phase will not:

- Change LanceDB schema.
- Add new Electron vector table columns.
- Rebuild existing indexes automatically.
- Add hybrid retrieval, RRF, rerank, citation UI, or source highlighting.
- Add a production evaluation framework that calls real Ollama/LanceDB.
- Move RAG work to UtilityProcess.

## Proposed Architecture

Add a pure chunking module:

```text
src/rag/chunking/tiptapChunker.js
```

Responsibilities:

- Accept TipTap JSON and note-level metadata.
- Walk the TipTap document tree.
- Preserve heading hierarchy.
- Convert supported block types into chunkable semantic units.
- Merge nearby units into chunks with simple token estimation.
- Produce stable metadata for each chunk.

Keep `ragStore` as orchestration:

- Fetch note content.
- Call the chunker.
- Convert chunks back to the current Electron ingestion contract.
- Send docs to `window.electronAPI.addDocumentToVectorStore(docs)`.

Add tests:

```text
src/rag/chunking/tiptapChunker.test.js
```

Add baseline evaluation scaffold:

```text
docs/rag/eval/baseline-questions.json
scripts/rag-eval-baseline.js
```

The baseline script is intentionally lightweight in this phase. It validates the question fixture format and produces a deterministic summary. Future phases can replace the placeholder retrieval portion with real `performRAG()` calls or direct LanceDB retrieval.

## Chunk Data Model

The chunker returns:

```js
{
  chunkId: 'note-123:0003:9d5d1f83',
  chunkIndex: 3,
  pageContent: '## Architecture\nThe RAG pipeline uses structured chunks for retrieval.',
  metadata: {
    noteId: 'note-123',
    chunkId: 'note-123:0003:9d5d1f83',
    chunkIndex: 3,
    headingPath: ['Project Notes', 'Architecture'],
    blockType: 'paragraph',
    tokenEstimate: 86,
    contentHash: '9d5d1f83',
    source: 'note',
    timestamp: 1778064000000
  }
}
```

### Metadata Fields

| Field | Purpose |
|---|---|
| `noteId` | Links chunk to the source note |
| `chunkId` | Stable local chunk identity for future citation/eval |
| `chunkIndex` | Ordering inside the note |
| `headingPath` | Source hierarchy for prompt context and future citation |
| `blockType` | Dominant semantic block type |
| `tokenEstimate` | Lightweight sizing metric |
| `contentHash` | Detect changed chunk content |
| `source` | Current value: `note` |
| `timestamp` | Existing ingestion compatibility |

`chunkId` should be deterministic for the same note id, chunk index, and content hash:

```text
<noteId>:<zero-padded-chunkIndex>:<contentHash>
```

## Chunking Behavior

### Supported TipTap Nodes

The first version should support:

- `doc`
- `heading`
- `paragraph`
- `bulletList`
- `orderedList`
- `listItem`
- `codeBlock`
- `blockquote`
- `table`
- `tableRow`
- `tableHeader`
- `tableCell`
- `text`
- `hardBreak`

Unknown nodes with `content` should be traversed. Unknown leaf nodes without text should be ignored.

### Heading Handling

Heading nodes update `headingPath`.

Example:

```js
[
  { type: 'heading', attrs: { level: 1 }, text: 'Project' },
  { type: 'heading', attrs: { level: 2 }, text: 'RAG' }
]
```

produces:

```js
headingPath: ['Project', 'RAG']
```

Chunks should include heading context in `pageContent` so retrieval has enough local context:

```text
# Project
## RAG

The pipeline uses structured chunks for retrieval.
```

### Block Handling

- Paragraphs become paragraph units.
- Lists become list units with list item text joined using newline bullets.
- Code blocks become code units and should not be split internally in v1.
- Tables become table units rendered as compact text rows.
- Empty blocks are ignored.

### Sizing

Use a lightweight token estimate:

```js
Math.ceil(text.length / 4)
```

Defaults:

```js
{
  maxTokens: 500,
  overlapTokens: 60,
  source: 'note'
}
```

V1 can avoid complex overlap implementation if it would make chunks unstable. The important behavior is deterministic, structure-aware chunks. If overlap is included, it must not duplicate chunk ids unpredictably.

## Rag Store Integration

Modify `src/store/ragStore.js`:

- Remove or stop using inline `extractAllTextContent()` and `splitDocumentIntoChunks()`.
- Import the new chunker.
- In `addDocumentToVectorStore(noteId)`, call:

```js
const chunks = chunkTipTapDocument(noteContent, {
  noteId,
  source: 'note',
  timestamp: Date.now()
})
```

- Map chunks to current Electron docs:

```js
const docs = chunks.map(chunk => ({
  pageContent: chunk.pageContent,
  metadata: {
    noteId: chunk.metadata.noteId,
    chunkId: chunk.metadata.chunkId,
    chunkIndex: chunk.metadata.chunkIndex,
    headingPath: chunk.metadata.headingPath,
    blockType: chunk.metadata.blockType,
    tokenEstimate: chunk.metadata.tokenEstimate,
    contentHash: chunk.metadata.contentHash,
    noteId,
    source: chunk.metadata.source,
    timestamp: chunk.metadata.timestamp,
    chunkIndex: chunk.metadata.chunkIndex
  }
}))
```

The Electron worker currently only persists `noteId`, `source`, `timestamp`, and `chunkIndex`. Extra metadata can safely travel through the renderer contract for future phases, but no Electron schema change is required in this phase.

Keep exporting `extractAllTextContent` only if existing consumers need it. Current known use is local to `ragStore`, so the implementation plan should verify with `rg` before removing it from the return object.

## Baseline Evaluation Scaffold

Add:

```text
docs/rag/eval/baseline-questions.json
```

Example shape:

```json
[
  {
    "id": "rag-001",
    "question": "这个项目的 RAG embedding 使用什么模型？",
    "expectedNoteIds": [],
    "expectedChunkIds": [],
    "mustCite": true
  }
]
```

Add:

```text
scripts/rag-eval-baseline.js
```

V1 behavior:

- Load the JSON file.
- Validate each item has `id`, `question`, `expectedNoteIds`, `expectedChunkIds`, and `mustCite`.
- Print a deterministic summary:

```text
RAG baseline questions: 1
Ready for retrieval evaluation: 1
```

This gives the project a stable command and data shape before wiring real retrieval metrics.

## Package Scripts

Add scripts:

```json
{
  "test:rag": "node --test src/rag/**/*.test.js",
  "eval:rag:baseline": "node scripts/rag-eval-baseline.js"
}
```

## Testing Requirements

Chunker tests should cover:

1. Heading path preservation.
2. Paragraph chunk generation.
3. List rendering.
4. Code block rendering without internal splitting.
5. Table rendering.
6. Empty document returns an empty array.
7. Stable `chunkId` and `contentHash` for same input.
8. Different content produces different `contentHash`.

Regression verification:

```bash
npm run test:rag
npm run eval:rag:baseline
npm run test:embedding
npm run test:ai-generation
npm run build
```

## Success Criteria

- `ragStore` no longer owns the chunking algorithm.
- Chunker is pure, deterministic, and independently tested.
- Existing vector ingestion still works with `pageContent + metadata`.
- Baseline eval command exists and validates fixture format.
- No LanceDB schema change is introduced.
- No new AI model provider is introduced.
- Existing embedding and generation tests continue to pass.

## Future Follow-Ups

After this phase:

1. Persist richer chunk metadata into LanceDB or a sidecar metadata store.
2. Add explicit index version and embedding profile lifecycle.
3. Implement index rebuild UI.
4. Add hybrid retrieval with RRF.
5. Add citation-aware generation and source jumping.
6. Replace baseline scaffold with real Recall@k / MRR measurement.
