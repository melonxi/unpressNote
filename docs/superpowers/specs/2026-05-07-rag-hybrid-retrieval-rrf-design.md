# RAG Hybrid Retrieval and RRF Fusion Design

> Status: Draft
> Date: 2026-05-07
> Scope: Add a chunk-level keyword retriever and RRF fusion to the existing RAG pipeline, prove the improvement against the eval baseline, and keep the runtime / CLI on a single retrieval contract.

## Goal

Build the next product-grade RAG slice: a hybrid retriever that combines LanceDB vector search with a chunk-level keyword index, fused by Reciprocal Rank Fusion (RRF). The runtime API and CLI eval share one retrieval contract, and the eval CLI reports vector vs hybrid side-by-side so every retrieval change becomes a measurable claim instead of a subjective one.

The deliverable should let us say:

- given the existing golden question set, can hybrid retrieval beat vector-only on Recall@k, MRR, hit rate?
- where does it win, where does it lose, and where do they both miss?
- at what fusion parameters?
- without introducing native dependencies, persistent secondary stores, or breaking the existing renderer-facing `[doc, distance]` contract.

## Current Context

After the prior eval-and-trace work the RAG stack is:

1. `src/rag/chunking/tiptapChunker.js` produces structured chunks with `chunkId`, `headingPath`, `blockType`, `tokenEstimate`, `contentHash`.
2. `electron/workers/vectorWorker.js` writes the 11-column `rag_vectors` LanceDB table.
3. `electron/RagVector.js` validates table dimension/metadata/profile, then `performRAG(query, k, noteId?)` delegates to `electron/rag/retrieval/vectorRetriever.js#retrieveVectorCandidates` and returns `[document, distance]` tuples.
4. `electron/rag/retrieval/retrievalMetrics.js` computes Recall@k / MRR / aggregate.
5. `scripts/rag-eval-retrieval.js` runs the golden fixture (`docs/rag/eval/baseline-questions.json`), validates the index profile, embeds queries against Ollama, runs vector retrieval, writes `docs/rag/eval/latest-report.json`.
6. `flexsearch` is already a project dependency, used in `src/store/searchStore.js` for note-level slash-command search. It is renderer-only and note-scoped — it does not work for RAG hybrid use.
7. `@lancedb/lancedb@0.12.0` exposes a built-in BM25 FTS, but it only supports English and no phrase search, which makes it unsuitable for a Chinese-leaning personal knowledge base.

Eval today only tells us how vector-only does. There is no second retriever to compare against, no fusion layer, and no chunk-level keyword index that the runtime / CLI can share.

## Non-Goals

This phase will **not**:

- Generate final answers, evaluate answer faithfulness, or implement citation UI.
- Add rerank, query rewrite, HyDE, or learning-to-rank.
- Add a new vector database, persistent keyword index, or move RAG to `UtilityProcess`.
- Build automatic dataset generation from notes.
- Introduce native build dependencies (`better-sqlite3`, `@node-rs/jieba`, etc.).
- Implement embedding cache, incremental keyword indexing, or live keyword index updates on `addDocuments` / `removeDocuments`.
- Change chunking behavior or LanceDB schema.
- Require CI to have Ollama, LanceDB user data, or a populated local note index.
- Replace the existing FlexSearch use in `searchStore.js`.

The point is to prove hybrid retrieval improves measurable retrieval quality. Citations, rerank, query rewrite, and persistence become measurable follow-ups instead of subjective changes.

## Proposed Architecture

```text
┌────────────────────────────── Existing App ──────────────────────────────┐
│ Renderer                                                                 │
│  ragStore.performRAG(query, k, noteId?)                                  │
└───────────────────────────────┬──────────────────────────────────────────┘
                                ▼
┌──────────────────────── electron/RagVector.js ───────────────────────────┐
│  initialize()                                                            │
│   - validates table dimension/profile                                    │
│   - buildKeywordIndex({ table })  -> this.keywordIndex                   │
│  performRAG() delegates to retrieveHybridCandidates()                    │
└───────────────────────────────┬──────────────────────────────────────────┘
                                ▼
┌──────────── electron/rag/retrieval/hybridRetriever.js ───────────────────┐
│  retrieveHybridCandidates({ query, k, noteId, table, embeddings,         │
│                             keywordIndex, idToRow, ... })                │
│   1. embed query once                                                    │
│   2. parallel:                                                           │
│      - retrieveVectorCandidates({ queryVector, k: HYBRID_OVERFETCH })    │
│      - retrieveKeywordCandidates({ query, k: HYBRID_OVERFETCH })         │
│   3. rrfFuse([vector, keyword], { c: HYBRID_RRF_C, k })                  │
│   4. trace with timings + fusion metadata                                │
└───────────────────────────────┬──────────────────────────────────────────┘
                                ▼
┌────────── electron/rag/retrieval/{vector,keyword,bigram}* ───────────────┐
│  vectorRetriever.js   (existing; gains optional queryVector parameter)   │
│  keywordRetriever.js  (new)  buildKeywordIndex / retrieveKeywordCandidates│
│  bigramTokenizer.js   (new)  pure tokenize(text) -> string[]             │
└──────────────────────────────────────────────────────────────────────────┘

┌──────────────── scripts/rag-eval-retrieval.js ───────────────────────────┐
│  reads docs/rag/eval/baseline-questions.json                             │
│  opens the same LanceDB RAG table                                        │
│  uses same Ollama embedding adapter                                      │
│  buildKeywordIndex once                                                  │
│  for each question: run BOTH retrievers, share queryVector + LanceDB row │
│  compute per-retriever metrics + deltas + winner                         │
│  writes nested-by-retriever docs/rag/eval/latest-report.json             │
└──────────────────────────────────────────────────────────────────────────┘
```

