# RAG Evaluation and Retrieval Trace Design

> Status: Draft
> Date: 2026-05-07
> Scope: Add a real retrieval evaluation loop and traceable retrieval core for the local RAG pipeline, without adding generation, citation UI, hybrid retrieval, or rerank yet.

## Goal

Build the next product-grade RAG foundation slice: a repeatable way to run retrieval against the existing LanceDB RAG index, measure whether the expected chunks/notes are found, and inspect why each query succeeded or failed.

This is primarily for engineering credibility and interview storytelling. The project already has structured TipTap chunking, Ollama embeddings, LanceDB storage, and persisted chunk metadata. The next missing proof point is:

```text
Given a curated question set, can this RAG pipeline retrieve the right knowledge, and can we explain the retrieval path?
```

The output should let us say:

- what query was evaluated,
- which embedding profile/index was used,
- which chunks were retrieved,
- whether expected `chunkId` or `noteId` targets were hit,
- how ranking performed through Recall@k and MRR,
- how long embedding and search took,
- which failures need chunking, indexing, query, or future hybrid/rerank work.

## Current Context

The current RAG stack after the metadata persistence work is:

1. `src/rag/chunking/tiptapChunker.js` produces structured chunks with:
   - `chunkId`
   - `headingPath`
   - `blockType`
   - `tokenEstimate`
   - `contentHash`
2. `src/store/ragStore.js` sends `{ pageContent, metadata }` docs to Electron.
3. `electron/workers/vectorWorker.js` embeds chunks with Ollama and writes the 11-column `rag_vectors` table.
4. `electron/RagVector.js` validates table dimension/metadata/profile, then `performRAG(query, k, noteId?)` returns `[document, distance]` tuples with full chunk metadata.
5. `src/store/docChatStore.js` still consumes RAG results by joining `doc.pageContent` into a plain context string. It does not use retrieval traces, citations, or scores yet.

There is already a small scaffold:

- `docs/rag/eval/baseline-questions.json`
- `scripts/rag-eval-baseline.js`
- package script `eval:rag:baseline`

That scaffold validates fixture shape only. It does not run real retrieval, compute metrics, or write a report.

## Non-Goals

This phase will **not**:

- Generate final answers or evaluate answer faithfulness.
- Add citation-aware prompts or citation UI.
- Add click-to-source, block highlighting, or frontend source panels.
- Add hybrid retrieval, RRF, BM25/FlexSearch fusion, query rewrite, or rerank.
- Add a new vector database.
- Move RAG work to `UtilityProcess`.
- Build an automated dataset from user notes.
- Require CI to have Ollama, LanceDB user data, or a populated local note index.
- Change chunking behavior or LanceDB schema.
- Implement embedding cache or index rebuild UX.

The point is to create the measurement harness first. Hybrid retrieval, rerank, and citations should become measurable follow-up work instead of subjective changes.

## Proposed Architecture

```text
┌────────────────────────────── Existing App ──────────────────────────────┐
│ Renderer                                                                 │
│  ragStore.performRAG(query, k, noteId?)                                  │
└───────────────────────────────┬──────────────────────────────────────────┘
                                ▼
┌──────────────────────── electron/RagVector.js ───────────────────────────┐
│  initialize() validates index/profile                                    │
│  performRAG() delegates retrieval to shared retrieval core               │
└───────────────────────────────┬──────────────────────────────────────────┘
                                ▼
┌────────────── electron/rag/retrieval/vectorRetriever.js ─────────────────┐
│  retrieveVectorCandidates({ query, k, noteId, table, embeddings })       │
│    - embed query                                                         │
│    - run LanceDB search                                                  │
│    - map results to standard candidates                                  │
│    - collect trace timings and candidate metadata                        │
└───────────────────────────────┬──────────────────────────────────────────┘
                                ▼
┌──────────────── scripts/rag-eval-retrieval.js ───────────────────────────┐
│  reads docs/rag/eval/baseline-questions.json                             │
│  opens the same LanceDB RAG table                                        │
│  uses same Ollama embedding adapter                                      │
│  computes Recall@k / MRR / latency                                       │
│  writes docs/rag/eval/latest-report.json                                 │
└──────────────────────────────────────────────────────────────────────────┘
```

