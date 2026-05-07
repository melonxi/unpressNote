# RAG Evaluation and Retrieval Trace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a real retrieval eval loop and a traceable retrieval core so we can run Recall@k / MRR / latency against the existing LanceDB RAG index from a plain Node CLI, and inspect why every query succeeded or failed.

**Architecture:** Extract a small Electron-`app`-free retrieval core (`electron/rag/retrieval/vectorRetriever.js`) that both `RagVector.performRAG()` and a new CLI consume. Add a pure metrics module, a shared CLI lib (validation + report formatting + index-profile gating), and a CLI entry that opens the same LanceDB table, runs questions serially, and writes a JSON report.

**Tech Stack:** CommonJS, `node:test`, `node:assert/strict`, `@lancedb/lancedb`, existing `createOllamaEmbeddings()` and `mapRagSearchResultItem()` helpers.

---

## File Structure

**Created**

| Path | Responsibility |
|---|---|
| `electron/rag/retrieval/retrievalMetrics.js` | Pure metric helpers: per-question metrics + aggregate (macro-avg, nearest-rank percentiles). |
| `electron/rag/retrieval/retrievalMetrics.test.js` | Unit tests (no LanceDB / Ollama). |
| `electron/rag/retrieval/vectorRetriever.js` | `retrieveVectorCandidates()`. Reuses `mapRagSearchResultItem` / `normalizeHeadingPath`. Builds candidates + trace with preview truncation. Validates `noteId`. |
| `electron/rag/retrieval/vectorRetriever.test.js` | Stub-based unit tests. |
| `scripts/rag-eval-retrieval-lib.js` | Pure CLI helpers: `validateQuestion`, `validateQuestions`, `resolveConfigFromEnv`, `assertEvalProfileMatchesIndex`, `buildReport`, `formatTerminalSummary`. No IO except via injected helpers from `indexProfile.js`. |
| `scripts/rag-eval-retrieval-lib.test.js` | Tests for the lib. |
| `scripts/rag-eval-retrieval.js` | CLI entry. Owns the only IO/network: read fixture, `lancedb.connect`, `openTable`, `createOllamaEmbeddings`, run loop, write report, print summary. |

**Modified**

| Path | Change |
|---|---|
| `electron/RagVector.js` | `performRAG()` delegates to `retrieveVectorCandidates()`; stash `lastRetrievalTrace`. |
| `scripts/rag-eval-baseline.js` | Replace inline schema with shared `validateQuestion()` from the lib. |
| `package.json` | Add `eval:rag:retrieval` and `test:rag-retrieval` scripts. |
| `.gitignore` | Ignore `docs/rag/eval/latest-report.json` and `docs/rag/eval/reports/`. |

---

## Conventions

- **Tests:** `node:test` + `node:assert/strict`, follow the style in `electron/embedding/ragVectorIndex.test.js`.
- **Imports:** CommonJS only. No `require('electron')` inside `electron/rag/retrieval/**` or under `scripts/**`.
- **Commits:** small, scoped, conventional (`feat:`, `refactor:`, `test:`, `docs:`, `chore:`).
- **Line endings:** match existing files.

---

## Task 1: Pure Metric Helpers — Per-Question Chunk-Level

**Files:**
- Create: `electron/rag/retrieval/retrievalMetrics.js`
- Test: `electron/rag/retrieval/retrievalMetrics.test.js`

- [ ] **Step 1: Create the directory**

```bash
mkdir -p electron/rag/retrieval
```

- [ ] **Step 2: Write the failing test for chunk-level relevance**

Create `electron/rag/retrieval/retrievalMetrics.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const { computeQuestionMetrics } = require('./retrievalMetrics')

function candidate(rank, { chunkId, noteId }) {
  return {
    rank,
    distance: 0.1 * rank,
    displaySimilarity: 1 - 0.1 * rank,
    pageContent: 'preview',
    metadata: {
      noteId,
      source: 'note',
      timestamp: 0,
      chunkIndex: rank - 1,
      chunkId,
      headingPath: [],
      blockType: 'paragraph',
      tokenEstimate: 0,
      contentHash: chunkId.split(':').pop(),
    },
  }
}

test('chunk-level relevance computes hit, recall, mrr and missing chunk ids', () => {
  const question = {
    id: 'q1',
    expectedChunkIds: ['n1:0001:aaaa', 'n1:0002:bbbb'],
    expectedNoteIds: [],
  }
  const candidates = [
    candidate(1, { chunkId: 'n1:0009:zzzz', noteId: 'n1' }),
    candidate(2, { chunkId: 'n1:0001:aaaa', noteId: 'n1' }),
    candidate(3, { chunkId: 'n2:0003:cccc', noteId: 'n2' }),
  ]

  const result = computeQuestionMetrics({ question, candidates, k: 5 })

  assert.equal(result.scored, true)
  assert.equal(result.relevanceType, 'chunk')
  assert.equal(result.hit, true)
  assert.equal(result.recallAtK, 0.5)
  assert.equal(result.mrr, 0.5)
  assert.equal(result.firstRelevantRank, 2)
  assert.equal(result.expectedCount, 2)
  assert.equal(result.retrievedRelevantCount, 1)
  assert.deepEqual(result.missingExpectedChunkIds, ['n1:0002:bbbb'])
  assert.deepEqual(result.missingExpectedNoteIds, [])
})
```

- [ ] **Step 3: Run the test and confirm it fails**

Run: `node --test electron/rag/retrieval/retrievalMetrics.test.js`
Expected: FAIL with `Cannot find module './retrievalMetrics'`.

- [ ] **Step 4: Create minimal implementation**

Create `electron/rag/retrieval/retrievalMetrics.js`:

```js
function computeQuestionMetrics({ question, candidates, k }) {
  const expectedChunkIds = Array.isArray(question.expectedChunkIds) ? question.expectedChunkIds : []
  const expectedNoteIds = Array.isArray(question.expectedNoteIds) ? question.expectedNoteIds : []

  let relevanceType = null
  let expectedSet = null

  if (expectedChunkIds.length > 0) {
    relevanceType = 'chunk'
    expectedSet = new Set(expectedChunkIds)
  } else if (expectedNoteIds.length > 0) {
    relevanceType = 'note'
    expectedSet = new Set(expectedNoteIds)
  }

  if (!expectedSet) {
    return {
      id: question.id,
      scored: false,
      relevanceType: null,
      hit: false,
      recallAtK: null,
      mrr: null,
      firstRelevantRank: null,
      expectedCount: 0,
      retrievedRelevantCount: 0,
      missingExpectedChunkIds: [],
      missingExpectedNoteIds: [],
    }
  }

  const limited = Array.isArray(candidates) ? candidates.slice(0, k) : []
  const matched = new Set()
  let firstRelevantRank = null

  for (let i = 0; i < limited.length; i++) {
    const candidate = limited[i]
    const id = relevanceType === 'chunk'
      ? candidate?.metadata?.chunkId
      : candidate?.metadata?.noteId
    if (id != null && expectedSet.has(id) && !matched.has(id)) {
      matched.add(id)
      if (firstRelevantRank === null) firstRelevantRank = i + 1
    }
  }

  const missingExpectedChunkIds = relevanceType === 'chunk'
    ? expectedChunkIds.filter((id) => !matched.has(id))
    : []
  const missingExpectedNoteIds = relevanceType === 'note'
    ? expectedNoteIds.filter((id) => !matched.has(id))
    : []

  const expectedCount = expectedSet.size
  const retrievedRelevantCount = matched.size

  return {
    id: question.id,
    scored: true,
    relevanceType,
    hit: retrievedRelevantCount > 0,
    recallAtK: retrievedRelevantCount / expectedCount,
    mrr: firstRelevantRank ? 1 / firstRelevantRank : 0,
    firstRelevantRank,
    expectedCount,
    retrievedRelevantCount,
    missingExpectedChunkIds,
    missingExpectedNoteIds,
  }
}

module.exports = {
  computeQuestionMetrics,
}
```