Key design choices:

1. **One orchestrator, one fusion math.** `hybridRetriever.js` is the only place that knows about "two retrievers + RRF". Runtime calls it directly. CLI also calls it for the hybrid metric, and additionally takes a vector-only slice from the same overfetched candidates so embedding/LanceDB cost is shared across the A/B comparison.
2. **Injectable `queryVector`.** `retrieveVectorCandidates()` accepts an optional `queryVector` to skip embedding. CLI A/B uses this to share one embedding across both retrievers, keeping the latency comparison fair.
3. **Session-scoped derived keyword index.** Built once in `RagVector.initialize()` after the table is opened, and once per CLI run after `lancedb.connect → openTable`. No persistence, no double-write path on chunk insert.
4. **Unified candidate shape.** Keyword candidates carry `distance: null, displaySimilarity: null`; rank is the only ordering signal. Hybrid candidates additionally carry `rrfScore: number` and `sourceRanks: { vector: number|null, keyword: number|null }`.
5. **`noteId` filter strategy.** Vector path uses LanceDB `where`; keyword path post-filters the keyword index results by `metadata.noteId`. FlexSearch indexes are not partitioned and post-filter on the small overfetched list is simple and reliable.

## Components

### New File: `electron/rag/retrieval/bigramTokenizer.js`

CommonJS pure function. No Electron `app` import.

Tokenization rules:

| Character class | Code points | Handling |
|---|---|---|
| ASCII alphanumeric, `_`, `-` | `[A-Za-z0-9_\-]` | Accumulate into a contiguous token; emit on separator; lowercase before emit. |
| CJK | `U+3400–U+4DBF` (Ext A), `U+4E00–U+9FFF` (Basic), `U+F900–U+FAFF` (Compat) | Accumulate into a contiguous CJK run; emit overlapping bigrams. Single-character runs emit one unigram. |
| Other (whitespace, punctuation, kana, latin extended, etc.) | everything else | Acts as a separator. Not indexed. |

API:

```js
function tokenize(text) {
  // returns string[]
}

module.exports = {
  tokenize,
  CJK_UNICODE_RANGES, // exported for tests / future tuning
}
```

Examples (these MUST be enforced by tests):

```js
tokenize('当前项目用 Ollama bge-m3 接入')
// → ['当前', '前项', '项目', 'ollama', 'bge', 'm3', '接入']

tokenize('   ')
// → []

tokenize('A B-c_d 一')
// → ['a', 'b-c_d', '一']
```

Implementation note: do not use `String.prototype.normalize()` or NFKD — it would split surrogate pairs in Ext B/C/D ranges that we explicitly do not support this phase. Iterate code points (`for (const ch of text)` is fine; it iterates by code point).

### New File: `electron/rag/retrieval/keywordRetriever.js`

CommonJS, no Electron `app` import. Builds a session-scoped FlexSearch index over chunk text and serves keyword candidates.

API:

```js
const FlexSearch = require('flexsearch')
const { tokenize } = require('./bigramTokenizer')
const { mapRagSearchResultItem, normalizeHeadingPath } = require('../../embedding/ragVectorIndex')

async function buildKeywordIndex({ table, tokenizer = tokenize }) {
  // returns { index, idToRow: Map<chunkId, row>, chunkCount, builtAtMs }
}

async function retrieveKeywordCandidates({
  query,
  k = 5,
  noteId = null,
  keywordIndex,        // { index, idToRow }
  tokenizer = tokenize,
  questionId = null,
  now = () => Date.now(),
}) {
  // returns { candidates, trace }
}
```

`buildKeywordIndex` behavior:

1. Open a FlexSearch index with a custom whitespace tokenizer:
   ```js
   new FlexSearch.Index({ tokenize: (s) => s.split(' ').filter(Boolean) })
   ```
   This makes FlexSearch treat each space-separated token (we pre-bigram) as one term and skips its built-in char-level expansion (`'forward'`, `'full'`, etc.). Do NOT use `tokenize: 'strict'` — that mode indexes the whole input as one term and breaks recall.
2. Iterate `await table.toArray()` (or table iterator); for each row:
   - Skip rows missing `chunkid` (defensive; should not happen in a valid table).
   - Compute `tokens = tokenizer(row.text)`.
   - If tokens is non-empty, `index.add(row.chunkid, tokens.join(' '))`.
   - Store the raw row in `idToRow.set(row.chunkid, row)`.