Key design choice: extract a small retrieval core that is independent of Electron `app`. `RagVector.js` can use it at runtime, and the eval CLI can use it in plain Node. This avoids duplicating retrieval logic and keeps evaluation honest.

## Components

### New File: `electron/rag/retrieval/vectorRetriever.js`

CommonJS, no Electron `app` import.

Responsibilities:

- Accept a live LanceDB table and embedding adapter.
- Embed the query.
- Run the current vector search path:
  - cosine distance,
  - limit `k`,
  - optional `noteId` filter.
- Return standard candidates and trace.

Proposed API:

```js
async function retrieveVectorCandidates({
  query,
  k = 5,
  noteId = null,
  table,
  embeddings,
  now = () => Date.now(),
}) {
  // returns:
  // {
  //   candidates: Candidate[],
  //   trace: RetrievalTrace,
  // }
}
```

Candidate shape:

```js
{
  rank: 1,
  distance: 0.1234,
  displaySimilarity: 0.8766,
  pageContent: '# RAG\n\nThe project uses Ollama /api/embed for local embeddings.',
  metadata: {
    noteId: 'note-1',
    source: 'note',
    timestamp: 1778064000000,
    chunkIndex: 3,
    chunkId: 'note-1:0003:9d5d1f83',
    headingPath: ['Project', 'RAG'],
    blockType: 'paragraph',
    tokenEstimate: 86,
    contentHash: '9d5d1f83'
  }
}
```

`displaySimilarity` is only a report/UI readability convenience:

```js
displaySimilarity = 1 - distance
```

The raw LanceDB `_distance` remains available as `distance`. **Do not use `displaySimilarity` to sort, rank, or compute retrieval metrics.** Recall@k and MRR must use the candidate order returned by LanceDB. This avoids treating a convenience value as a canonical similarity score across possible LanceDB distance implementations.

`vectorRetriever.js` must derive candidates from the existing tuple mapper instead of re-implementing metadata mapping:

```js
const [document, distance] = mapRagSearchResultItem(row)
const candidate = {
  rank,
  distance,
  displaySimilarity: 1 - distance,
  pageContent: document.pageContent,
  metadata: document.metadata,
}
```

`vectorRetriever.js` must reuse `mapRagSearchResultItem` and `normalizeHeadingPath` from `electron/embedding/ragVectorIndex.js`. This keeps app retrieval, CLI eval, and future schema changes on one metadata mapping path.

The optional `noteId` filter is now a wider CLI boundary. `retrieveVectorCandidates()` must validate `noteId` before interpolating it into a LanceDB `where()` string. Allowed characters:

```text
A-Z a-z 0-9 _ - :
```

Invalid values should throw:

```text
noteId contains unsupported characters for RAG retrieval filter
```

Trace shape:

```js
{
  traceId: 'rt-20260507-rag-001',
  query: '当前项目的 RAG embedding 使用什么接入方式？',
  k: 5,
  noteId: null,
  embedding: {
    provider: 'ollama',
    model: 'bge-m3',
    dim: 1024
  },
  timings: {
    embedMs: 42,
    searchMs: 18,
    totalMs: 60
  },
  candidates: [
    {
      rank: 1,
      noteId: 'note-1',
      chunkId: 'note-1:0003:9d5d1f83',
      headingPath: ['Project', 'RAG'],
      blockType: 'paragraph',
      distance: 0.1234,
      displaySimilarity: 0.8766,
      contentHash: '9d5d1f83',
      preview: '# RAG The project uses Ollama /api/embed for local embeddings.'
    }
  ]
}
```

Trace intentionally stores previews, not full chunk content, by default. The eval report can include enough context for debugging without dumping a user’s entire knowledge base into report files.

Preview rule:

```text
collapse all whitespace to single spaces, trim, then truncate to 200 characters
```

If truncated, append `...`. The implementation should use a named constant such as `TRACE_PREVIEW_MAX_CHARS = 200`.

Trace id rule:

```js
traceId = `rt-${yyyymmdd}-${question.id}`
```

For runtime app calls without a question id, use a generated id with the same prefix, for example `rt-${yyyymmdd}-${Date.now()}`.

### Modified File: `electron/RagVector.js`

`performRAG(query, k, noteId?)` should delegate to `retrieveVectorCandidates()` and keep the existing return contract:

```js
return candidates.map(candidate => [
  {
    pageContent: candidate.pageContent,
    metadata: candidate.metadata,
  },
  candidate.distance,
])
```

This keeps current renderer code working while ensuring app retrieval and CLI evaluation share the same retrieval path.

Optional but useful: store the last trace in memory for developer inspection:

```js
this.lastRetrievalTrace = trace
```

This is a single value overwritten on each retrieval call, not a growing trace buffer.

No new IPC is required in this phase. A later observability/UI spec can expose traces.

### New File: `electron/rag/retrieval/retrievalMetrics.js`

Pure CommonJS metric helpers.

Input:

```js
{
  question,
  candidates,
  k
}
```

Question shape:

```js
{
  id: 'rag-001',
  question: '当前项目的 RAG embedding 使用什么接入方式？',
  expectedNoteIds: ['note-rag-architecture'],
  expectedChunkIds: ['note-rag-architecture:0002:abcd1234'],
  expectedAnswerPoints: ['Ollama /api/embed', 'bge-m3'],
  mustCite: true
}
```

Metric rules:

- If `expectedChunkIds.length > 0`, relevance is chunk-level.
- Else if `expectedNoteIds.length > 0`, relevance is note-level.
- Else the question is `unscored` but still traced.
- `Recall@k = relevantRetrieved / relevantExpected`.
- `MRR = 1 / firstRelevantRank`, or `0` if no relevant candidate appears.
- When no relevant candidate appears, `firstRelevantRank = null`.
- `hit = true` when at least one relevant candidate is retrieved.

Per-question metric output:

```js
{
  id: 'rag-001',
  scored: true,
  relevanceType: 'chunk',
  hit: true,
  recallAtK: 0.5,
  mrr: 1,
  firstRelevantRank: 1,
  expectedCount: 2,
  retrievedRelevantCount: 1,
  missingExpectedChunkIds: ['note-1:0004:cafe1234'],
  missingExpectedNoteIds: []
}
```

Aggregate output:

```js
{
  questions: 20,
  scoredQuestions: 18,
  unscoredQuestions: 2,
  hitRateAtK: 0.78,
  recallAtK: 0.72,
  mrr: 0.51,
  latency: {
    p50Ms: 132,
    p95Ms: 280,
    maxMs: 410
  }
}
```

Aggregate metric rules:

- `hitRateAtK`, `recallAtK`, and `mrr` are macro-averages over scored questions only.
- `recallAtK` is `mean(question.metrics.recallAtK)`, not a micro-average across all expected IDs.
- `mrr` is `mean(question.metrics.mrr)`.
- Unscored questions contribute to `questions` and `unscoredQuestions`, but not to quality denominators.
- Latency percentiles use nearest-rank: `sorted[Math.ceil(p * n) - 1]`.
- If there are no scored questions, quality metrics should be `null` rather than `0`, so the report does not imply poor retrieval where no ground truth exists.

### Modified File: `docs/rag/eval/baseline-questions.json`

Keep the file, but formalize it as the golden retrieval fixture.

Rules:

- `id`: stable string.
- `question`: user-like natural language query.
- `expectedNoteIds`: array. Can be empty only when `expectedChunkIds` is filled or the question is intentionally unscored.
- `expectedChunkIds`: array. Preferred when stable chunk IDs are known.
- `expectedAnswerPoints`: optional array of strings. Stored for future answer eval, ignored by retrieval metrics in this phase.
- `mustCite`: boolean. Stored for future citation eval, ignored by retrieval metrics in this phase.
- `tags`: optional array, e.g. `['architecture', 'embedding']`.

The initial fixture can remain tiny. The goal of this spec is the harness, not a perfect dataset. For a demo/interview, manually curate 10-20 questions after indexing a representative note set.

`expectedAnswerPoints` validation is intentionally minimal in this phase: require an array of strings when present, and do not normalize or mutate it. Retrieval eval does not consume answer points.

### New File: `scripts/rag-eval-retrieval.js`

Plain Node CLI. It should not import Electron `app`.

Command:

```bash
npm run eval:rag:retrieval
```

Environment/config:

```bash
AIDOC_RAG_VECTOR_STORE="/Users/<user>/Library/Application Support/unpressnote/LanceDB/ragVectorStore"
AIDOC_RAG_EVAL_QUESTIONS="docs/rag/eval/baseline-questions.json"
AIDOC_RAG_EVAL_REPORT="docs/rag/eval/latest-report.json"
OLLAMA_EMBEDDING_MODEL="bge-m3"
OLLAMA_BASE_URL="http://localhost:11434"
```

Defaults:

- Questions: `docs/rag/eval/baseline-questions.json`
- Report: `docs/rag/eval/latest-report.json`
- Embedding model/base URL: same defaults as `createOllamaEmbeddings()`
- Vector store directory: must be explicit through `AIDOC_RAG_VECTOR_STORE` unless a safe local default can be resolved without Electron.

The macOS path above matches the current Electron app default. On Linux/Windows, use the platform-specific Electron `userData` equivalent and append `LanceDB/ragVectorStore`.

The CLI must validate that the eval embedding configuration matches the saved RAG index profile before running questions:

1. Read `index-profile.json` from `AIDOC_RAG_VECTOR_STORE`.
2. If the profile is missing, fail instead of self-healing. Eval should not silently bless a possibly stale index.
3. Compare `embeddingProvider`, `embeddingModel`, and `embeddingDim` with the CLI embedding config.
4. On mismatch, fail with the same profile mismatch style used by runtime RAG startup.

Implementation note: do **not** call `ensureRagIndexProfile()` from the CLI because that helper can self-heal a missing sidecar. Use `readProfile()`, `compareProfile()`, and `buildProfileMismatchMessage()`, or add a strict helper such as `assertRagIndexProfileMatches()` with `allowMissingProfile: false`.

If `AIDOC_RAG_VECTOR_STORE` is missing, the script should fail with an actionable message:

```text
AIDOC_RAG_VECTOR_STORE is required for real retrieval eval.
Example:
  AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" npm run eval:rag:retrieval
```

Output:

```text
RAG Retrieval Eval
Questions: 20
Scored: 18
Unscored: 2
Hit@5: 0.78
Recall@5: 0.72
MRR: 0.51
Latency p50/p95: 132ms / 280ms
Report: docs/rag/eval/latest-report.json
```

### Modified File: `scripts/rag-eval-baseline.js`

Keep `eval:rag:baseline` as a lightweight fixture validation command, but move shared fixture validation into the new library described below. The baseline script should require the shared `validateQuestion()` instead of keeping a second schema definition.

### Modified File: `.gitignore`

Generated retrieval reports should not be committed by default:

```gitignore
docs/rag/eval/latest-report.json
docs/rag/eval/reports/
```

### Modified File: `package.json`

Add:

```json
{
  "scripts": {
    "eval:rag:retrieval": "node scripts/rag-eval-retrieval.js"
  }
}
```

Keep `eval:rag:baseline` for lightweight fixture validation. It should use the shared validation library rather than duplicating schema logic.

## Report Format

Write `docs/rag/eval/latest-report.json`.

```json
{
  "generatedAt": "2026-05-07T12:00:00.000Z",
  "config": {
    "k": 5,
    "vectorStoreDirectory": "/Users/example/Library/Application Support/unpressnote/LanceDB/ragVectorStore",
    "embedding": {
      "provider": "ollama",
      "model": "bge-m3",
      "baseUrl": "http://localhost:11434"
    }
  },
  "summary": {
    "questions": 20,
    "scoredQuestions": 18,
    "unscoredQuestions": 2,
    "hitRateAtK": 0.78,
    "recallAtK": 0.72,
    "mrr": 0.51,
    "latency": {
      "p50Ms": 132,
      "p95Ms": 280,
      "maxMs": 410
    }
  },
  "results": [
    {
      "id": "rag-001",
      "question": "当前项目的 RAG embedding 使用什么接入方式？",
      "metrics": {
        "scored": true,
        "relevanceType": "chunk",
        "hit": true,
        "recallAtK": 1,
        "mrr": 1,
        "firstRelevantRank": 1
      },
      "trace": {
        "traceId": "rt-20260507-rag-001",
        "timings": {
          "embedMs": 42,
          "searchMs": 18,
          "totalMs": 60
        },
        "candidates": [
          {
            "rank": 1,
            "noteId": "note-rag-architecture",
            "chunkId": "note-rag-architecture:0002:abcd1234",
            "headingPath": ["RAG", "Embedding"],
            "blockType": "paragraph",
            "distance": 0.1234,
            "displaySimilarity": 0.8766,
            "contentHash": "abcd1234",
            "preview": "# RAG The project uses Ollama /api/embed for local embeddings."
          }
        ]
      }
    }
  ]
}
```