- [ ] **Step 5: Run the test and confirm it passes**

Run: `node --test electron/rag/retrieval/retrievalMetrics.test.js`
Expected: PASS (1 test).

- [ ] **Step 6: Commit**

```bash
git add electron/rag/retrieval/retrievalMetrics.js electron/rag/retrieval/retrievalMetrics.test.js
git commit -m "feat: add per-question chunk-level rag retrieval metrics"
```

---

## Task 2: Per-Question Metrics — Note-Level Fallback, Unscored, Miss

**Files:**
- Test: `electron/rag/retrieval/retrievalMetrics.test.js`
- Modify: `electron/rag/retrieval/retrievalMetrics.js` (already correct — these tests should pass on the existing implementation)

- [ ] **Step 1: Append the three additional cases to the test file**

Append to `electron/rag/retrieval/retrievalMetrics.test.js`:

```js
test('falls back to note-level relevance when no chunk ids expected', () => {
  const question = {
    id: 'q-note',
    expectedChunkIds: [],
    expectedNoteIds: ['n1', 'n2'],
  }
  const candidates = [
    candidate(1, { chunkId: 'n1:0001:aaaa', noteId: 'n1' }),
    candidate(2, { chunkId: 'n3:0001:dddd', noteId: 'n3' }),
  ]

  const result = computeQuestionMetrics({ question, candidates, k: 5 })

  assert.equal(result.relevanceType, 'note')
  assert.equal(result.hit, true)
  assert.equal(result.recallAtK, 0.5)
  assert.equal(result.mrr, 1)
  assert.equal(result.firstRelevantRank, 1)
  assert.deepEqual(result.missingExpectedNoteIds, ['n2'])
  assert.deepEqual(result.missingExpectedChunkIds, [])
})

test('marks question without expected ids as unscored', () => {
  const question = { id: 'q-empty', expectedChunkIds: [], expectedNoteIds: [] }
  const result = computeQuestionMetrics({ question, candidates: [], k: 5 })

  assert.equal(result.scored, false)
  assert.equal(result.relevanceType, null)
  assert.equal(result.recallAtK, null)
  assert.equal(result.mrr, null)
  assert.equal(result.firstRelevantRank, null)
})

test('miss sets firstRelevantRank to null and mrr to 0', () => {
  const question = {
    id: 'q-miss',
    expectedChunkIds: ['only:one:zzzz'],
    expectedNoteIds: [],
  }
  const candidates = [
    candidate(1, { chunkId: 'other:0001:aaaa', noteId: 'other' }),
  ]
  const result = computeQuestionMetrics({ question, candidates, k: 5 })

  assert.equal(result.scored, true)
  assert.equal(result.hit, false)
  assert.equal(result.firstRelevantRank, null)
  assert.equal(result.mrr, 0)
  assert.equal(result.recallAtK, 0)
})
```

- [ ] **Step 2: Run tests**

Run: `node --test electron/rag/retrieval/retrievalMetrics.test.js`
Expected: PASS (4 tests).

- [ ] **Step 3: Commit**

```bash
git add electron/rag/retrieval/retrievalMetrics.test.js
git commit -m "test: cover note-level, unscored, and miss cases for rag metrics"
```

---

## Task 3: Aggregate Metrics — Macro-Average, Empty-Scored, Latency Percentiles

**Files:**
- Test: `electron/rag/retrieval/retrievalMetrics.test.js`
- Modify: `electron/rag/retrieval/retrievalMetrics.js`

- [ ] **Step 1: Write the failing aggregate test**

Append to `electron/rag/retrieval/retrievalMetrics.test.js`:

```js
const { aggregateMetrics, percentile } = require('./retrievalMetrics')

test('aggregate uses macro-average over scored questions only', () => {
  const perQuestion = [
    { id: 'a', scored: true,  hit: true,  recallAtK: 1,   mrr: 1   },
    { id: 'b', scored: true,  hit: false, recallAtK: 0,   mrr: 0   },
    { id: 'c', scored: true,  hit: true,  recallAtK: 0.5, mrr: 0.5 },
    { id: 'd', scored: false, hit: false, recallAtK: null, mrr: null },
  ]
  const summary = aggregateMetrics({
    perQuestion,
    latencies: [10, 20, 30, 40],
  })

  assert.equal(summary.questions, 4)
  assert.equal(summary.scoredQuestions, 3)
  assert.equal(summary.unscoredQuestions, 1)
  assert.equal(summary.hitRateAtK, 2 / 3)
  assert.equal(summary.recallAtK, (1 + 0 + 0.5) / 3)
  assert.equal(summary.mrr, (1 + 0 + 0.5) / 3)
})

test('aggregate returns null quality metrics when no questions are scored', () => {
  const summary = aggregateMetrics({
    perQuestion: [{ id: 'x', scored: false }],
    latencies: [12],
  })

  assert.equal(summary.scoredQuestions, 0)
  assert.equal(summary.hitRateAtK, null)
  assert.equal(summary.recallAtK, null)
  assert.equal(summary.mrr, null)
  assert.equal(summary.latency.maxMs, 12)
})

test('percentile uses nearest-rank: sorted[ceil(p*n)-1]', () => {
  const values = [10, 20, 30, 40, 50]
  assert.equal(percentile(values, 0.5),  values[Math.ceil(0.5 * 5) - 1])  // 30
  assert.equal(percentile(values, 0.95), values[Math.ceil(0.95 * 5) - 1]) // 50
  assert.equal(percentile([], 0.5), null)
  assert.equal(percentile([42], 0.95), 42)
})

test('aggregate latency covers all questions, scored or not', () => {
  const summary = aggregateMetrics({
    perQuestion: [
      { id: 'a', scored: true,  recallAtK: 1, mrr: 1, hit: true  },
      { id: 'b', scored: false, recallAtK: null, mrr: null, hit: false },
    ],
    latencies: [100, 300],
  })
  assert.equal(summary.latency.p50Ms, 100)
  assert.equal(summary.latency.p95Ms, 300)
  assert.equal(summary.latency.maxMs, 300)
})
```

- [ ] **Step 2: Run tests and confirm new ones fail**

Run: `node --test electron/rag/retrieval/retrievalMetrics.test.js`
Expected: FAIL with "aggregateMetrics is not a function" (or similar).

- [ ] **Step 3: Add `percentile` and `aggregateMetrics` to the module**

Edit `electron/rag/retrieval/retrievalMetrics.js`. Append before `module.exports`:

```js
function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.max(0, Math.ceil(p * sorted.length) - 1)
  return sorted[index]
}

function meanBy(arr, key) {
  if (arr.length === 0) return null
  let sum = 0
  for (const item of arr) sum += item[key]
  return sum / arr.length
}

function aggregateMetrics({ perQuestion, latencies }) {
  const list = Array.isArray(perQuestion) ? perQuestion : []
  const scored = list.filter((m) => m && m.scored)
  const lat = Array.isArray(latencies) ? latencies : []

  return {
    questions: list.length,
    scoredQuestions: scored.length,
    unscoredQuestions: list.length - scored.length,
    hitRateAtK: scored.length === 0
      ? null
      : scored.filter((m) => m.hit).length / scored.length,
    recallAtK: meanBy(scored, 'recallAtK'),
    mrr: meanBy(scored, 'mrr'),
    latency: {
      p50Ms: percentile(lat, 0.5),
      p95Ms: percentile(lat, 0.95),
      maxMs: lat.length === 0 ? null : Math.max(...lat),
    },
  }
}
```

Update `module.exports`:

```js
module.exports = {
  computeQuestionMetrics,
  aggregateMetrics,
  percentile,
}
```

- [ ] **Step 4: Run tests**

Run: `node --test electron/rag/retrieval/retrievalMetrics.test.js`
Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add electron/rag/retrieval/retrievalMetrics.js electron/rag/retrieval/retrievalMetrics.test.js
git commit -m "feat: aggregate rag retrieval metrics with macro-average and nearest-rank latency"
```

---

## Task 4: vectorRetriever Core — Embed, Search, Map Candidates

**Files:**
- Create: `electron/rag/retrieval/vectorRetriever.js`
- Test: `electron/rag/retrieval/vectorRetriever.test.js`

- [ ] **Step 1: Write the failing test**

Create `electron/rag/retrieval/vectorRetriever.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const { retrieveVectorCandidates } = require('./vectorRetriever')

function makeRow(overrides = {}) {
  return {
    text: '# RAG\n\nThe project uses Ollama /api/embed for local embeddings.',
    noteid: 'note-1',
    source: 'note',
    timestamp: 1778064000000,
    chunkindex: 3,
    chunkid: 'note-1:0003:9d5d1f83',
    headingpath: ['Project', 'RAG'],
    blocktype: 'paragraph',
    tokenestimate: 86,
    contenthash: '9d5d1f83',
    _distance: 0.1234,
    ...overrides,
  }
}

function makeStubTable(rows, capture = {}) {
  const chain = {
    distanceType(value) { capture.distanceType = value; return chain },
    limit(value)        { capture.limit = value;        return chain },
    where(value)        { capture.where = value;        return chain },
    async toArray()     { return rows },
  }
  return {
    search(vector) { capture.searchVector = vector; return chain },
  }
}

function makeStubEmbeddings({ vector = [0.1, 0.2, 0.3], capture = {}, throwError = null } = {}) {
  return {
    config: { interfaceType: 'ollama', model: 'bge-m3', baseUrl: 'http://localhost:11434' },
    async embedQuery(text) {
      capture.lastQuery = text
      if (throwError) throw throwError
      return vector
    },
  }
}

function makeNow(start = 1000) {
  let t = start
  return () => { const v = t; t += 1; return v }
}

test('embeds the query and runs cosine search with k limit', async () => {
  const tableCapture = {}
  const embeddingCapture = {}
  const table = makeStubTable([makeRow()], tableCapture)
  const embeddings = makeStubEmbeddings({ vector: [0.5, 0.5], capture: embeddingCapture })

  await retrieveVectorCandidates({
    query: 'how does rag embed?',
    k: 3,
    table,
    embeddings,
    now: makeNow(),
  })

  assert.equal(embeddingCapture.lastQuery, 'how does rag embed?')
  assert.deepEqual(tableCapture.searchVector, [0.5, 0.5])
  assert.equal(tableCapture.distanceType, 'cosine')
  assert.equal(tableCapture.limit, 3)
  assert.equal(tableCapture.where, undefined)
})

test('applies where filter only when noteId is supplied', async () => {
  const capture = {}
  const table = makeStubTable([makeRow()], capture)
  const embeddings = makeStubEmbeddings()

  await retrieveVectorCandidates({
    query: 'q', k: 1, noteId: 'note-1', table, embeddings, now: makeNow(),
  })
  assert.equal(capture.where, 'noteid = "note-1"')
})

test('maps lancedb rows to standard candidates with rank, distance, displaySimilarity, pageContent and metadata', async () => {
  const rows = [
    makeRow({ _distance: 0.10, chunkid: 'a' }),
    makeRow({ _distance: 0.25, chunkid: 'b', noteid: 'note-2' }),
  ]
  const { candidates } = await retrieveVectorCandidates({
    query: 'q', k: 5,
    table: makeStubTable(rows),
    embeddings: makeStubEmbeddings(),
    now: makeNow(),
  })

  assert.equal(candidates.length, 2)
  assert.equal(candidates[0].rank, 1)
  assert.equal(candidates[1].rank, 2)
  assert.equal(candidates[0].distance, 0.10)
  assert.ok(Math.abs(candidates[0].displaySimilarity - 0.90) < 1e-9)
  assert.equal(candidates[0].metadata.chunkId, 'a')
  assert.equal(candidates[1].metadata.noteId, 'note-2')
  assert.equal(typeof candidates[0].pageContent, 'string')
  assert.deepEqual(candidates[0].metadata.headingPath, ['Project', 'RAG'])
})
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `node --test electron/rag/retrieval/vectorRetriever.test.js`
Expected: FAIL with `Cannot find module './vectorRetriever'`.

- [ ] **Step 3: Create the implementation**

Create `electron/rag/retrieval/vectorRetriever.js`:

```js
const {
  mapRagSearchResultItem,
  normalizeHeadingPath,
} = require('../../embedding/ragVectorIndex')

const TRACE_PREVIEW_MAX_CHARS = 200
const NOTE_ID_PATTERN = /^[A-Za-z0-9_\-:]+$/

function buildPreview(text) {
  if (typeof text !== 'string') return ''
  const collapsed = text.replace(/\s+/g, ' ').trim()
  if (collapsed.length <= TRACE_PREVIEW_MAX_CHARS) return collapsed
  return `${collapsed.slice(0, TRACE_PREVIEW_MAX_CHARS)}...`
}

function pad2(n) { return String(n).padStart(2, '0') }

function formatYyyymmddUtc(date) {
  return `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}`
}

function buildTraceId({ questionId, timestamp }) {
  const stamp = formatYyyymmddUtc(new Date(timestamp))
  const suffix = questionId || String(timestamp)
  return `rt-${stamp}-${suffix}`
}

function assertSafeNoteId(noteId) {
  if (noteId == null) return
  if (typeof noteId !== 'string' || !NOTE_ID_PATTERN.test(noteId)) {
    throw new Error('noteId contains unsupported characters for RAG retrieval filter')
  }
}

async function retrieveVectorCandidates({
  query,
  k = 5,
  noteId = null,
  table,
  embeddings,
  questionId = null,
  now = () => Date.now(),
}) {
  assertSafeNoteId(noteId)

  const t0 = now()
  const queryVector = await embeddings.embedQuery(query)
  const t1 = now()

  let searchChain = table.search(queryVector).distanceType('cosine').limit(k)
  if (noteId) {
    searchChain = searchChain.where(`noteid = "${noteId}"`)
  }

  const tSearchStart = now()
  const rows = await searchChain.toArray()
  const tSearchEnd = now()

  const candidates = rows.map((row, index) => {
    const [document, distance] = mapRagSearchResultItem(row)
    return {
      rank: index + 1,
      distance,
      displaySimilarity: 1 - distance,
      pageContent: document.pageContent,
      metadata: {
        ...document.metadata,
        headingPath: normalizeHeadingPath(document.metadata.headingPath),
      },
    }
  })

  const tEnd = now()

  const trace = {
    traceId: buildTraceId({ questionId, timestamp: tEnd }),
    query,
    k,
    noteId,
    embedding: {
      provider: embeddings.config.interfaceType,
      model: embeddings.config.model,
      dim: Array.isArray(queryVector) ? queryVector.length : null,
    },
    timings: {
      embedMs: t1 - t0,
      searchMs: tSearchEnd - tSearchStart,
      totalMs: tEnd - t0,
    },
    candidates: candidates.map((c) => ({
      rank: c.rank,
      noteId: c.metadata.noteId,
      chunkId: c.metadata.chunkId,
      headingPath: c.metadata.headingPath,
      blockType: c.metadata.blockType,
      distance: c.distance,
      displaySimilarity: c.displaySimilarity,
      contentHash: c.metadata.contentHash,
      preview: buildPreview(c.pageContent),
    })),
  }

  return { candidates, trace }
}

module.exports = {
  TRACE_PREVIEW_MAX_CHARS,
  NOTE_ID_PATTERN,
  buildPreview,
  buildTraceId,
  assertSafeNoteId,
  retrieveVectorCandidates,
}
```