3. Return the descriptor object.
4. If `table.toArray()` throws, propagate the error. Initialization must fail-fast — runtime should not silently fall back to vector-only.

`retrieveKeywordCandidates` behavior:

1. Tokenize the query. If empty, return `{ candidates: [], trace: {...empty fields...} }`.
2. Build a FlexSearch query string: `tokens.join(' ')`. FlexSearch returns a list of ids ordered by relevance.
3. For each id (in order), look up `idToRow`. If the row is missing (stale), skip it (and add to `trace.staleIds` for diagnostics).
4. Run `mapRagSearchResultItem(row)` to get `[doc, distance]`. Override `distance: null, displaySimilarity: null` because no vector distance applies here.
5. If `noteId` is supplied, post-filter by `metadata.noteId === noteId`.
6. Take top `k`.
7. Return candidates and trace. The trace mirrors `vectorRetriever`'s trace shape but with `retriever: 'keyword'` and no `embedding` field; `timings: { tokenizeMs, searchMs, totalMs }`.

Candidate shape (keyword path):

```js
{
  rank: 1,
  distance: null,
  displaySimilarity: null,
  pageContent: '...',
  metadata: { noteId, source, timestamp, chunkIndex, chunkId, headingPath, blockType, tokenEstimate, contentHash },
}
```

### New File: `electron/rag/retrieval/hybridRetriever.js`

CommonJS, no Electron `app` import. Orchestrates vector + keyword retrieval and exposes `rrfFuse` as a pure helper.

Constants:

```js
const HYBRID_OVERFETCH = 20
const HYBRID_RRF_C = 60
```

API:

```js
function rrfFuse(rankedLists, { c = HYBRID_RRF_C, k })

function composeHybridTrace({
  query, k, noteId, questionId,
  vectorTrace, keywordTrace, fusedCandidates,
  fuseMs, overfetch = HYBRID_OVERFETCH, c = HYBRID_RRF_C,
  now = () => Date.now(),
})

async function retrieveHybridCandidates({
  query, k = 5, noteId = null,
  table, embeddings,
  keywordIndex,
  questionId = null,
  now = () => Date.now(),
})

module.exports = {
  HYBRID_OVERFETCH,
  HYBRID_RRF_C,
  rrfFuse,
  composeHybridTrace,
  retrieveHybridCandidates,
}
```

`composeHybridTrace` is the single source of truth for the hybrid trace shape. Both runtime (`retrieveHybridCandidates`) and CLI eval call it with the same inputs (the two sub-traces and the fused candidates), so the report and `lastRetrievalTrace` stay byte-for-byte equivalent.

#### `rrfFuse` algorithm

```js
function rrfFuse(rankedLists, { c = HYBRID_RRF_C, k }) {
  const acc = new Map() // chunkId -> { score, candidate, sourceRanks }
  const NAMES = ['vector', 'keyword']

  rankedLists.forEach((list, listIdx) => {
    const sourceName = NAMES[listIdx]
    list.forEach((cand, i) => {
      const id = cand.metadata.chunkId
      if (id == null) return // defensive
      const contrib = 1 / (c + i + 1) // ranks are 1-based
      const entry = acc.get(id)
      if (entry) {
        entry.score += contrib
        // Prefer the candidate with the smaller known distance as the representative
        const existingD = entry.candidate.distance
        const newD = cand.distance
        if (newD != null && (existingD == null || newD < existingD)) {
          entry.candidate = cand
        }
        entry.sourceRanks[sourceName] = i + 1
      } else {
        acc.set(id, {
          score: contrib,
          candidate: cand,
          sourceRanks: { vector: null, keyword: null, [sourceName]: i + 1 },
        })
      }
    })
  })

  const sorted = [...acc.values()].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    const ad = a.candidate.distance
    const bd = b.candidate.distance
    if (ad != null && bd != null) return ad - bd
    if (ad != null) return -1
    if (bd != null) return 1
    return 0
  })

  return sorted.slice(0, k).map((entry, i) => ({
    ...entry.candidate,
    rank: i + 1,
    rrfScore: entry.score,
    sourceRanks: entry.sourceRanks,
  }))
}
```

Tie-break order:
1. Higher RRF score wins.
2. On equal score, prefer the candidate with a known smaller `distance` (vector-favored).
3. On both lacking distance, preserve insertion order (stable JS sort).

#### `retrieveHybridCandidates` execution flow

```text
1. embed query once: queryVector = await embeddings.embedQuery(query)
2. parallel via Promise.all:
   - retrieveVectorCandidates({ query, queryVector, k: HYBRID_OVERFETCH, noteId, table, embeddings, now })
   - retrieveKeywordCandidates({ query, k: HYBRID_OVERFETCH, noteId, keywordIndex, now })
3. fused = rrfFuse([vectorResult.candidates, keywordResult.candidates], { c: HYBRID_RRF_C, k })
4. build trace
5. return { candidates: fused, trace }
```