`latest-report.json` is a generated artifact. The implementation should decide whether to commit a tiny sample report or add it to `.gitignore`. My recommendation: do not commit generated reports by default; commit only fixtures and scripts.

## Data Flow

### Runtime RAG Search

```text
Renderer
  ragStore.performRAG(query)
    IPC performRAG
      RagVector.performRAG(query, k, noteId?)
        retrieveVectorCandidates({ query, k, noteId, table, embeddings })
          embeddings.embedQuery(query)
          table.search(queryVector).distanceType("cosine").limit(k)
          optional note filter
          map rows -> candidates + trace
        candidate tuples -> current renderer return shape
```

### CLI Retrieval Eval

```text
scripts/rag-eval-retrieval.js
  read questions
  validate fixture
  read vector store dir/env embedding config
  lancedb.connect(vectorStoreDirectory)
  open rag_vectors
  createOllamaEmbeddings(config)
  verify CLI embedding config matches index-profile.json
  for each question, serially:
    retrieveVectorCandidates({ query, k, noteId, table, embeddings })
    compute per-question metrics
  aggregate metrics
  write latest-report.json
  print terminal summary
```

Questions run serially by default. Parallel evaluation would distort local Ollama latency and should be a future benchmark mode with explicit concurrency controls.

## Error Handling

### Missing vector store path

Fail before connecting:

```text
AIDOC_RAG_VECTOR_STORE is required for real retrieval eval.
Example:
  AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" npm run eval:rag:retrieval
```

### Missing `rag_vectors` table

Fail with:

```text
RAG vector table rag_vectors was not found in <dir>.
Index notes in the app before running retrieval evaluation.
```

### Ollama unavailable

Reuse `createOllamaEmbeddings()` errors. The eval script should add context:

```text
RAG retrieval eval could not embed query rag-001: <Ollama error>
```

`retrieveVectorCandidates()` should rethrow embedding failures. The CLI catches per-question failures, adds the question id, and exits non-zero rather than writing a successful report with missing retrievals.

### Embedding profile mismatch

Fail before running questions:

```text
Existing LanceDB rag_vectors index profile does not match the current embedding configuration:
  - embeddingModel: stored "bge-m3", current "nomic-embed-text"
Delete the directory below and restart the app to rebuild:
  /Users/example/Library/Application Support/unpressnote/LanceDB/ragVectorStore
```

### Missing index profile

Fail before running questions:

```text
RAG index profile was not found at <dir>/index-profile.json.
Open the app and rebuild/reindex notes before running retrieval evaluation.
```

### Fixture has no expected IDs

Do not fail. Mark question `unscored: true` and still write its trace. This supports exploratory questions while the dataset is being curated.

### Generated report write failure

Fail with the report path:

```text
Failed to write RAG eval report at docs/rag/eval/latest-report.json: <reason>
```

## Testing Strategy

Automated tests should avoid requiring live Ollama or a populated LanceDB index.

### New Test File: `electron/rag/retrieval/retrievalMetrics.test.js`

Cases:

1. chunk-level relevance computes hit, Recall@k, MRR, and missing chunk IDs.
2. note-level relevance is used when expected chunk IDs are empty.
3. question with no expected IDs is marked unscored.
4. aggregate metrics ignore unscored questions for hit/recall/MRR denominators.
5. aggregate recall/MRR use macro-average over scored questions.
6. miss sets `firstRelevantRank: null` and `mrr: 0`.
7. latency p50/p95/max use nearest-rank percentiles deterministically.

### New Test File: `electron/rag/retrieval/vectorRetriever.test.js`

Use stubs, not real LanceDB/Ollama.

Cases:

1. calls `embeddings.embedQuery(query)`.
2. builds a search chain with cosine distance and limit.
3. applies `where` only when `noteId` is supplied.
4. maps LanceDB rows to standard candidates with rank, distance, `displaySimilarity`, pageContent, and full metadata.
5. returns a trace with timings and candidate previews.
6. preserves `headingPath` as a plain array via existing `normalizeHeadingPath`.
7. rejects unsafe `noteId` filter values before building `where`.
8. rethrows embedding adapter failures.