- [ ] **Step 4: Run the test and confirm it passes**

Run: `node --test electron/rag/retrieval/vectorRetriever.test.js`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add electron/rag/retrieval/vectorRetriever.js electron/rag/retrieval/vectorRetriever.test.js
git commit -m "feat: add electron-app-free rag vector retrieval core"
```

---

## Task 5: vectorRetriever — Trace, Preview Truncation, traceId, NoteId Validation, Embed Errors

**Files:**
- Test: `electron/rag/retrieval/vectorRetriever.test.js`
- Modify: `electron/rag/retrieval/vectorRetriever.js` (already correct — these tests should pass on the existing implementation)

- [ ] **Step 1: Append the additional cases**

Append to `electron/rag/retrieval/vectorRetriever.test.js`:

```js
const {
  buildPreview,
  TRACE_PREVIEW_MAX_CHARS,
} = require('./vectorRetriever')

test('returns trace with timings and candidate previews', async () => {
  const rows = [makeRow()]
  const { trace } = await retrieveVectorCandidates({
    query: 'q', k: 1,
    table: makeStubTable(rows),
    embeddings: makeStubEmbeddings(),
    questionId: 'rag-001',
    now: makeNow(1000),
  })

  assert.equal(trace.k, 1)
  assert.equal(trace.embedding.provider, 'ollama')
  assert.equal(trace.embedding.model, 'bge-m3')
  assert.equal(typeof trace.timings.embedMs, 'number')
  assert.equal(typeof trace.timings.searchMs, 'number')
  assert.equal(typeof trace.timings.totalMs, 'number')
  assert.ok(trace.timings.totalMs >= trace.timings.embedMs)
  assert.equal(trace.candidates.length, 1)
  assert.equal(trace.candidates[0].chunkId, 'note-1:0003:9d5d1f83')
  assert.equal(typeof trace.candidates[0].preview, 'string')
})

test('preview is whitespace-collapsed and truncated to TRACE_PREVIEW_MAX_CHARS with ellipsis', () => {
  const longText = `lots\nof\twhitespace\n${'x'.repeat(500)}`
  const preview = buildPreview(longText)
  assert.ok(!preview.includes('\n'))
  assert.ok(!preview.includes('\t'))
  assert.equal(preview.length, TRACE_PREVIEW_MAX_CHARS + 3) // 200 chars + '...'
  assert.ok(preview.endsWith('...'))

  const short = buildPreview('  hi   there  ')
  assert.equal(short, 'hi there')
  assert.ok(!short.endsWith('...'))
})

test('traceId follows rt-yyyymmddUtc-questionId format', async () => {
  // 2026-05-07T00:00:00Z = 1778198400000
  const fixedNow = () => 1778198400000
  const { trace } = await retrieveVectorCandidates({
    query: 'q', k: 1,
    table: makeStubTable([makeRow()]),
    embeddings: makeStubEmbeddings(),
    questionId: 'rag-007',
    now: fixedNow,
  })
  assert.equal(trace.traceId, 'rt-20260507-rag-007')
})

test('traceId uses timestamp suffix when questionId is missing', async () => {
  const fixedNow = () => 1778198400000
  const { trace } = await retrieveVectorCandidates({
    query: 'q', k: 1,
    table: makeStubTable([makeRow()]),
    embeddings: makeStubEmbeddings(),
    now: fixedNow,
  })
  assert.equal(trace.traceId, 'rt-20260507-1778198400000')
})

test('rejects unsafe noteId before building where clause', async () => {
  const capture = {}
  const table = makeStubTable([makeRow()], capture)
  await assert.rejects(
    () => retrieveVectorCandidates({
      query: 'q', k: 1, noteId: 'evil"; drop table--',
      table, embeddings: makeStubEmbeddings(), now: makeNow(),
    }),
    /noteId contains unsupported characters/,
  )
  assert.equal(capture.where, undefined)
  assert.equal(capture.searchVector, undefined)
})

test('rethrows embedding adapter failures', async () => {
  await assert.rejects(
    () => retrieveVectorCandidates({
      query: 'q', k: 1,
      table: makeStubTable([makeRow()]),
      embeddings: makeStubEmbeddings({ throwError: new Error('Ollama down') }),
      now: makeNow(),
    }),
    /Ollama down/,
  )
})

test('preserves headingPath as a plain array', async () => {
  const rows = [makeRow({ headingpath: ['One', 'Two'] })]
  const { candidates, trace } = await retrieveVectorCandidates({
    query: 'q', k: 1,
    table: makeStubTable(rows),
    embeddings: makeStubEmbeddings(),
    now: makeNow(),
  })
  assert.deepEqual(candidates[0].metadata.headingPath, ['One', 'Two'])
  assert.deepEqual(trace.candidates[0].headingPath, ['One', 'Two'])
})
```

- [ ] **Step 2: Run all tests**

Run: `node --test electron/rag/retrieval/vectorRetriever.test.js`
Expected: PASS (10 tests total).

- [ ] **Step 3: Commit**

```bash
git add electron/rag/retrieval/vectorRetriever.test.js
git commit -m "test: cover trace, preview, traceId, noteId guard, and embed errors for rag retriever"
```

---

## Task 6: RagVector.performRAG Delegates to vectorRetriever

**Files:**
- Modify: `electron/RagVector.js:205-232`

This is a behavior-preserving refactor. The renderer-facing return shape stays as `[doc, distance]` tuples.

- [ ] **Step 1: Replace the `performRAG()` method**

In `electron/RagVector.js`, replace the existing `performRAG()` method (lines 205-232) with:

```js
  async performRAG(query, k, noteId = null) {
    console.log(`执行RAG搜索，查询: "${query}", k: ${k}${noteId ? `, noteId: ${noteId}` : ''}`);
    try {
      const { candidates, trace } = await retrieveVectorCandidates({
        query,
        k,
        noteId,
        table: this.table,
        embeddings: this.embeddings,
      });

      this.lastRetrievalTrace = trace;

      console.log(`RAG搜索完成，找到 ${candidates.length} 个结果`);

      return candidates.map((candidate) => [
        {
          pageContent: candidate.pageContent,
          metadata: candidate.metadata,
        },
        candidate.distance,
      ]);
    } catch (error) {
      console.error('执行RAG搜索时出错：', error);
      throw error;
    }
  }