Hybrid trace shape:

```js
{
  traceId: 'rt-20260507-rag-001',
  retriever: 'hybrid',
  query: '...',
  k: 5,
  noteId: null,
  embedding: { provider, model, dim },
  timings: {
    embedMs,        // single embed call
    vectorSearchMs, // LanceDB part only, excluding embed
    keywordSearchMs,
    fuseMs,
    totalMs,
  },
  fusion: {
    rrfC: 60,
    overfetch: 20,
    vectorCount,        // candidates returned by vector path (may be < overfetch)
    keywordCount,       // candidates returned by keyword path
    fusedUniqueCount,   // unique chunkIds across both lists
    finalK: k,
  },
  candidates: [
    {
      rank: 1,
      rrfScore: 0.0312,
      sourceRanks: { vector: 2, keyword: 1 },
      noteId, chunkId, headingPath, blockType,
      distance, displaySimilarity, contentHash, preview,
    },
  ],
}
```

### Modified File: `electron/rag/retrieval/vectorRetriever.js`

`retrieveVectorCandidates` gains an optional `queryVector` parameter:

```js
async function retrieveVectorCandidates({
  query, queryVector = null,
  k = 5, noteId = null,
  table, embeddings,
  questionId = null,
  now = () => Date.now(),
}) {
  // ...
  const t0 = now()
  if (queryVector == null) {
    queryVector = await embeddings.embedQuery(query)
  }
  const t1 = now()
  const embedMs = t1 - t0 // 0 when reused
  // ... rest unchanged
  // trace gains: retriever: 'vector'
}
```

`embedMs` is `0` when the caller injects a pre-computed vector. The trace gets a new field `retriever: 'vector'` for symmetry with hybrid.

### Modified File: `electron/RagVector.js`

`initialize(embeddingConfig)` builds the keyword index after the LanceDB table is opened and validated:

```js
const { buildKeywordIndex } = require('./rag/retrieval/keywordRetriever')
const { retrieveHybridCandidates } = require('./rag/retrieval/hybridRetriever')

async initialize(embeddingConfig) {
  // ... existing dimension/profile validation ...
  this.keywordIndex = await buildKeywordIndex({ table: this.table })
  console.log(`Built keyword index: ${this.keywordIndex.chunkCount} chunks`)
}
```

`performRAG` delegates to hybrid by default:

```js
async performRAG(query, k, noteId = null) {
  try {
    const { candidates, trace } = await retrieveHybridCandidates({
      query, k, noteId,
      table: this.table,
      embeddings: this.embeddings,
      keywordIndex: this.keywordIndex,
    })
    this.lastRetrievalTrace = trace
    return candidates.map((c) => [{ pageContent: c.pageContent, metadata: c.metadata }, c.distance])
  } catch (error) {
    console.error('执行RAG搜索时出错：', error)
    throw error
  }
}
```

`removeDocuments(noteId)` should also evict stale entries from the in-memory `keywordIndex.idToRow` for chunks belonging to the deleted noteId (FlexSearch entries become stale but `retrieveKeywordCandidates` skips ids missing from `idToRow`):

```js
async removeDocuments(noteId) {
  // existing LanceDB delete logic
  if (this.keywordIndex) {
    for (const [chunkId, row] of this.keywordIndex.idToRow) {
      if (row.noteid === noteId) this.keywordIndex.idToRow.delete(chunkId)
    }
  }
}
```

`addDocuments` is **not** updated to live-add to the keyword index. New chunks become keyword-searchable on the next app start. This limitation is documented in Non-Goals.

`deleteSavedRagIndex()` resets `this.keywordIndex = null` after dropping the table.

The constructor initializes `this.keywordIndex = null`.

### Modified File: `scripts/rag-eval-retrieval.js`

The CLI builds the keyword index once after opening the table, then runs both retrievers per question with shared embedding.

```js
// after lancedb.connect / openTable / profile gate:
const keywordIndex = await buildKeywordIndex({ table })

const RETRIEVER_NAMES = (process.env.AIDOC_RAG_EVAL_RETRIEVERS
  || 'vector,hybrid').split(',').map((s) => s.trim())

for (const question of questions) {
  // shared embed
  const queryVector = await embeddings.embedQuery(question.question)

  // shared overfetch vector search
  const vectorOverfetch = await retrieveVectorCandidates({
    query: question.question, queryVector,
    k: HYBRID_OVERFETCH, noteId: null,
    table, embeddings, questionId: question.id,
  })

  // run keyword path (only if hybrid is in retrievers)
  let keywordOverfetch = null
  if (RETRIEVER_NAMES.includes('hybrid')) {
    keywordOverfetch = await retrieveKeywordCandidates({
      query: question.question, k: HYBRID_OVERFETCH,
      keywordIndex, questionId: question.id,
    })
  }

  // build per-retriever results
  const perRetriever = {}
  if (RETRIEVER_NAMES.includes('vector')) {
    const vectorTopK = vectorOverfetch.candidates.slice(0, config.k)
    perRetriever.vector = {
      metrics: computeQuestionMetrics({ question, candidates: vectorTopK, k: config.k }),
      trace: { ...vectorOverfetch.trace, candidates: vectorOverfetch.trace.candidates.slice(0, config.k) },
    }
  }
  if (RETRIEVER_NAMES.includes('hybrid')) {
    const fuseStart = Date.now()
    const fused = rrfFuse(
      [vectorOverfetch.candidates, keywordOverfetch.candidates],
      { c: HYBRID_RRF_C, k: config.k },
    )
    const fuseMs = Date.now() - fuseStart
    perRetriever.hybrid = {
      metrics: computeQuestionMetrics({ question, candidates: fused, k: config.k }),
      trace: composeHybridTrace({
        query: question.question, k: config.k, noteId: null,
        questionId: question.id,
        vectorTrace: vectorOverfetch.trace,
        keywordTrace: keywordOverfetch.trace,
        fusedCandidates: fused,
        fuseMs,
      }),
    }
  }

  results.push({ id: question.id, question: question.question, byRetriever: perRetriever })
}

// aggregate, deltas, wins, write report
```