Stub shape:

```js
const table = {
  search: () => ({
    distanceType: () => search,
    limit: () => search,
    where: () => search,
    toArray: async () => rows,
  }),
}
```

### New or Modified Test File: `scripts/rag-eval-retrieval.test.js`

Keep script logic testable by exporting pure functions from a companion module:

```text
scripts/rag-eval-retrieval-lib.js
```

Required exports:

```js
module.exports = {
  validateQuestion,
  validateQuestions,
  resolveConfigFromEnv,
  buildReport,
  formatTerminalSummary,
  assertEvalProfileMatchesIndex,
}
```

Keep IO and network work in `scripts/rag-eval-retrieval.js`: `fs.readFileSync`, `fs.writeFileSync`, `lancedb.connect`, `openTable`, and real embedding calls. Keep deterministic validation/report formatting in `rag-eval-retrieval-lib.js`, so tests need no mock framework.

Cases:

1. validates the baseline question schema.
2. rejects malformed question entries with index-specific errors.
3. builds report JSON from stub retrieval results.
4. prints terminal summary values with stable formatting.
5. missing `AIDOC_RAG_VECTOR_STORE` returns an actionable error.
6. missing index profile fails.
7. index profile mismatch fails with profile diff.

### Existing Test Commands

Run:

```bash
npm run test:embedding
npm run test:rag
npm run test:ai-generation
npm run eval:rag:baseline
npm run build
```

Add a script if test files live under `electron/rag/**`:

```json
{
  "scripts": {
    "test:rag-retrieval": "node --test 'electron/rag/**/*.test.js' 'scripts/rag-eval-*.test.js'"
  }
}
```

Then final verification should include:

```bash
npm run test:rag-retrieval
```

Manual real retrieval eval:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" npm run eval:rag:retrieval
```

This manual command requires:

- app has indexed representative notes,
- Ollama is running,
- embedding model is available, e.g. `ollama pull bge-m3`,
- fixture expected IDs match the local indexed data.

## Success Criteria

- App runtime RAG search and eval CLI share the same vector retrieval core.
- `RagVector.performRAG()` keeps its current renderer-facing return contract.
- Retrieval candidates include `chunkId`, `noteId`, `headingPath`, `blockType`, `contentHash`, rank, distance, `displaySimilarity`, and preview.
- Eval fixture validation still works.
- `eval:rag:baseline` and `eval:rag:retrieval` share one `validateQuestion()` implementation.
- Real retrieval eval can run from CLI against an existing local LanceDB RAG index.
- Real retrieval eval refuses to run when CLI embedding config does not match `index-profile.json`.
- Report JSON includes config, summary metrics, per-question metrics, and retrieval traces.
- Questions without expected IDs are traced but excluded from aggregate retrieval quality metrics.
- Generated reports are ignored by git by default.
- Tests cover metrics, trace mapping, fixture validation, and the retrieval core with stubs.
- Existing `test:embedding`, `test:rag`, `test:ai-generation`, and `build` continue to pass.

## Future Follow-Ups

This spec intentionally creates the measurement layer first. It enables:

1. **Hybrid retrieval + RRF**: add keyword candidates and prove Recall@k improves.
2. **Rerank abstraction**: add reranker scores and prove MRR improves.
3. **Citation-aware answer generation**: use retrieved `chunkId` and traces to require grounded citations.
4. **Answer faithfulness eval**: compare generated answers against expected answer points.
5. **RAG observability UI**: surface last retrieval trace in a developer panel.
6. **Index rebuild UX**: use eval failures and profile mismatch errors to guide rebuild flows.
7. **Embedding cache / incremental indexing**: use eval to prove faster indexing does not reduce retrieval quality.

## Interview Story

This work gives a clean explanation:

> I built the RAG pipeline as measurable infrastructure. TipTap structured chunking makes note structure observable and addressable; LanceDB/Ollama stores and retrieves local embeddings; metadata persistence makes every result traceable; the retrieval eval runner measures Recall@k and MRR against golden questions; traces show which chunk each query hit, what model/index was used, and where retrieval failed. That makes later hybrid retrieval, rerank, and citation work empirical rather than anecdotal.