```

- [ ] **Step 2: Add the require near the other top-of-file requires**

In `electron/RagVector.js`, after the `ragVectorIndex` require block (around line 8), add:

```js
const { retrieveVectorCandidates } = require('./rag/retrieval/vectorRetriever');
```

- [ ] **Step 3: Initialize `lastRetrievalTrace` in the constructor**

In `electron/RagVector.js`, inside the `constructor()` body (around line 48-56), append:

```js
    this.lastRetrievalTrace = null;
```

- [ ] **Step 4: Verify no usage of `mapRagSearchResultItem` remains in `RagVector.js`**

Run: `grep -n mapRagSearchResultItem electron/RagVector.js`
Expected: only the import line remains. If the import is now unused, remove it from the destructure on line 7.

If unused, change:

```js
const {
  RAG_TABLE_NAME,
  createRagIndexProfile,
  ensureRagIndexProfile,
  mapRagSearchResultItem,
} = require('./embedding/ragVectorIndex');
```

to:

```js
const {
  RAG_TABLE_NAME,
  createRagIndexProfile,
  ensureRagIndexProfile,
} = require('./embedding/ragVectorIndex');
```

- [ ] **Step 5: Run existing test suites that load RAG-adjacent modules**

Run:

```bash
npm run test:embedding
```

Expected: PASS (existing tests untouched).

Run:

```bash
node --test electron/rag/retrieval/*.test.js
```

Expected: PASS (10 + 8 = 18 tests).

- [ ] **Step 6: Commit**

```bash
git add electron/RagVector.js
git commit -m "refactor: delegate RagVector.performRAG to shared retrieval core"
```

---

## Task 7: Shared CLI Lib — validateQuestion + resolveConfigFromEnv

**Files:**
- Create: `scripts/rag-eval-retrieval-lib.js`
- Test: `scripts/rag-eval-retrieval-lib.test.js`

- [ ] **Step 1: Write the failing test for validation + env resolution**

Create `scripts/rag-eval-retrieval-lib.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  validateQuestion,
  validateQuestions,
  resolveConfigFromEnv,
} = require('./rag-eval-retrieval-lib')

test('validateQuestion accepts a well-formed question', () => {
  assert.doesNotThrow(() => validateQuestion({
    id: 'q1',
    question: 'why?',
    expectedNoteIds: [],
    expectedChunkIds: [],
    mustCite: true,
  }, 0))
})

test('validateQuestion rejects malformed entries with index in message', () => {
  assert.throws(() => validateQuestion({}, 3), /index 3/)
  assert.throws(() => validateQuestion({
    id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: 'yes',
  }, 1), /mustCite/)
  assert.throws(() => validateQuestion({
    id: 'q', question: 'q', expectedNoteIds: [], expectedChunkIds: [], mustCite: true,
    expectedAnswerPoints: [42],
  }, 2), /expectedAnswerPoints/)
})

test('validateQuestions rejects non-array fixture', () => {
  assert.throws(() => validateQuestions({ not: 'array' }), /must be an array/)
})

test('resolveConfigFromEnv requires AIDOC_RAG_VECTOR_STORE', () => {
  assert.throws(() => resolveConfigFromEnv({}), /AIDOC_RAG_VECTOR_STORE is required/)
})

test('resolveConfigFromEnv applies defaults for optional vars', () => {
  const config = resolveConfigFromEnv({
    AIDOC_RAG_VECTOR_STORE: '/tmp/store',
  })
  assert.equal(config.vectorStoreDirectory, '/tmp/store')
  assert.equal(config.questionsPath, 'docs/rag/eval/baseline-questions.json')
  assert.equal(config.reportPath, 'docs/rag/eval/latest-report.json')
  assert.equal(config.embedding.interfaceType, 'ollama')
  assert.equal(config.embedding.model, 'bge-m3')
  assert.equal(config.embedding.baseUrl, 'http://localhost:11434')
  assert.equal(config.k, 5)
})

test('resolveConfigFromEnv honors explicit overrides', () => {
  const config = resolveConfigFromEnv({
    AIDOC_RAG_VECTOR_STORE: '/x',
    AIDOC_RAG_EVAL_QUESTIONS: 'custom/q.json',
    AIDOC_RAG_EVAL_REPORT: 'custom/r.json',
    OLLAMA_EMBEDDING_MODEL: 'nomic-embed-text',
    OLLAMA_BASE_URL: 'http://other:11434',
  })
  assert.equal(config.questionsPath, 'custom/q.json')
  assert.equal(config.reportPath, 'custom/r.json')
  assert.equal(config.embedding.model, 'nomic-embed-text')
  assert.equal(config.embedding.baseUrl, 'http://other:11434')
})
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `node --test scripts/rag-eval-retrieval-lib.test.js`
Expected: FAIL with `Cannot find module`.

- [ ] **Step 3: Create the lib with the minimum exports for these tests**

Create `scripts/rag-eval-retrieval-lib.js`:

```js
function validateQuestion(question, index) {
  const prefix = `Question at index ${index}`

  if (!question || typeof question !== 'object' || Array.isArray(question)) {
    throw new Error(`${prefix} must be an object`)
  }
  if (!question.id || typeof question.id !== 'string') {
    throw new Error(`${prefix} must have string id`)
  }
  if (!question.question || typeof question.question !== 'string') {
    throw new Error(`${prefix} must have string question`)
  }
  if (!Array.isArray(question.expectedNoteIds)) {
    throw new Error(`${prefix} must have expectedNoteIds array`)
  }
  if (!Array.isArray(question.expectedChunkIds)) {
    throw new Error(`${prefix} must have expectedChunkIds array`)
  }
  if (typeof question.mustCite !== 'boolean') {
    throw new Error(`${prefix} must have boolean mustCite`)
  }
  if (question.expectedAnswerPoints !== undefined) {
    const ok = Array.isArray(question.expectedAnswerPoints)
      && question.expectedAnswerPoints.every((p) => typeof p === 'string')
    if (!ok) {
      throw new Error(`${prefix} expectedAnswerPoints must be an array of strings`)
    }
  }
}

function validateQuestions(questions) {
  if (!Array.isArray(questions)) {
    throw new Error('questions fixture must be an array')
  }
  questions.forEach(validateQuestion)
}

function resolveConfigFromEnv(env = process.env) {
  const vectorStoreDirectory = env.AIDOC_RAG_VECTOR_STORE
  if (!vectorStoreDirectory) {
    throw new Error(
      'AIDOC_RAG_VECTOR_STORE is required for real retrieval eval.\n' +
      'Example:\n' +
      '  AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" npm run eval:rag:retrieval'
    )
  }
  return {
    vectorStoreDirectory,
    questionsPath: env.AIDOC_RAG_EVAL_QUESTIONS || 'docs/rag/eval/baseline-questions.json',
    reportPath: env.AIDOC_RAG_EVAL_REPORT || 'docs/rag/eval/latest-report.json',
    embedding: {
      interfaceType: 'ollama',
      model: env.OLLAMA_EMBEDDING_MODEL || 'bge-m3',
      baseUrl: env.OLLAMA_BASE_URL || 'http://localhost:11434',
    },
    k: 5,
  }
}

module.exports = {
  validateQuestion,
  validateQuestions,
  resolveConfigFromEnv,
}
```

- [ ] **Step 4: Run tests**

Run: `node --test scripts/rag-eval-retrieval-lib.test.js`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add scripts/rag-eval-retrieval-lib.js scripts/rag-eval-retrieval-lib.test.js
git commit -m "feat: add shared rag eval lib with validation and env resolution"
```

---

## Task 8: Shared CLI Lib — assertEvalProfileMatchesIndex

**Files:**
- Test: `scripts/rag-eval-retrieval-lib.test.js`
- Modify: `scripts/rag-eval-retrieval-lib.js`

- [ ] **Step 1: Append the failing tests for the profile gate**

Append to `scripts/rag-eval-retrieval-lib.test.js`:

```js
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { writeProfile } = require('../electron/embedding/indexProfile')
const { assertEvalProfileMatchesIndex } = require('./rag-eval-retrieval-lib')

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-rag-eval-lib-'))
}

test('assertEvalProfileMatchesIndex fails when index profile is missing', () => {
  const dir = makeTempDir()
  try {
    assert.throws(() => assertEvalProfileMatchesIndex({
      vectorStoreDirectory: dir,
      embedding: { interfaceType: 'ollama', model: 'bge-m3' },
      embeddingDim: 1024,
    }), /RAG index profile was not found/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('assertEvalProfileMatchesIndex fails with diff when profile mismatches', () => {
  const dir = makeTempDir()
  try {
    writeProfile(dir, {
      schemaVersion: 2,
      embeddingProvider: 'ollama',
      embeddingModel: 'bge-m3',
      embeddingDim: 1024,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    assert.throws(() => assertEvalProfileMatchesIndex({
      vectorStoreDirectory: dir,
      embedding: { interfaceType: 'ollama', model: 'nomic-embed-text' },
      embeddingDim: 1024,
    }), /embeddingModel: stored "bge-m3", current "nomic-embed-text"/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('assertEvalProfileMatchesIndex returns the stored profile when configs match', () => {
  const dir = makeTempDir()
  try {
    writeProfile(dir, {
      schemaVersion: 2,
      embeddingProvider: 'ollama',
      embeddingModel: 'bge-m3',
      embeddingDim: 1024,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    const result = assertEvalProfileMatchesIndex({
      vectorStoreDirectory: dir,
      embedding: { interfaceType: 'ollama', model: 'bge-m3' },
      embeddingDim: 1024,
    })
    assert.equal(result.embeddingModel, 'bge-m3')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: Run tests and confirm new ones fail**

Run: `node --test scripts/rag-eval-retrieval-lib.test.js`
Expected: FAIL with `assertEvalProfileMatchesIndex is not a function`.

- [ ] **Step 3: Add the function to the lib**

Edit `scripts/rag-eval-retrieval-lib.js`. At the top, add:

```js
const {
  readProfile,
  compareProfile,
} = require('../electron/embedding/indexProfile')
```

Then append (before `module.exports`):

```js
function buildProfileMismatchMessage(reasons, vectorStoreDirectory) {
  return (
    'Existing LanceDB rag_vectors index profile does not match the current embedding configuration:\n' +
    `${reasons.map((r) => `  - ${r}`).join('\n')}\n` +
    'Delete the directory below and restart the app to rebuild:\n' +
    `  ${vectorStoreDirectory}`
  )
}

function assertEvalProfileMatchesIndex({ vectorStoreDirectory, embedding, embeddingDim }) {
  const stored = readProfile(vectorStoreDirectory)
  if (!stored) {
    throw new Error(
      `RAG index profile was not found at ${vectorStoreDirectory}/index-profile.json.\n` +
      'Open the app and rebuild/reindex notes before running retrieval evaluation.'
    )
  }
  const current = {
    schemaVersion: stored.schemaVersion,
    embeddingProvider: embedding.interfaceType,
    embeddingModel: embedding.model,
    embeddingDim,
  }
  const cmp = compareProfile(stored, current)
  if (!cmp.match) {
    throw new Error(buildProfileMismatchMessage(cmp.reasons, vectorStoreDirectory))
  }
  return stored
}
```

Update `module.exports`:

```js
module.exports = {
  validateQuestion,
  validateQuestions,
  resolveConfigFromEnv,
  assertEvalProfileMatchesIndex,
}
```

- [ ] **Step 4: Run tests**

Run: `node --test scripts/rag-eval-retrieval-lib.test.js`
Expected: PASS (9 tests total).

- [ ] **Step 5: Commit**

```bash
git add scripts/rag-eval-retrieval-lib.js scripts/rag-eval-retrieval-lib.test.js
git commit -m "feat: gate rag eval CLI on index profile match"
```

---

## Task 9: Shared CLI Lib — buildReport + formatTerminalSummary

**Files:**
- Test: `scripts/rag-eval-retrieval-lib.test.js`
- Modify: `scripts/rag-eval-retrieval-lib.js`

- [ ] **Step 1: Append the failing tests**

Append to `scripts/rag-eval-retrieval-lib.test.js`:

```js
const {
  buildReport,
  formatTerminalSummary,
} = require('./rag-eval-retrieval-lib')

test('buildReport keeps full per-question metrics including missing ids', () => {
  const config = {
    k: 5,
    vectorStoreDirectory: '/tmp/store',
    embedding: { interfaceType: 'ollama', model: 'bge-m3', baseUrl: 'http://localhost:11434' },
  }
  const perQuestion = [{
    id: 'rag-001',
    scored: true,
    relevanceType: 'chunk',
    hit: true,
    recallAtK: 0.5,
    mrr: 1,
    firstRelevantRank: 1,
    expectedCount: 2,
    retrievedRelevantCount: 1,
    missingExpectedChunkIds: ['n1:0004:cafe1234'],
    missingExpectedNoteIds: [],
  }]
  const traces = [{
    traceId: 'rt-20260507-rag-001',
    query: 'q?',
    timings: { embedMs: 10, searchMs: 5, totalMs: 16 },
    candidates: [{
      rank: 1, noteId: 'n1', chunkId: 'n1:0001:abcd',
      headingPath: ['A'], blockType: 'paragraph',
      distance: 0.1, displaySimilarity: 0.9,
      contentHash: 'abcd', preview: 'preview',
    }],
  }]
  const summary = {
    questions: 1, scoredQuestions: 1, unscoredQuestions: 0,
    hitRateAtK: 1, recallAtK: 0.5, mrr: 1,
    latency: { p50Ms: 16, p95Ms: 16, maxMs: 16 },
  }

  const report = buildReport({
    generatedAt: '2026-05-07T12:00:00.000Z',
    config, perQuestion, traces, summary,
  })

  assert.equal(report.generatedAt, '2026-05-07T12:00:00.000Z')
  assert.equal(report.config.k, 5)
  assert.equal(report.config.embedding.provider, 'ollama')
  assert.deepEqual(report.summary, summary)

  const result = report.results[0]
  assert.equal(result.id, 'rag-001')
  assert.equal(result.question, 'q?')
  assert.equal(result.metrics.expectedCount, 2)
  assert.equal(result.metrics.retrievedRelevantCount, 1)
  assert.deepEqual(result.metrics.missingExpectedChunkIds, ['n1:0004:cafe1234'])
  assert.deepEqual(result.metrics.missingExpectedNoteIds, [])
  assert.equal(result.trace.traceId, 'rt-20260507-rag-001')
  assert.equal(result.trace.candidates[0].chunkId, 'n1:0001:abcd')
})

test('formatTerminalSummary emits stable lines including report path', () => {
  const summary = {
    questions: 20, scoredQuestions: 18, unscoredQuestions: 2,
    hitRateAtK: 0.78, recallAtK: 0.72, mrr: 0.51,
    latency: { p50Ms: 132, p95Ms: 280, maxMs: 410 },
  }
  const text = formatTerminalSummary(summary, 'docs/rag/eval/latest-report.json')

  assert.match(text, /^RAG Retrieval Eval$/m)
  assert.match(text, /Questions: 20/)
  assert.match(text, /Scored: 18/)
  assert.match(text, /Unscored: 2/)
  assert.match(text, /Hit@5: 0\.78/)
  assert.match(text, /Recall@5: 0\.72/)
  assert.match(text, /MRR: 0\.51/)
  assert.match(text, /Latency p50\/p95: 132ms \/ 280ms/)
  assert.match(text, /Report: docs\/rag\/eval\/latest-report\.json/)
})

test('formatTerminalSummary handles null quality metrics', () => {
  const summary = {
    questions: 1, scoredQuestions: 0, unscoredQuestions: 1,
    hitRateAtK: null, recallAtK: null, mrr: null,
    latency: { p50Ms: null, p95Ms: null, maxMs: null },
  }
  const text = formatTerminalSummary(summary, 'r.json')
  assert.match(text, /Hit@5: n\/a/)
  assert.match(text, /Latency p50\/p95: n\/a \/ n\/a/)
})
```

- [ ] **Step 2: Run tests and confirm new ones fail**

Run: `node --test scripts/rag-eval-retrieval-lib.test.js`
Expected: FAIL with `buildReport is not a function`.

- [ ] **Step 3: Implement `buildReport` and `formatTerminalSummary`**

Append to `scripts/rag-eval-retrieval-lib.js` (before `module.exports`):

```js
function buildReport({ generatedAt, config, perQuestion, traces, summary }) {
  return {
    generatedAt,
    config: {
      k: config.k,
      vectorStoreDirectory: config.vectorStoreDirectory,
      embedding: {
        provider: config.embedding.interfaceType,
        model: config.embedding.model,
        baseUrl: config.embedding.baseUrl,
      },
    },
    summary,
    results: perQuestion.map((m, index) => {
      const trace = traces[index]
      return {
        id: m.id,
        question: trace ? trace.query : null,
        metrics: {
          scored: m.scored,
          relevanceType: m.relevanceType,
          hit: m.hit,
          recallAtK: m.recallAtK,
          mrr: m.mrr,
          firstRelevantRank: m.firstRelevantRank,
          expectedCount: m.expectedCount,
          retrievedRelevantCount: m.retrievedRelevantCount,
          missingExpectedChunkIds: m.missingExpectedChunkIds,
          missingExpectedNoteIds: m.missingExpectedNoteIds,
        },
        trace: trace ? {
          traceId: trace.traceId,
          timings: trace.timings,
          candidates: trace.candidates,
        } : null,
      }
    }),
  }
}

function formatNumber(value) {
  if (value == null) return 'n/a'
  return Number(value).toFixed(2)
}

function formatLatency(value) {
  if (value == null) return 'n/a'
  return `${value}ms`
}

function formatTerminalSummary(summary, reportPath) {
  return [
    'RAG Retrieval Eval',
    `Questions: ${summary.questions}`,
    `Scored: ${summary.scoredQuestions}`,
    `Unscored: ${summary.unscoredQuestions}`,
    `Hit@5: ${formatNumber(summary.hitRateAtK)}`,
    `Recall@5: ${formatNumber(summary.recallAtK)}`,
    `MRR: ${formatNumber(summary.mrr)}`,
    `Latency p50/p95: ${formatLatency(summary.latency.p50Ms)} / ${formatLatency(summary.latency.p95Ms)}`,
    `Report: ${reportPath}`,
  ].join('\n')
}
```

Update `module.exports`:

```js
module.exports = {
  validateQuestion,
  validateQuestions,
  resolveConfigFromEnv,
  assertEvalProfileMatchesIndex,
  buildReport,
  formatTerminalSummary,
}
```

- [ ] **Step 4: Run tests**

Run: `node --test scripts/rag-eval-retrieval-lib.test.js`
Expected: PASS (12 tests total).

- [ ] **Step 5: Commit**

```bash
git add scripts/rag-eval-retrieval-lib.js scripts/rag-eval-retrieval-lib.test.js
git commit -m "feat: add report builder and terminal summary formatter for rag eval"
```

---

## Task 10: Refactor `rag-eval-baseline.js` to Use Shared `validateQuestion`

**Files:**
- Modify: `scripts/rag-eval-baseline.js`

- [ ] **Step 1: Replace the script with the lib-backed version**

Overwrite `scripts/rag-eval-baseline.js` with:

```js
#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')

const { validateQuestions } = require('./rag-eval-retrieval-lib')

const baselinePath = path.join(__dirname, '..', 'docs', 'rag', 'eval', 'baseline-questions.json')

function readQuestions(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8')
  const parsed = JSON.parse(raw)
  return parsed
}

function main() {
  const questions = readQuestions(baselinePath)
  validateQuestions(questions)

  console.log(`RAG baseline questions: ${questions.length}`)
  console.log(`Ready for retrieval evaluation: ${questions.length}`)
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
```

- [ ] **Step 2: Confirm baseline still passes against the existing fixture**

Run: `npm run eval:rag:baseline`
Expected output:

```
RAG baseline questions: 1
Ready for retrieval evaluation: 1
```

- [ ] **Step 3: Commit**

```bash
git add scripts/rag-eval-baseline.js
git commit -m "refactor: share validateQuestion between baseline and retrieval eval"
```

---

## Task 11: CLI Entry — `scripts/rag-eval-retrieval.js`

**Files:**
- Create: `scripts/rag-eval-retrieval.js`

The CLI is the single owner of IO and network calls — fixture read, `lancedb.connect`, `openTable`, `createOllamaEmbeddings`, report write, terminal print. All deterministic logic (validation, profile gate, report build, summary format) goes through the lib.

- [ ] **Step 1: Create the script**

Create `scripts/rag-eval-retrieval.js`:

```js
#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')

const lancedb = require('@lancedb/lancedb')

const { createOllamaEmbeddings } = require('../electron/embedding/ollamaEmbeddings')
const { RAG_TABLE_NAME } = require('../electron/embedding/ragVectorIndex')
const { retrieveVectorCandidates } = require('../electron/rag/retrieval/vectorRetriever')
const {
  computeQuestionMetrics,
  aggregateMetrics,
} = require('../electron/rag/retrieval/retrievalMetrics')
const {
  validateQuestions,
  resolveConfigFromEnv,
  assertEvalProfileMatchesIndex,
  buildReport,
  formatTerminalSummary,
} = require('./rag-eval-retrieval-lib')

function readQuestions(questionsPath) {
  const absolute = path.isAbsolute(questionsPath)
    ? questionsPath
    : path.join(process.cwd(), questionsPath)
  const raw = fs.readFileSync(absolute, 'utf8')
  return JSON.parse(raw)
}

function ensureReportDir(reportPath) {
  const absolute = path.isAbsolute(reportPath)
    ? reportPath
    : path.join(process.cwd(), reportPath)
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  return absolute
}

function writeReport(reportPath, report) {
  const absolute = ensureReportDir(reportPath)
  try {
    fs.writeFileSync(absolute, `${JSON.stringify(report, null, 2)}\n`)
  } catch (error) {
    throw new Error(`Failed to write RAG eval report at ${reportPath}: ${error.message}`)
  }
  return absolute
}

async function main() {
  const config = resolveConfigFromEnv(process.env)

  const questions = readQuestions(config.questionsPath)
  validateQuestions(questions)

  const embeddings = createOllamaEmbeddings({
    interfaceType: config.embedding.interfaceType,
    model: config.embedding.model,
    baseUrl: config.embedding.baseUrl,
  })

  const probeVector = await embeddings.embedQuery('rag eval probe')
  const embeddingDim = probeVector.length

  assertEvalProfileMatchesIndex({
    vectorStoreDirectory: config.vectorStoreDirectory,
    embedding: config.embedding,
    embeddingDim,
  })

  const db = await lancedb.connect(config.vectorStoreDirectory)
  const tableNames = await db.tableNames()
  if (!tableNames.includes(RAG_TABLE_NAME)) {
    throw new Error(
      `RAG vector table ${RAG_TABLE_NAME} was not found in ${config.vectorStoreDirectory}.\n` +
      'Index notes in the app before running retrieval evaluation.'
    )
  }
  const table = await db.openTable(RAG_TABLE_NAME)

  const perQuestion = []
  const traces = []
  const latencies = []

  for (const question of questions) {
    let trace
    let candidates
    try {
      const result = await retrieveVectorCandidates({
        query: question.question,
        k: config.k,
        noteId: null,
        table,
        embeddings,
        questionId: question.id,
      })
      candidates = result.candidates
      trace = result.trace
    } catch (error) {
      throw new Error(`RAG retrieval eval could not embed query ${question.id}: ${error.message}`)
    }

    const metrics = computeQuestionMetrics({ question, candidates, k: config.k })
    perQuestion.push(metrics)
    traces.push(trace)
    latencies.push(trace.timings.totalMs)
  }

  const summary = aggregateMetrics({ perQuestion, latencies })
  const generatedAt = new Date().toISOString()
  const report = buildReport({ generatedAt, config, perQuestion, traces, summary })

  const written = writeReport(config.reportPath, report)
  console.log(formatTerminalSummary(summary, config.reportPath))
  return written
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
```

- [ ] **Step 2: Smoke-check the CLI fails fast without env**

Run: `node scripts/rag-eval-retrieval.js`
Expected: process exits non-zero with the message:

```
AIDOC_RAG_VECTOR_STORE is required for real retrieval eval.
```

- [ ] **Step 3: Commit**

```bash
git add scripts/rag-eval-retrieval.js
git commit -m "feat: add rag retrieval eval CLI entry"
```

---

## Task 12: Wire `package.json` Scripts

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Update the `scripts` block**

Edit `package.json`. Replace the existing `scripts` block with:

```json
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "serve": "vite preview",
    "electron:dev": "concurrently \"vite\" \"wait-on http://localhost:5173 && cross-env NODE_ENV=development electron .\"",
    "electron:build": "cross-env ELECTRON=true vite build && electron-builder",
    "test:ai-generation": "node --test electron/aiGeneration/*.test.js",
    "test:embedding": "node --test electron/embedding/*.test.js",
    "test:rag": "node --test 'src/rag/**/*.test.js'",
    "test:rag-retrieval": "node --test 'electron/rag/**/*.test.js' 'scripts/rag-eval-*.test.js'",
    "eval:rag:baseline": "node scripts/rag-eval-baseline.js",
    "eval:rag:retrieval": "node scripts/rag-eval-retrieval.js"
  },