The CLI does not call `retrieveHybridCandidates` directly because it wants to share the embedding and the overfetched LanceDB result with the vector-only path. The fusion uses the same exported `rrfFuse`, so behavior stays consistent with runtime hybrid.

### Modified File: `scripts/rag-eval-retrieval-lib.js`

New / changed exports:

```js
module.exports = {
  validateQuestion,
  validateQuestions,
  resolveConfigFromEnv,
  assertEvalProfileMatchesIndex,
  buildReport,           // CHANGED: nested by-retriever shape
  formatTerminalSummary, // CHANGED: table layout with delta row
  computeDeltas,         // NEW
  computeWinner,         // NEW
}
```

#### `computeWinner(byRetrieverMetrics)` rules

Input: `{ vector: metrics, hybrid: metrics }` for one question.

Logic:
- Both unscored → return `'unscored'` (excluded from wins counts).
- Both `hit: false` → return `'bothMiss'`.
- Single hit → winner is the hitter.
- Both hit → MRR comparison; `'tie'` if MRR equal.

#### `computeDeltas(byRetrieverSummary)`

Input: `{ vector: summary, hybrid: summary }`.

Output:
```js
[
  { from: 'vector', to: 'hybrid',
    hitRateAtK: hybrid.hitRateAtK - vector.hitRateAtK,
    recallAtK:  hybrid.recallAtK  - vector.recallAtK,
    mrr:        hybrid.mrr        - vector.mrr,
  },
]
```

When either side is `null` (no scored questions), the delta entry is `null`.

The function only computes `vector → hybrid` in this phase. Future-proof shape: an array, so additional comparisons (e.g. `hybrid → hybrid+rerank`) can be added without breaking consumers.

#### `buildReport({ generatedAt, config, perQuestion, summary })`

`perQuestion` shape:
```js
[
  {
    id, question,
    byRetriever: {
      vector: { metrics, trace },
      hybrid: { metrics, trace },
    },
  },
]
```

`summary` shape:
```js
{
  questions, scoredQuestions, unscoredQuestions,
  byRetriever: { vector: {...}, hybrid: {...} },
  deltas: [...],
  wins: { vector: N, hybrid: N, tie: N, bothMiss: N },
}
```

Output report includes top-level `config.retrievers` and `config.hybrid: { overfetch, rrfC }` (only when hybrid is in retrievers).

Per-question result includes a top-level `winner` field (computed via `computeWinner`).

#### `formatTerminalSummary(summary, reportPath)`

Format the table with column widths:

```text
RAG Retrieval Eval (vector vs hybrid)
Questions: {N}  Scored: {N}  Unscored: {N}

           Hit@5   Recall@5  MRR    p50      p95
vector     {0.61}  {0.62}    {0.51} {132ms}  {280ms}
hybrid     {0.78}  {0.78}    {0.65} {140ms}  {290ms}
delta      {+0.17} {+0.16}   {+0.14}
Wins: hybrid {N}, vector {N}, tie {N}, both-miss {N}
Report: {reportPath}
```

Numeric columns formatted as `Number(x).toFixed(2)`; latency as `${ms}ms`. `null` values render as `n/a`. The delta row prefixes positive numbers with `+` and negative with `-`. Column widths are computed from the longest label/value to keep the table aligned.

Single-retriever runs (e.g. `AIDOC_RAG_EVAL_RETRIEVERS=vector`) drop the delta row and the `vs hybrid` suffix; the wins line is omitted.

### Modified File: `package.json`