```

- [ ] **Step 2: Run the new test command**

Run: `npm run test:rag-retrieval`
Expected: PASS (all retrievalMetrics + vectorRetriever + lib tests).

- [ ] **Step 3: Run the baseline command**

Run: `npm run eval:rag:baseline`
Expected: PASS with `RAG baseline questions: 1`.

- [ ] **Step 4: Commit**

```bash
git add package.json
git commit -m "chore: add eval:rag:retrieval and test:rag-retrieval scripts"
```

---

## Task 13: Ignore Generated Reports

**Files:**
- Modify: `.gitignore`

- [ ] **Step 1: Append the ignore rules**

Edit `.gitignore`. Append at the end:

```gitignore

# RAG eval generated artifacts
docs/rag/eval/latest-report.json
docs/rag/eval/reports/
```

- [ ] **Step 2: Verify**

Run: `git check-ignore -v docs/rag/eval/latest-report.json`
Expected output mentions `.gitignore` with the new rule.

- [ ] **Step 3: Commit**

```bash
git add .gitignore
git commit -m "chore: ignore generated rag eval reports"
```

---

## Task 14: Final Verification

**Files:** none

- [ ] **Step 1: Run the full automated test surface**

Run each, in sequence, and confirm PASS:

```bash
npm run test:embedding
npm run test:rag
npm run test:ai-generation
npm run test:rag-retrieval
npm run eval:rag:baseline
npm run build
```

If any command fails, stop and fix before proceeding.

- [ ] **Step 2: Confirm CLI fails fast on missing env**

Run: `node scripts/rag-eval-retrieval.js`
Expected: non-zero exit with `AIDOC_RAG_VECTOR_STORE is required` message.

- [ ] **Step 3: Manual real-data smoke (optional, requires local index + Ollama)**

Only if Ollama is running and the app has indexed at least one note:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
  npm run eval:rag:retrieval
```

Expected:
- Terminal prints `RAG Retrieval Eval` block.
- `docs/rag/eval/latest-report.json` is written.
- The single fixture question is `unscored: true` (it has no expected IDs).
- `git status` shows the report as ignored.

If the embedding model in the running Ollama or the env override does not match the index, expect a profile mismatch error — that confirms the gate works.

- [ ] **Step 4: Sanity-grep for leftover dead code**

Run:

```bash
grep -n mapRagSearchResultItem electron/RagVector.js
```

Expected: no output (the helper is now reached only via `vectorRetriever.js`).

Run:

```bash
grep -rn "validateQuestion" scripts/
```

Expected: every match in `scripts/` resolves to `rag-eval-retrieval-lib.js` (definition) or imports from it.

- [ ] **Step 5: Final commit if anything was tidied**

If steps 1-4 produced no changes, skip. Otherwise:

```bash
git add -p
git commit -m "chore: address final verification follow-ups"
```

---

## Success Criteria Checklist

- [ ] App runtime RAG search and CLI eval share `retrieveVectorCandidates()`.
- [ ] `RagVector.performRAG()` keeps the `[doc, distance]` tuple contract.
- [ ] Candidates expose `rank`, `distance`, `displaySimilarity`, `pageContent`, full metadata.
- [ ] `eval:rag:baseline` and `eval:rag:retrieval` share one `validateQuestion()`.
- [ ] CLI refuses to run on missing/mismatched `index-profile.json`.
- [ ] Report includes `expectedCount`, `retrievedRelevantCount`, `missingExpectedChunkIds`, `missingExpectedNoteIds`.
- [ ] Aggregate metrics use macro-average; no scored questions yields `null`, not `0`.
- [ ] Latency percentiles use nearest-rank: `sorted[ceil(p*n)-1]`.
- [ ] Trace previews are whitespace-collapsed and capped at `TRACE_PREVIEW_MAX_CHARS = 200` with `...` suffix.
- [ ] `traceId` follows `rt-yyyymmddUtc-questionId`.
- [ ] `noteId` is rejected when it contains characters outside `[A-Za-z0-9_\-:]`.
- [ ] Generated report is git-ignored.
- [ ] `npm run test:rag-retrieval`, `npm run test:embedding`, `npm run test:rag`, `npm run test:ai-generation`, `npm run build` all pass.