No new scripts; `eval:rag:retrieval` and `test:rag-retrieval` already cover the new files (they're under `electron/rag/**/*.test.js` and `scripts/rag-eval-*.test.js`).

## Report Format

```json
{
  "generatedAt": "2026-05-07T14:23:00.000Z",
  "config": {
    "k": 5,
    "vectorStoreDirectory": "/Users/example/.../ragVectorStore",
    "embedding": { "provider": "ollama", "model": "bge-m3", "baseUrl": "http://localhost:11434" },
    "retrievers": ["vector", "hybrid"],
    "hybrid": { "overfetch": 20, "rrfC": 60 }
  },
  "summary": {
    "questions": 20,
    "scoredQuestions": 18,
    "unscoredQuestions": 2,
    "byRetriever": {
      "vector": {
        "hitRateAtK": 0.61, "recallAtK": 0.62, "mrr": 0.51,
        "latency": { "p50Ms": 132, "p95Ms": 280, "maxMs": 410 }
      },
      "hybrid": {
        "hitRateAtK": 0.78, "recallAtK": 0.78, "mrr": 0.65,
        "latency": { "p50Ms": 140, "p95Ms": 290, "maxMs": 425 }
      }
    },
    "deltas": [
      { "from": "vector", "to": "hybrid",
        "hitRateAtK": 0.17, "recallAtK": 0.16, "mrr": 0.14 }
    ],
    "wins": { "hybrid": 11, "vector": 2, "tie": 5, "bothMiss": 2 }
  },
  "results": [
    {
      "id": "rag-001",
      "question": "...",
      "winner": "hybrid",
      "byRetriever": {
        "vector": {
          "metrics": { "scored": true, "relevanceType": "chunk", "hit": true, "recallAtK": 0.5, "mrr": 0.5,
                       "firstRelevantRank": 2, "expectedCount": 2, "retrievedRelevantCount": 1,
                       "missingExpectedChunkIds": ["..."], "missingExpectedNoteIds": [] },
          "trace": { "traceId": "rt-20260507-rag-001", "retriever": "vector",
                     "timings": { "embedMs": 0, "searchMs": 18, "totalMs": 18 },
                     "candidates": [{ "rank": 1, "noteId": "...", "chunkId": "...",
                                      "headingPath": ["..."], "blockType": "paragraph",
                                      "distance": 0.1234, "displaySimilarity": 0.8766,
                                      "contentHash": "...", "preview": "..." }] }
        },
        "hybrid": {
          "metrics": { "scored": true, "relevanceType": "chunk", "hit": true, "recallAtK": 1, "mrr": 1,
                       "firstRelevantRank": 1, "expectedCount": 2, "retrievedRelevantCount": 2,
                       "missingExpectedChunkIds": [], "missingExpectedNoteIds": [] },
          "trace": { "traceId": "rt-20260507-rag-001", "retriever": "hybrid",
                     "timings": { "embedMs": 42, "vectorSearchMs": 18, "keywordSearchMs": 6,
                                  "fuseMs": 1, "totalMs": 67 },
                     "fusion": { "rrfC": 60, "overfetch": 20,
                                 "vectorCount": 20, "keywordCount": 12, "fusedUniqueCount": 28, "finalK": 5 },
                     "candidates": [{ "rank": 1, "rrfScore": 0.0327,
                                      "sourceRanks": { "vector": 2, "keyword": 1 },
                                      "noteId": "...", "chunkId": "...", "headingPath": ["..."],
                                      "blockType": "paragraph", "distance": 0.1234, "displaySimilarity": 0.8766,
                                      "contentHash": "...", "preview": "..." }] }
        }
      }
    }
  ]
}
```

## Data Flow

### Runtime RAG Search

```text
Renderer
  ragStore.performRAG(query)
    IPC performRAG
      RagVector.performRAG(query, k, noteId?)
        retrieveHybridCandidates({
          query, k, noteId,
          table: this.table,
          embeddings: this.embeddings,
          keywordIndex: this.keywordIndex,
        })
          embed query once
          Promise.all:
            retrieveVectorCandidates({queryVector, k:20, ...})
            retrieveKeywordCandidates({query, k:20, keywordIndex, ...})
          rrfFuse([vec, kw], {c:60, k})
        candidates -> [doc, distance] tuples
```

### Runtime Initialize

```text
RagVector.initialize(embeddingConfig)
  createEmbeddings
  lancedb.connect
  validate / write / heal index profile
  buildKeywordIndex({ table }) -> this.keywordIndex
  console.log "Built keyword index: <n> chunks"
```

### CLI Retrieval Eval

```text
scripts/rag-eval-retrieval.js
  resolveConfigFromEnv
  read questions, validateQuestions
  createOllamaEmbeddings
  embed probe -> embeddingDim
  assertEvalProfileMatchesIndex
  lancedb.connect, openTable rag_vectors
  buildKeywordIndex({ table })
  for each question (serial):
    queryVector = embed once
    vectorOverfetch = retrieveVectorCandidates({queryVector, k:20})
    keywordOverfetch = retrieveKeywordCandidates({query, k:20})
    if 'vector' in retrievers:
      vectorTopK = vectorOverfetch.candidates.slice(0, k)
      vectorMetrics = computeQuestionMetrics({question, candidates: vectorTopK, k})
    if 'hybrid' in retrievers:
      fused = rrfFuse([vec.candidates, kw.candidates], {c:60, k})
      hybridMetrics = computeQuestionMetrics({question, candidates: fused, k})
    record perQuestion entry, latencies per retriever
  aggregate per retriever (macro avg, percentile)
  computeDeltas, computeWinner per question, wins counts
  buildReport, writeReport
  formatTerminalSummary
```

## Error Handling

### Empty tokenization

`bigramTokenizer.tokenize` may return `[]` for whitespace-only / punctuation-only / unsupported-script-only inputs. The keyword retriever returns an empty candidates list and a trace with `tokenCount: 0`. RRF input is then a single non-empty list; behavior reduces cleanly to vector-only.

### Empty keyword index

If `buildKeywordIndex` runs against an empty `rag_vectors` table, `chunkCount: 0`. All keyword retrievals return `[]`. Hybrid still produces vector-only candidates. CLI still writes the report; eval comparison shows hybrid ≈ vector with 0 keyword count.

### Build failure

`buildKeywordIndex` throws on:
- `table.toArray()` failures (LanceDB I/O).
- FlexSearch construction errors.

Errors propagate. `RagVector.initialize` fails-fast and surfaces the error to the renderer through the existing initialize error path. CLI fails with the same actionable message style as profile mismatch:

```text
Failed to build RAG keyword index from <vectorStoreDirectory>:
  <reason>
```

### Vector path failure

Same as before: `retrieveVectorCandidates` throws → `retrieveHybridCandidates` rethrows → `RagVector.performRAG` rethrows → renderer sees the error.

### Keyword path failure during query

`retrieveKeywordCandidates` should not throw under normal use (FlexSearch query is in-memory). When it does (programmer error, corrupted index), `retrieveHybridCandidates` is responsible for wrapping the underlying error with retrieval context:

```text
RAG keyword retrieval failed for query <questionId or first 32 chars>: <reason>
```

`retrieveHybridCandidates` then rethrows. The CLI catches per-question failures and exits non-zero rather than emitting a partial report claiming success. CLI does not silently fall back to vector-only on a keyword-path crash — that would mask the bug while still publishing seemingly-valid `byRetriever.hybrid` numbers.

### Stale `idToRow` entries (after `removeDocuments`)

`retrieveKeywordCandidates` skips ids not present in `idToRow` and pushes them to `trace.staleIds` for diagnostic visibility. Eval impact is minimal because trace entries are not compared against ids.

### `noteId` validation

The hybrid path inherits `assertSafeNoteId` from `vectorRetriever`. Keyword post-filter compares against `metadata.noteId`, so the validated value is safe to use in JS comparisons regardless.

## Testing Strategy

Automated tests must avoid live Ollama or a populated LanceDB index.

### New Test File: `electron/rag/retrieval/bigramTokenizer.test.js`

Cases:

1. `tokenize('')` returns `[]`.
2. ASCII-only word boundaries: `'A B-c_d'` → `['a', 'b-c_d']`.
3. CJK basic plane bigrams: `'向量数据库'` → `['向量', '量数', '数据', '据库']`.
4. CJK Ext A: `'𠀀𠀁'` is outside basic; document expectation in test (current rule: not indexed because surrogate pairs).
5. Single-character CJK run emits a unigram: `'A 一 B'` → `['a', '一', 'b']`.
6. Mixed CJK + ASCII: `'当前项目用 Ollama bge-m3 接入'` → `['当前', '前项', '项目', 'ollama', 'bge', 'm3', '接入']`.
7. Punctuation-only / whitespace-only inputs return `[]`.
8. Lowercase normalization for ASCII tokens.
9. Hiragana / katakana acts as a separator (not indexed) — sentence splits on it.

### New Test File: `electron/rag/retrieval/keywordRetriever.test.js`

Use a stub LanceDB-like table that returns a fixed array from `toArray()`. Do not require real LanceDB.

Cases:

1. `buildKeywordIndex` populates `idToRow` with one entry per chunk and skips rows with missing `chunkid`.
2. Empty chunks (whitespace-only `text`) are not indexed but still appear in `idToRow` (so post-filter knows them).
3. `retrieveKeywordCandidates` tokenizes the query and returns candidates ordered by FlexSearch relevance.
4. Empty query tokens → empty candidates and trace `tokenCount: 0`.
5. `noteId` post-filter restricts results to the given note.
6. Stale `idToRow` ids are skipped and recorded in `trace.staleIds`.
7. Returned candidates have `distance: null`, `displaySimilarity: null`.
8. Trace contains `retriever: 'keyword'` and `timings.tokenizeMs / searchMs / totalMs`.

### New Test File: `electron/rag/retrieval/hybridRetriever.test.js`

Cases for `rrfFuse`:

1. Two non-overlapping lists: returns concatenated, ordered by RRF score.
2. Overlapping ids: scores are summed; higher combined score wins.
3. Tie-break: equal RRF score, candidate with smaller `distance` wins.
4. Tie-break: equal RRF score, both `distance: null` → preserves insertion order.
5. `sourceRanks` populated correctly for both lists; `null` for missing side.
6. `slice(0, k)` enforces `k` cap.
7. RRF score formula matches `1/(c + rank)` with c=60, ranks 1-based.

Cases for `retrieveHybridCandidates` (with stubbed table / embeddings / keyword index):

8. Calls `embedQuery` exactly once.
9. Runs vector and keyword in parallel via `Promise.all` (assert via captured timing).
10. Passes `HYBRID_OVERFETCH` to both subordinate retrievers.
11. Trace has `retriever: 'hybrid'`, `fusion` block populated, `timings` decomposed.
12. `noteId` propagates to both subordinate retrievers.
13. Embedding adapter failure → rethrows.

### Modified Test File: `electron/rag/retrieval/vectorRetriever.test.js`

Add cases:

1. When `queryVector` is provided, `embedQuery` is not called and `embedMs: 0`.
2. Trace gains `retriever: 'vector'` field.

### Modified Test File: `scripts/rag-eval-retrieval-lib.test.js`

Add cases:

1. `computeWinner`: bothMiss / single hit / both hit MRR comparison / tie / unscored.
2. `computeDeltas`: vector→hybrid; null safety when one summary side has no scored questions.
3. `buildReport`: nested `byRetriever` shape; per-question `winner`; aggregate `deltas` and `wins`.
4. `buildReport` works with single retriever (`['vector']` only).
5. `formatTerminalSummary`: table column alignment; delta row with sign prefixes; `n/a` rendering; single-retriever mode drops delta row and wins line.

### Existing Test Commands

```bash
npm run test:embedding
npm run test:rag
npm run test:ai-generation
npm run test:rag-retrieval     # <- covers all new tests
npm run eval:rag:baseline
npm run build
```

`test:rag-retrieval` already globs `electron/rag/**/*.test.js` and `scripts/rag-eval-*.test.js`, so the new tests pick up automatically.

Manual smoke (requires local LanceDB index + running Ollama):

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
  npm run eval:rag:retrieval
```

Expected: terminal prints the table comparing vector vs hybrid; report file contains `byRetriever` nested results.

## Success Criteria

- App runtime hybrid search and CLI eval share the same `rrfFuse` and `composeHybridTrace` exports.
- `RagVector.performRAG()` keeps its `[doc, distance]` tuple contract; default behavior switches to hybrid.
- `RagVector.initialize()` builds the keyword index after table validation; failure is fail-fast.
- Hybrid candidates include `rank`, `distance`, `displaySimilarity`, `pageContent`, full metadata, plus `rrfScore` and `sourceRanks`.
- Keyword candidates include the same metadata, with `distance: null, displaySimilarity: null`.
- `bigramTokenizer.tokenize` is the single tokenization implementation, used by `buildKeywordIndex`, `retrieveKeywordCandidates`, and any future keyword consumer.
- CLI `eval:rag:retrieval` runs both retrievers with shared embedding by default; report nests `byRetriever`; summary includes deltas and wins; terminal shows the comparison table.
- `AIDOC_RAG_EVAL_RETRIEVERS` env var allows running a single retriever for diagnostic runs.
- Existing `test:embedding`, `test:rag`, `test:ai-generation`, `test:rag-retrieval`, `eval:rag:baseline`, and `build` continue to pass.
- No new runtime dependencies. `flexsearch` (already present), nothing else.
- Generated reports remain ignored by git.

## Future Follow-Ups

This spec creates the comparable retrieval layer. It enables:

1. **Keyword index live update**: react to `addDocuments` / `removeDocuments` so new chunks become keyword-searchable in-session.
2. **Persistent keyword index**: serialize FlexSearch (or move to a SQLite FTS / minisearch) once startup rebuild becomes a perceptible cost. `buildKeywordIndex` reads the entire `rag_vectors` table via `await table.toArray()`; this is acceptable in the typical personal-knowledge-base size (≤20k chunks) but should be the first thing to revisit if startup latency becomes a complaint.
3. **Rerank stage**: insert between hybrid fusion and final top-k. Eval CLI gets a third retriever name.
4. **Query rewrite / Multi-query**: generate query variants, feed each into hybrid, deduplicate candidates.
5. **Citation-aware generation**: use hybrid `sourceRanks` and `chunkId` to attribute generated answer fragments.
6. **Tokenizer upgrade to jieba**: only if eval shows persistent recall gaps that bigram structurally cannot fix.
7. **Tunable per-call**: expose `overfetch` and `rrfC` per query for advanced consumers.

## Interview Story

> The RAG pipeline now has two complementary retrievers: LanceDB vector for semantic recall, an in-memory FlexSearch keyword index over chunk-level bigram tokens for exact-term recall. Reciprocal Rank Fusion combines them. Every retrieval change is measurable: the eval CLI runs vector and hybrid against the same golden questions, sharing the query embedding for fair latency comparison, and writes a report with side-by-side metrics, per-question winners, and traces. Adding hybrid wasn't an opinion — the report shows Recall@5, MRR, and per-question wins/losses, and the failures point directly at the next improvement.
