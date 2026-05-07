# RAG Hybrid Retrieval + RRF Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a chunk-level keyword retriever and Reciprocal Rank Fusion (RRF) over the existing LanceDB vector retrieval, route runtime `RagVector.performRAG` through hybrid by default, and let the CLI eval emit a vector-vs-hybrid side-by-side report so retrieval improvements are quantified instead of asserted.

**Architecture:** A new `bigramTokenizer` + `keywordRetriever` produce a session-scoped FlexSearch index over chunk text built once at startup. `hybridRetriever` orchestrates vector + keyword retrieval (sharing the query embedding via an injectable `queryVector` parameter on `vectorRetriever`) and fuses results via `rrfFuse(c=60, overfetch=20)`. The CLI evaluator runs both retrievers per question against the same overfetched LanceDB candidates, computes `computeDeltas` / `computeWinner`, and writes a nested-by-retriever report.

**Tech Stack:** CommonJS, `node:test`, `node:assert/strict`, existing `flexsearch` dep, existing `mapRagSearchResultItem` / `normalizeHeadingPath` helpers, existing `retrievalMetrics` / eval CLI plumbing.

---

## File Structure

**Created**

| Path | Responsibility |
|---|---|
| `electron/rag/retrieval/bigramTokenizer.js` | Pure `tokenize(text) -> string[]` with ASCII alnum + CJK bigram rules. |
| `electron/rag/retrieval/bigramTokenizer.test.js` | Unit tests, no deps. |
| `electron/rag/retrieval/keywordRetriever.js` | `buildKeywordIndex({ table, tokenizer })` + `retrieveKeywordCandidates({ ... })`. |
| `electron/rag/retrieval/keywordRetriever.test.js` | Stub-table unit tests. |
| `electron/rag/retrieval/hybridRetriever.js` | `HYBRID_OVERFETCH`, `HYBRID_RRF_C`, `rrfFuse`, `composeHybridTrace`, `retrieveHybridCandidates`. |
| `electron/rag/retrieval/hybridRetriever.test.js` | rrfFuse math + orchestrator tests with stubbed sub-retrievers. |

**Modified**

| Path | Change |
|---|---|
| `electron/rag/retrieval/vectorRetriever.js` | Accept optional `queryVector`; `retriever: 'vector'` in trace. |
| `electron/rag/retrieval/vectorRetriever.test.js` | Cases for `queryVector` injection + new trace field. |
| `electron/RagVector.js` | `initialize` builds `this.keywordIndex`; `performRAG` delegates to `retrieveHybridCandidates`; `removeDocuments` evicts `idToRow`; `deleteSavedRagIndex` resets index. |
| `scripts/rag-eval-retrieval.js` | A/B run; share embedding + LanceDB overfetch across both retrievers; `composeHybridTrace` for hybrid trace. |
| `scripts/rag-eval-retrieval-lib.js` | New `computeWinner`, `computeDeltas`; `buildReport` nested by-retriever; `formatTerminalSummary` table layout with delta row. |
| `scripts/rag-eval-retrieval-lib.test.js` | New tests for the four behaviors above. |

---

## Conventions

- **Tests:** `node:test` + `node:assert/strict`, pattern as in `electron/embedding/ragVectorIndex.test.js`.
- **Imports:** CommonJS only. No `require('electron')` inside `electron/rag/retrieval/**` or `scripts/**`.
- **Commits:** small, scoped, conventional (`feat:`, `refactor:`, `test:`, `chore:`).
- **Worktree:** This plan should be executed in a dedicated worktree per `superpowers:using-git-worktrees`. The previous worktree was merged and removed; create a fresh one for this feature.

---

## Task 1: bigramTokenizer pure function

**Files:**
- Create: `electron/rag/retrieval/bigramTokenizer.js`
- Test: `electron/rag/retrieval/bigramTokenizer.test.js`

- [ ] **Step 1: Write the failing test**

Create `electron/rag/retrieval/bigramTokenizer.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const { tokenize } = require('./bigramTokenizer')

test('returns empty array for empty input', () => {
  assert.deepEqual(tokenize(''), [])
  assert.deepEqual(tokenize('   '), [])
  assert.deepEqual(tokenize('，。!?'), [])
})

test('lowercases and word-splits ASCII tokens preserving _ and -', () => {
  assert.deepEqual(tokenize('A B-c_d'), ['a', 'b-c_d'])
  assert.deepEqual(tokenize('Ollama BGE-M3 v1.0'), ['ollama', 'bge-m3', 'v1', '0'])
})

test('emits overlapping bigrams for CJK runs', () => {
  assert.deepEqual(tokenize('向量数据库'), ['向量', '量数', '数据', '据库'])
})

test('emits a unigram for a single CJK character run', () => {
  assert.deepEqual(tokenize('A 一 B'), ['a', '一', 'b'])
})

test('mixes CJK bigrams and ASCII tokens', () => {
  assert.deepEqual(
    tokenize('当前项目用 Ollama bge-m3 接入'),
    ['当前', '前项', '项目', 'ollama', 'bge-m3', '接入'],
  )
})

test('hiragana and katakana act as separators (not indexed)', () => {
  assert.deepEqual(tokenize('A の B'), ['a', 'b'])
  assert.deepEqual(tokenize('テスト'), [])
})

test('does not produce tokens spanning whitespace or punctuation', () => {
  assert.deepEqual(tokenize('foo, bar'), ['foo', 'bar'])
  assert.deepEqual(tokenize('一  二'), ['一', '二'])
})
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `node --test electron/rag/retrieval/bigramTokenizer.test.js`
Expected: FAIL with `Cannot find module './bigramTokenizer'`.

- [ ] **Step 3: Implement the tokenizer**

Create `electron/rag/retrieval/bigramTokenizer.js`:

```js
const CJK_RANGES = [
  [0x3400, 0x4dbf],   // CJK Extension A
  [0x4e00, 0x9fff],   // CJK Unified Ideographs (Basic)
  [0xf900, 0xfaff],   // CJK Compatibility Ideographs
]

function isCjkCodePoint(cp) {
  for (const [lo, hi] of CJK_RANGES) {
    if (cp >= lo && cp <= hi) return true
  }
  return false
}

function isAsciiAlnumExtended(cp) {
  // 0-9, A-Z, a-z, '_', '-'
  return (
    (cp >= 0x30 && cp <= 0x39) ||
    (cp >= 0x41 && cp <= 0x5a) ||
    (cp >= 0x61 && cp <= 0x7a) ||
    cp === 0x5f ||
    cp === 0x2d
  )
}

function emitAsciiToken(buffer, out) {
  if (buffer.length === 0) return
  out.push(buffer.toLowerCase())
}

function emitCjkBigrams(buffer, out) {
  if (buffer.length === 0) return
  if (buffer.length === 1) {
    out.push(buffer)
    return
  }
  for (let i = 0; i + 1 < buffer.length; i++) {
    out.push(buffer.slice(i, i + 2))
  }
}

function tokenize(text) {
  if (typeof text !== 'string' || text.length === 0) return []

  const out = []
  let asciiBuf = ''
  let cjkBuf = ''

  for (const ch of text) {
    const cp = ch.codePointAt(0)
    if (isAsciiAlnumExtended(cp)) {
      if (cjkBuf) {
        emitCjkBigrams(cjkBuf, out)
        cjkBuf = ''
      }
      asciiBuf += ch
    } else if (isCjkCodePoint(cp)) {
      if (asciiBuf) {
        emitAsciiToken(asciiBuf, out)
        asciiBuf = ''
      }
      cjkBuf += ch
    } else {
      if (asciiBuf) {
        emitAsciiToken(asciiBuf, out)
        asciiBuf = ''
      }
      if (cjkBuf) {
        emitCjkBigrams(cjkBuf, out)
        cjkBuf = ''
      }
    }
  }
  emitAsciiToken(asciiBuf, out)
  emitCjkBigrams(cjkBuf, out)
  return out
}

module.exports = {
  CJK_RANGES,
  tokenize,
}
```

- [ ] **Step 4: Run the test and confirm it passes**

Run: `node --test electron/rag/retrieval/bigramTokenizer.test.js`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add electron/rag/retrieval/bigramTokenizer.js electron/rag/retrieval/bigramTokenizer.test.js
git commit -m "feat: add cjk bigram + ascii word tokenizer for rag keyword retrieval"
```

---

## Task 2: vectorRetriever supports injectable queryVector

**Files:**
- Modify: `electron/rag/retrieval/vectorRetriever.js`
- Modify: `electron/rag/retrieval/vectorRetriever.test.js`

- [ ] **Step 1: Append the failing tests**

Append to `electron/rag/retrieval/vectorRetriever.test.js`:

```js
test('skips embedQuery when queryVector is provided', async () => {
  const embedCapture = {}
  const { trace } = await retrieveVectorCandidates({
    query: 'q',
    queryVector: [0.9, 0.1, 0.0],
    k: 1,
    table: makeStubTable([makeRow()]),
    embeddings: makeStubEmbeddings({ capture: embedCapture }),
    now: makeNow(),
  })
  assert.equal(embedCapture.lastQuery, undefined)
  assert.equal(trace.timings.embedMs, 0)
  assert.equal(trace.embedding.dim, 3)
})

test('vector trace includes retriever: "vector"', async () => {
  const { trace } = await retrieveVectorCandidates({
    query: 'q', k: 1,
    table: makeStubTable([makeRow()]),
    embeddings: makeStubEmbeddings(),
    now: makeNow(),
  })
  assert.equal(trace.retriever, 'vector')
})
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `node --test electron/rag/retrieval/vectorRetriever.test.js`
Expected: FAIL on the new two tests.

- [ ] **Step 3: Update vectorRetriever to accept queryVector and emit retriever field**

Edit `electron/rag/retrieval/vectorRetriever.js`. Replace the `retrieveVectorCandidates` function with:

```js
async function retrieveVectorCandidates({
  query,
  queryVector = null,
  k = 5,
  noteId = null,
  table,
  embeddings,
  questionId = null,
  now = () => Date.now(),
}) {
  assertSafeNoteId(noteId)

  const t0 = now()
  let resolvedVector = queryVector
  if (resolvedVector == null) {
    resolvedVector = await embeddings.embedQuery(query)
  }
  const t1 = now()
  const embedMs = queryVector == null ? t1 - t0 : 0

  let searchChain = table.search(resolvedVector).distanceType('cosine').limit(k)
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
    retriever: 'vector',
    query,
    k,
    noteId,
    embedding: {
      provider: embeddings.config.interfaceType,
      model: embeddings.config.model,
      dim: Array.isArray(resolvedVector) ? resolvedVector.length : null,
    },
    timings: {
      embedMs,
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
```

- [ ] **Step 4: Run all vectorRetriever tests**

Run: `node --test electron/rag/retrieval/vectorRetriever.test.js`
Expected: PASS (12 tests; original 10 + 2 new).

- [ ] **Step 5: Commit**

```bash
git add electron/rag/retrieval/vectorRetriever.js electron/rag/retrieval/vectorRetriever.test.js
git commit -m "feat: vectorRetriever accepts injected queryVector and emits retriever field"
```

---

## Task 3: keywordRetriever.buildKeywordIndex

**Files:**
- Create: `electron/rag/retrieval/keywordRetriever.js`
- Test: `electron/rag/retrieval/keywordRetriever.test.js`

- [ ] **Step 1: Write the failing test**

Create `electron/rag/retrieval/keywordRetriever.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const { buildKeywordIndex } = require('./keywordRetriever')

function makeRow(overrides = {}) {
  return {
    text: '当前项目用 Ollama bge-m3 接入',
    noteid: 'note-1',
    source: 'note',
    timestamp: 0,
    chunkindex: 0,
    chunkid: 'note-1:0001:abcd',
    headingpath: ['Project', 'RAG'],
    blocktype: 'paragraph',
    tokenestimate: 10,
    contenthash: 'abcd',
    ...overrides,
  }
}

function makeStubTable(rows) {
  return {
    async toArray() { return rows },
  }
}

test('builds an index with one entry per chunk', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'a', text: 'Ollama bge-m3' }),
    makeRow({ chunkid: 'b', text: '另一个 笔记 关于 LanceDB' }),
  ])
  const ki = await buildKeywordIndex({ table })
  assert.equal(ki.chunkCount, 2)
  assert.equal(ki.idToRow.size, 2)
  assert.ok(ki.idToRow.has('a'))
  assert.ok(ki.idToRow.has('b'))
  assert.equal(typeof ki.builtAtMs, 'number')
})

test('skips rows missing chunkid', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'a' }),
    makeRow({ chunkid: undefined }),
    makeRow({ chunkid: '' }),
  ])
  const ki = await buildKeywordIndex({ table })
  assert.equal(ki.chunkCount, 1)
  assert.equal(ki.idToRow.size, 1)
  assert.ok(ki.idToRow.has('a'))
})

test('keeps idToRow entry for empty-text rows but does not index them', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'with', text: '内容' }),
    makeRow({ chunkid: 'empty', text: '   ' }),
  ])
  const ki = await buildKeywordIndex({ table })
  assert.equal(ki.idToRow.size, 2)
  // empty-text row should not match any token-based query; the test in retrieve will validate this
})

test('propagates table errors', async () => {
  const table = { async toArray() { throw new Error('lancedb fail') } }
  await assert.rejects(() => buildKeywordIndex({ table }), /lancedb fail/)
})
```

- [ ] **Step 2: Run and confirm it fails**

Run: `node --test electron/rag/retrieval/keywordRetriever.test.js`
Expected: FAIL with `Cannot find module './keywordRetriever'`.

- [ ] **Step 3: Implement buildKeywordIndex**

Create `electron/rag/retrieval/keywordRetriever.js`:

```js
const FlexSearch = require('flexsearch')

const { tokenize: defaultTokenize } = require('./bigramTokenizer')

function whitespaceTokenize(s) {
  return s.split(' ').filter(Boolean)
}

async function buildKeywordIndex({ table, tokenizer = defaultTokenize, now = () => Date.now() }) {
  const index = new FlexSearch.Index({ tokenize: whitespaceTokenize })
  const idToRow = new Map()
  let chunkCount = 0

  const rows = await table.toArray()
  for (const row of rows) {
    const id = row?.chunkid
    if (typeof id !== 'string' || id.length === 0) continue
    idToRow.set(id, row)
    const tokens = tokenizer(row.text || '')
    if (tokens.length > 0) {
      index.add(id, tokens.join(' '))
      chunkCount += 1
    }
  }

  return { index, idToRow, chunkCount, builtAtMs: now() }
}

module.exports = {
  buildKeywordIndex,
}
```

- [ ] **Step 4: Run and confirm passes**

Run: `node --test electron/rag/retrieval/keywordRetriever.test.js`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add electron/rag/retrieval/keywordRetriever.js electron/rag/retrieval/keywordRetriever.test.js
git commit -m "feat: build session-scoped keyword index over rag chunks"
```

---

## Task 4: keywordRetriever.retrieveKeywordCandidates

**Files:**
- Modify: `electron/rag/retrieval/keywordRetriever.js`
- Modify: `electron/rag/retrieval/keywordRetriever.test.js`

- [ ] **Step 1: Append failing tests**

Append to `electron/rag/retrieval/keywordRetriever.test.js`:

```js
const { retrieveKeywordCandidates } = require('./keywordRetriever')

function makeNow(start = 1000) {
  let t = start
  return () => { const v = t; t += 1; return v }
}

test('retrieves keyword candidates with distance:null and trace retriever:keyword', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'a', text: 'Ollama bge-m3 接入' }),
    makeRow({ chunkid: 'b', text: '另一个 笔记 关于 LanceDB', noteid: 'note-2' }),
    makeRow({ chunkid: 'c', text: '随便 内容' }),
  ])
  const ki = await buildKeywordIndex({ table })
  const { candidates, trace } = await retrieveKeywordCandidates({
    query: 'Ollama 接入',
    k: 5,
    keywordIndex: ki,
    now: makeNow(),
  })

  assert.ok(candidates.length >= 1)
  assert.equal(candidates[0].metadata.chunkId, 'a')
  assert.equal(candidates[0].distance, null)
  assert.equal(candidates[0].displaySimilarity, null)
  assert.equal(candidates[0].rank, 1)
  assert.equal(typeof candidates[0].pageContent, 'string')
  assert.equal(trace.retriever, 'keyword')
  assert.equal(trace.k, 5)
  assert.equal(typeof trace.timings.tokenizeMs, 'number')
  assert.equal(typeof trace.timings.searchMs, 'number')
  assert.equal(typeof trace.timings.totalMs, 'number')
  assert.equal(trace.tokenCount > 0, true)
})

test('returns empty candidates for empty query tokens', async () => {
  const table = makeStubTable([makeRow({ chunkid: 'a' })])
  const ki = await buildKeywordIndex({ table })
  const { candidates, trace } = await retrieveKeywordCandidates({
    query: '   ，。',
    k: 5,
    keywordIndex: ki,
    now: makeNow(),
  })
  assert.deepEqual(candidates, [])
  assert.equal(trace.tokenCount, 0)
})

test('post-filters by noteId when supplied', async () => {
  const table = makeStubTable([
    makeRow({ chunkid: 'a', text: 'Ollama 接入', noteid: 'note-1' }),
    makeRow({ chunkid: 'b', text: 'Ollama 接入', noteid: 'note-2' }),
  ])
  const ki = await buildKeywordIndex({ table })
  const { candidates } = await retrieveKeywordCandidates({
    query: 'Ollama',
    k: 5,
    noteId: 'note-2',
    keywordIndex: ki,
    now: makeNow(),
  })
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].metadata.noteId, 'note-2')
})

test('skips ids missing from idToRow and lists them in trace.staleIds', async () => {
  const table = makeStubTable([makeRow({ chunkid: 'a' }), makeRow({ chunkid: 'b' })])
  const ki = await buildKeywordIndex({ table })
  ki.idToRow.delete('a') // simulate stale entry from removeDocuments
  const { candidates, trace } = await retrieveKeywordCandidates({
    query: 'Ollama',
    k: 5,
    keywordIndex: ki,
    now: makeNow(),
  })
  for (const c of candidates) {
    assert.notEqual(c.metadata.chunkId, 'a')
  }
  assert.ok(trace.staleIds.includes('a'))
})
```

- [ ] **Step 2: Run and confirm new tests fail**

Run: `node --test electron/rag/retrieval/keywordRetriever.test.js`
Expected: FAIL on `retrieveKeywordCandidates is not a function`.

- [ ] **Step 3: Implement retrieveKeywordCandidates**

Edit `electron/rag/retrieval/keywordRetriever.js`. Add imports and the new function before `module.exports`:

```js
const { mapRagSearchResultItem, normalizeHeadingPath } = require('../../embedding/ragVectorIndex')
const { buildPreview, buildTraceId } = require('./vectorRetriever')

async function retrieveKeywordCandidates({
  query,
  k = 5,
  noteId = null,
  keywordIndex,
  tokenizer = defaultTokenize,
  questionId = null,
  now = () => Date.now(),
}) {
  const t0 = now()
  const tokens = tokenizer(query || '')
  const tTok = now()

  const staleIds = []
  let rawIds = []

  if (tokens.length > 0) {
    const queryString = tokens.join(' ')
    rawIds = keywordIndex.index.search(queryString, k * 4) || []
  }
  const tSearch = now()

  const candidates = []
  for (const id of rawIds) {
    if (candidates.length >= k * 4) break // soft cap before post-filter
    const row = keywordIndex.idToRow.get(id)
    if (!row) {
      staleIds.push(id)
      continue
    }
    const [document] = mapRagSearchResultItem(row)
    if (noteId && document.metadata.noteId !== noteId) continue
    candidates.push({
      rank: candidates.length + 1,
      distance: null,
      displaySimilarity: null,
      pageContent: document.pageContent,
      metadata: {
        ...document.metadata,
        headingPath: normalizeHeadingPath(document.metadata.headingPath),
      },
    })
    if (candidates.length >= k) break
  }

  const tEnd = now()

  const trace = {
    traceId: buildTraceId({ questionId, timestamp: tEnd }),
    retriever: 'keyword',
    query,
    k,
    noteId,
    tokenCount: tokens.length,
    staleIds,
    timings: {
      tokenizeMs: tTok - t0,
      searchMs: tSearch - tTok,
      totalMs: tEnd - t0,
    },
    candidates: candidates.map((c) => ({
      rank: c.rank,
      noteId: c.metadata.noteId,
      chunkId: c.metadata.chunkId,
      headingPath: c.metadata.headingPath,
      blockType: c.metadata.blockType,
      distance: null,
      displaySimilarity: null,
      contentHash: c.metadata.contentHash,
      preview: buildPreview(c.pageContent),
    })),
  }

  return { candidates, trace }
}
```

Update `module.exports`:

```js
module.exports = {
  buildKeywordIndex,
  retrieveKeywordCandidates,
}
```

- [ ] **Step 4: Run all keywordRetriever tests**

Run: `node --test electron/rag/retrieval/keywordRetriever.test.js`
Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add electron/rag/retrieval/keywordRetriever.js electron/rag/retrieval/keywordRetriever.test.js
git commit -m "feat: keyword retrieval with bigram tokens, noteId post-filter, stale id trace"
```

---

## Task 5: hybridRetriever.rrfFuse

**Files:**
- Create: `electron/rag/retrieval/hybridRetriever.js`
- Test: `electron/rag/retrieval/hybridRetriever.test.js`

- [ ] **Step 1: Write the failing tests**

Create `electron/rag/retrieval/hybridRetriever.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  HYBRID_RRF_C,
  HYBRID_OVERFETCH,
  rrfFuse,
} = require('./hybridRetriever')

function cand(chunkId, distance = 0.5, extra = {}) {
  return {
    rank: 1,
    distance,
    displaySimilarity: distance == null ? null : 1 - distance,
    pageContent: chunkId,
    metadata: { chunkId, noteId: 'n', headingPath: [], blockType: 'paragraph', contentHash: chunkId },
    ...extra,
  }
}

test('exports HYBRID_RRF_C=60 and HYBRID_OVERFETCH=20', () => {
  assert.equal(HYBRID_RRF_C, 60)
  assert.equal(HYBRID_OVERFETCH, 20)
})

test('non-overlapping lists merge with rrf score = 1/(c+rank)', () => {
  const fused = rrfFuse(
    [[cand('a', 0.1), cand('b', 0.2)], [cand('c', null), cand('d', null)]],
    { c: 60, k: 4 },
  )
  assert.equal(fused.length, 4)
  // Rank 1 in either list: 1/(60+1) = 0.01639
  assert.ok(fused[0].rrfScore > fused[3].rrfScore)
  assert.equal(fused[0].sourceRanks.vector === 1 || fused[0].sourceRanks.keyword === 1, true)
})

test('overlapping ids sum scores so the union candidate ranks first', () => {
  const fused = rrfFuse(
    [
      [cand('a', 0.1), cand('b', 0.2), cand('c', 0.3)],
      [cand('c', null), cand('a', null)],
    ],
    { c: 60, k: 3 },
  )
  // a is rank 1 in vector + rank 2 in keyword: 1/61 + 1/62 ≈ 0.0325
  // c is rank 3 in vector + rank 1 in keyword: 1/63 + 1/61 ≈ 0.0323
  // b is rank 2 in vector only: 1/62 ≈ 0.0161
  assert.equal(fused[0].metadata.chunkId, 'a')
  assert.equal(fused[1].metadata.chunkId, 'c')
  assert.equal(fused[2].metadata.chunkId, 'b')
  assert.equal(fused[0].sourceRanks.vector, 1)
  assert.equal(fused[0].sourceRanks.keyword, 2)
})

test('tie-break uses smaller known distance when scores match', () => {
  // Both lists put a, b at the same ranks → equal RRF scores
  const fused = rrfFuse(
    [[cand('a', 0.5), cand('b', 0.1)], [cand('a', null), cand('b', null)]],
    { c: 60, k: 2 },
  )
  // a and b both have score 1/61 + 1/61. Tie-break: smaller distance wins → b(0.1) before a(0.5)
  assert.equal(fused[0].metadata.chunkId, 'b')
  assert.equal(fused[1].metadata.chunkId, 'a')
})

test('tie-break preserves insertion order when both candidates lack distance', () => {
  const fused = rrfFuse(
    [[], [cand('x', null), cand('y', null)]],
    { c: 60, k: 2 },
  )
  assert.equal(fused[0].metadata.chunkId, 'x')
  assert.equal(fused[1].metadata.chunkId, 'y')
})

test('slices to k', () => {
  const list = []
  for (let i = 0; i < 25; i++) list.push(cand(`x${i}`, i / 100))
  const fused = rrfFuse([list, []], { c: 60, k: 5 })
  assert.equal(fused.length, 5)
})

test('fused candidates carry rrfScore and sourceRanks', () => {
  const fused = rrfFuse([[cand('a', 0.1)], [cand('a', null)]], { c: 60, k: 1 })
  assert.equal(typeof fused[0].rrfScore, 'number')
  assert.deepEqual(fused[0].sourceRanks, { vector: 1, keyword: 1 })
  assert.equal(fused[0].rank, 1)
})
```

- [ ] **Step 2: Run and confirm fails**

Run: `node --test electron/rag/retrieval/hybridRetriever.test.js`
Expected: FAIL with `Cannot find module './hybridRetriever'`.

- [ ] **Step 3: Implement constants and rrfFuse**

Create `electron/rag/retrieval/hybridRetriever.js`:

```js
const HYBRID_OVERFETCH = 20
const HYBRID_RRF_C = 60

function rrfFuse(rankedLists, { c = HYBRID_RRF_C, k }) {
  const acc = new Map()
  const NAMES = ['vector', 'keyword']

  rankedLists.forEach((list, listIdx) => {
    const sourceName = NAMES[listIdx] || `list${listIdx}`
    list.forEach((cand, i) => {
      const id = cand?.metadata?.chunkId
      if (id == null) return
      const contrib = 1 / (c + i + 1)
      const entry = acc.get(id)
      if (entry) {
        entry.score += contrib
        const existingD = entry.candidate.distance
        const newD = cand.distance
        if (newD != null && (existingD == null || newD < existingD)) {
          entry.candidate = cand
        }
        entry.sourceRanks[sourceName] = i + 1
      } else {
        const sourceRanks = { vector: null, keyword: null }
        sourceRanks[sourceName] = i + 1
        acc.set(id, { score: contrib, candidate: cand, sourceRanks })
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

module.exports = {
  HYBRID_OVERFETCH,
  HYBRID_RRF_C,
  rrfFuse,
}
```

- [ ] **Step 4: Run and confirm passes**

Run: `node --test electron/rag/retrieval/hybridRetriever.test.js`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add electron/rag/retrieval/hybridRetriever.js electron/rag/retrieval/hybridRetriever.test.js
git commit -m "feat: rrf fusion math for hybrid rag retrieval"
```

---

## Task 6: hybridRetriever.composeHybridTrace + retrieveHybridCandidates

**Files:**
- Modify: `electron/rag/retrieval/hybridRetriever.js`
- Modify: `electron/rag/retrieval/hybridRetriever.test.js`

- [ ] **Step 1: Append failing tests**

Append to `electron/rag/retrieval/hybridRetriever.test.js`:

```js
const { composeHybridTrace, retrieveHybridCandidates } = require('./hybridRetriever')

function makeNow(start = 1000) {
  let t = start
  return () => { const v = t; t += 1; return v }
}

function makeVectorTrace(overrides = {}) {
  return {
    traceId: 'rt-20260507-vec',
    retriever: 'vector',
    query: 'q', k: 20, noteId: null,
    embedding: { provider: 'ollama', model: 'bge-m3', dim: 1024 },
    timings: { embedMs: 42, searchMs: 18, totalMs: 60 },
    candidates: [],
    ...overrides,
  }
}

function makeKeywordTrace(overrides = {}) {
  return {
    traceId: 'rt-20260507-kw',
    retriever: 'keyword',
    query: 'q', k: 20, noteId: null,
    tokenCount: 4, staleIds: [],
    timings: { tokenizeMs: 1, searchMs: 5, totalMs: 6 },
    candidates: [],
    ...overrides,
  }
}

test('composeHybridTrace assembles the hybrid trace shape', () => {
  const fused = [
    { rank: 1, rrfScore: 0.033, sourceRanks: { vector: 2, keyword: 1 },
      metadata: { chunkId: 'a', noteId: 'n', headingPath: [], blockType: 'paragraph', contentHash: 'a' },
      pageContent: 'preview', distance: 0.1, displaySimilarity: 0.9 },
  ]
  const trace = composeHybridTrace({
    query: 'q', k: 5, noteId: null, questionId: 'rag-001',
    vectorTrace: makeVectorTrace({ candidates: new Array(15).fill(0).map((_, i) => ({ rank: i + 1 })) }),
    keywordTrace: makeKeywordTrace({ candidates: new Array(8).fill(0).map((_, i) => ({ rank: i + 1 })) }),
    fusedCandidates: fused,
    fuseMs: 1,
    now: () => 1778112000000,
  })
  assert.equal(trace.retriever, 'hybrid')
  assert.equal(trace.traceId, 'rt-20260507-rag-001')
  assert.equal(trace.k, 5)
  assert.equal(trace.embedding.model, 'bge-m3')
  assert.equal(trace.timings.embedMs, 42)
  assert.equal(trace.timings.vectorSearchMs, 18)
  assert.equal(trace.timings.keywordSearchMs, 5)
  assert.equal(trace.timings.fuseMs, 1)
  assert.equal(typeof trace.timings.totalMs, 'number')
  assert.deepEqual(trace.fusion, {
    rrfC: 60, overfetch: 20,
    vectorCount: 15, keywordCount: 8, fusedUniqueCount: 1, finalK: 5,
  })
  assert.equal(trace.candidates.length, 1)
  assert.equal(trace.candidates[0].chunkId, 'a')
  assert.equal(trace.candidates[0].rrfScore, 0.033)
  assert.deepEqual(trace.candidates[0].sourceRanks, { vector: 2, keyword: 1 })
  assert.equal(typeof trace.candidates[0].preview, 'string')
})

function makeStubTable(rows, capture = {}) {
  const chain = {
    distanceType(v) { capture.distanceType = v; return chain },
    limit(v) { capture.limit = v; return chain },
    where(v) { capture.where = v; return chain },
    async toArray() { return rows },
  }
  return { search(v) { capture.searchVector = v; return chain } }
}

function makeStubEmbeddings({ vector = [0.1, 0.2], capture = {} } = {}) {
  return {
    config: { interfaceType: 'ollama', model: 'bge-m3', baseUrl: 'http://localhost:11434' },
    async embedQuery(text) { capture.calls = (capture.calls || 0) + 1; capture.lastQuery = text; return vector },
  }
}

function makeStubKeywordIndex() {
  return {
    index: { search: () => [] },
    idToRow: new Map(),
    chunkCount: 0,
    builtAtMs: 0,
  }
}

test('retrieveHybridCandidates embeds once, runs both retrievers, fuses', async () => {
  const tableCapture = {}
  const embedCapture = {}
  const result = await retrieveHybridCandidates({
    query: 'how to embed',
    k: 5,
    table: makeStubTable([], tableCapture),
    embeddings: makeStubEmbeddings({ capture: embedCapture }),
    keywordIndex: makeStubKeywordIndex(),
    now: makeNow(),
  })
  assert.equal(embedCapture.calls, 1)
  assert.equal(embedCapture.lastQuery, 'how to embed')
  assert.equal(tableCapture.limit, 20)  // overfetch
  assert.equal(result.trace.retriever, 'hybrid')
  assert.equal(result.trace.fusion.overfetch, 20)
  assert.equal(result.trace.fusion.rrfC, 60)
  assert.equal(result.trace.fusion.finalK, 5)
})

test('retrieveHybridCandidates wraps keyword path errors with context', async () => {
  await assert.rejects(
    () => retrieveHybridCandidates({
      query: 'q', k: 1,
      table: makeStubTable([]),
      embeddings: makeStubEmbeddings(),
      keywordIndex: { index: { search: () => { throw new Error('flex broken') } }, idToRow: new Map() },
      questionId: 'rag-007',
      now: makeNow(),
    }),
    /RAG keyword retrieval failed for query rag-007: .*flex broken/,
  )
})
```

- [ ] **Step 2: Run and confirm new tests fail**

Run: `node --test electron/rag/retrieval/hybridRetriever.test.js`
Expected: FAIL on `composeHybridTrace is not a function`.

- [ ] **Step 3: Implement composeHybridTrace and retrieveHybridCandidates**

Edit `electron/rag/retrieval/hybridRetriever.js`. Add imports at the top:

```js
const { retrieveVectorCandidates, buildPreview, buildTraceId } = require('./vectorRetriever')
const { retrieveKeywordCandidates } = require('./keywordRetriever')
```

Append before `module.exports`:

```js
function composeHybridTrace({
  query, k, noteId, questionId,
  vectorTrace, keywordTrace, fusedCandidates,
  fuseMs, overfetch = HYBRID_OVERFETCH, c = HYBRID_RRF_C,
  now = () => Date.now(),
}) {
  const timestamp = now()
  return {
    traceId: buildTraceId({ questionId, timestamp }),
    retriever: 'hybrid',
    query,
    k,
    noteId,
    embedding: vectorTrace.embedding,
    timings: {
      embedMs: vectorTrace.timings.embedMs,
      vectorSearchMs: vectorTrace.timings.searchMs,
      keywordSearchMs: keywordTrace.timings.searchMs,
      fuseMs,
      totalMs: vectorTrace.timings.embedMs
        + vectorTrace.timings.searchMs
        + keywordTrace.timings.totalMs
        + fuseMs,
    },
    fusion: {
      rrfC: c,
      overfetch,
      vectorCount: vectorTrace.candidates.length,
      keywordCount: keywordTrace.candidates.length,
      fusedUniqueCount: fusedCandidates.length,
      finalK: k,
    },
    candidates: fusedCandidates.map((c) => ({
      rank: c.rank,
      rrfScore: c.rrfScore,
      sourceRanks: c.sourceRanks,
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
}

async function retrieveHybridCandidates({
  query,
  k = 5,
  noteId = null,
  table,
  embeddings,
  keywordIndex,
  questionId = null,
  now = () => Date.now(),
}) {
  const queryVector = await embeddings.embedQuery(query)

  const vectorPromise = retrieveVectorCandidates({
    query, queryVector, k: HYBRID_OVERFETCH, noteId,
    table, embeddings, questionId, now,
  })

  const keywordPromise = retrieveKeywordCandidates({
    query, k: HYBRID_OVERFETCH, noteId,
    keywordIndex, questionId, now,
  }).catch((err) => {
    const tag = questionId || query.slice(0, 32)
    throw new Error(`RAG keyword retrieval failed for query ${tag}: ${err.message}`)
  })

  const [vectorResult, keywordResult] = await Promise.all([vectorPromise, keywordPromise])

  const fuseStart = now()
  const fused = rrfFuse(
    [vectorResult.candidates, keywordResult.candidates],
    { c: HYBRID_RRF_C, k },
  )
  const fuseMs = now() - fuseStart

  const trace = composeHybridTrace({
    query, k, noteId, questionId,
    vectorTrace: vectorResult.trace,
    keywordTrace: keywordResult.trace,
    fusedCandidates: fused,
    fuseMs,
    now,
  })

  return { candidates: fused, trace }
}
```

Update `module.exports`:

```js
module.exports = {
  HYBRID_OVERFETCH,
  HYBRID_RRF_C,
  rrfFuse,
  composeHybridTrace,
  retrieveHybridCandidates,
}
```

- [ ] **Step 4: Run all hybridRetriever tests**

Run: `node --test electron/rag/retrieval/hybridRetriever.test.js`
Expected: PASS (10 tests).

- [ ] **Step 5: Commit**

```bash
git add electron/rag/retrieval/hybridRetriever.js electron/rag/retrieval/hybridRetriever.test.js
git commit -m "feat: hybrid retriever orchestrator with shared trace composer"
```

---

## Task 7: RagVector builds keywordIndex on initialize, evicts on remove

**Files:**
- Modify: `electron/RagVector.js`

This is integration work. There is no unit test for `RagVector` itself (it imports `electron`); behavior is exercised through the existing electron test surface and via the eval CLI.

- [ ] **Step 1: Add the imports and constructor field**

In `electron/RagVector.js`, in the requires block near the top, add:

```js
const { buildKeywordIndex } = require('./rag/retrieval/keywordRetriever');
```

In the constructor body, add:

```js
this.keywordIndex = null;
```

- [ ] **Step 2: Build the keyword index at the end of initialize()**

In `initialize(embeddingConfig)`, just before the final `console.log("rag_vectors表初始化完成")`, insert:

```js
this.keywordIndex = await buildKeywordIndex({ table: this.table });
console.log(`rag_vectors keyword index built: ${this.keywordIndex.chunkCount} chunks`);
```

- [ ] **Step 3: Evict idToRow entries in removeDocuments**

In `removeDocuments(noteId)`, after the existing LanceDB `delete` call succeeds, add:

```js
if (this.keywordIndex) {
  for (const [chunkId, row] of this.keywordIndex.idToRow) {
    if (row && row.noteid === noteId) {
      this.keywordIndex.idToRow.delete(chunkId);
    }
  }
}
```

- [ ] **Step 4: Reset keywordIndex when the table is dropped**

In `deleteSavedRagIndex()`, after `this.table = null;`, add:

```js
this.keywordIndex = null;
```

- [ ] **Step 5: Verify nothing else broke**

Run:

```bash
npm run test:embedding
npm run test:rag-retrieval
npm run build
```

Expected: all PASS. (The new behavior is integrated but not invoked by performRAG yet — that comes in Task 8.)

- [ ] **Step 6: Commit**

```bash
git add electron/RagVector.js
git commit -m "feat: build and maintain rag keyword index in RagVector lifecycle"
```

---

## Task 8: RagVector.performRAG delegates to hybrid

**Files:**
- Modify: `electron/RagVector.js`

- [ ] **Step 1: Add the import**

In `electron/RagVector.js`, replace the `vectorRetriever` import with the hybrid one. Find the line:

```js
const { retrieveVectorCandidates } = require('./rag/retrieval/vectorRetriever');
```

Replace with:

```js
const { retrieveHybridCandidates } = require('./rag/retrieval/hybridRetriever');
```

- [ ] **Step 2: Switch performRAG to hybrid**

Replace the body of `performRAG(query, k, noteId = null)` with:

```js
async performRAG(query, k, noteId = null) {
  console.log(`执行RAG搜索，查询: "${query}", k: ${k}${noteId ? `, noteId: ${noteId}` : ''}`);
  try {
    const { candidates, trace } = await retrieveHybridCandidates({
      query,
      k,
      noteId,
      table: this.table,
      embeddings: this.embeddings,
      keywordIndex: this.keywordIndex,
    });

    this.lastRetrievalTrace = trace;

    console.log(`RAG搜索完成（hybrid，${candidates.length} 个结果）`);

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

- [ ] **Step 3: Verify build and existing tests still pass**

Run:

```bash
npm run test:embedding
npm run test:rag-retrieval
npm run build
```

Expected: all PASS.

- [ ] **Step 4: Commit**

```bash
git add electron/RagVector.js
git commit -m "refactor: route RagVector.performRAG through hybrid retrieval by default"
```

---

## Task 9: lib computeWinner and computeDeltas

**Files:**
- Modify: `scripts/rag-eval-retrieval-lib.js`
- Modify: `scripts/rag-eval-retrieval-lib.test.js`

- [ ] **Step 1: Append the failing tests**

Append to `scripts/rag-eval-retrieval-lib.test.js`:

```js
const { computeWinner, computeDeltas } = require('./rag-eval-retrieval-lib')

test('computeWinner: both unscored returns "unscored"', () => {
  assert.equal(
    computeWinner({ vector: { scored: false, hit: false }, hybrid: { scored: false, hit: false } }),
    'unscored',
  )
})

test('computeWinner: both miss returns "bothMiss"', () => {
  assert.equal(
    computeWinner({ vector: { scored: true, hit: false }, hybrid: { scored: true, hit: false } }),
    'bothMiss',
  )
})

test('computeWinner: single hit returns the hitter', () => {
  assert.equal(
    computeWinner({ vector: { scored: true, hit: false, mrr: 0 }, hybrid: { scored: true, hit: true, mrr: 1 } }),
    'hybrid',
  )
  assert.equal(
    computeWinner({ vector: { scored: true, hit: true, mrr: 0.5 }, hybrid: { scored: true, hit: false, mrr: 0 } }),
    'vector',
  )
})

test('computeWinner: both hit, MRR comparison decides', () => {
  assert.equal(
    computeWinner({ vector: { scored: true, hit: true, mrr: 0.5 }, hybrid: { scored: true, hit: true, mrr: 1 } }),
    'hybrid',
  )
})

test('computeWinner: both hit with equal MRR returns "tie"', () => {
  assert.equal(
    computeWinner({ vector: { scored: true, hit: true, mrr: 1 }, hybrid: { scored: true, hit: true, mrr: 1 } }),
    'tie',
  )
})

test('computeDeltas returns vector→hybrid arithmetic difference', () => {
  const deltas = computeDeltas({
    vector: { hitRateAtK: 0.6, recallAtK: 0.6, mrr: 0.5 },
    hybrid: { hitRateAtK: 0.78, recallAtK: 0.78, mrr: 0.65 },
  })
  assert.equal(deltas.length, 1)
  assert.equal(deltas[0].from, 'vector')
  assert.equal(deltas[0].to, 'hybrid')
  assert.ok(Math.abs(deltas[0].hitRateAtK - 0.18) < 1e-9)
  assert.ok(Math.abs(deltas[0].recallAtK - 0.18) < 1e-9)
  assert.ok(Math.abs(deltas[0].mrr - 0.15) < 1e-9)
})

test('computeDeltas returns null delta entry when either side has null metrics', () => {
  const deltas = computeDeltas({
    vector: { hitRateAtK: null, recallAtK: null, mrr: null },
    hybrid: { hitRateAtK: 0.5, recallAtK: 0.5, mrr: 0.4 },
  })
  assert.deepEqual(deltas, [null])
})

test('computeDeltas returns empty array when only one retriever ran', () => {
  assert.deepEqual(computeDeltas({ vector: { hitRateAtK: 0.5, recallAtK: 0.5, mrr: 0.4 } }), [])
})
```

- [ ] **Step 2: Run and confirm fails**

Run: `node --test scripts/rag-eval-retrieval-lib.test.js`
Expected: FAIL on `computeWinner is not a function`.

- [ ] **Step 3: Implement the two functions**

Edit `scripts/rag-eval-retrieval-lib.js`. Append before `module.exports`:

```js
function computeWinner(byRetriever) {
  const v = byRetriever.vector
  const h = byRetriever.hybrid
  if (!v || !h) return null
  if (!v.scored && !h.scored) return 'unscored'
  if (!v.hit && !h.hit) return 'bothMiss'
  if (v.hit && !h.hit) return 'vector'
  if (!v.hit && h.hit) return 'hybrid'
  if (v.mrr === h.mrr) return 'tie'
  return v.mrr > h.mrr ? 'vector' : 'hybrid'
}

function computeDeltas(byRetrieverSummary) {
  const v = byRetrieverSummary.vector
  const h = byRetrieverSummary.hybrid
  if (!v || !h) return []
  if (
    v.hitRateAtK == null || v.recallAtK == null || v.mrr == null ||
    h.hitRateAtK == null || h.recallAtK == null || h.mrr == null
  ) {
    return [null]
  }
  return [{
    from: 'vector',
    to: 'hybrid',
    hitRateAtK: h.hitRateAtK - v.hitRateAtK,
    recallAtK: h.recallAtK - v.recallAtK,
    mrr: h.mrr - v.mrr,
  }]
}
```

Update `module.exports` to include them:

```js
module.exports = {
  validateQuestion,
  validateQuestions,
  resolveConfigFromEnv,
  assertEvalProfileMatchesIndex,
  buildReport,
  formatTerminalSummary,
  computeWinner,
  computeDeltas,
}
```

- [ ] **Step 4: Run and confirm passes**

Run: `node --test scripts/rag-eval-retrieval-lib.test.js`
Expected: PASS (12 + 8 = 20 tests).

- [ ] **Step 5: Commit**

```bash
git add scripts/rag-eval-retrieval-lib.js scripts/rag-eval-retrieval-lib.test.js
git commit -m "feat: computeWinner and computeDeltas helpers for rag eval AB"
```

---

## Task 10: lib buildReport nested-by-retriever schema

**Files:**
- Modify: `scripts/rag-eval-retrieval-lib.js`
- Modify: `scripts/rag-eval-retrieval-lib.test.js`

The previous `buildReport` had a flat per-question shape. We need a nested form keyed by retriever, plus aggregate `byRetriever` / `deltas` / `wins`. Single-retriever runs degrade gracefully (no `deltas`, no `wins`).

- [ ] **Step 1: Append failing tests**

Append to `scripts/rag-eval-retrieval-lib.test.js`:

```js
test('buildReport produces nested byRetriever shape with winner per question', () => {
  const config = {
    k: 5,
    vectorStoreDirectory: '/tmp/store',
    embedding: { interfaceType: 'ollama', model: 'bge-m3', baseUrl: 'http://localhost:11434' },
    retrievers: ['vector', 'hybrid'],
    hybrid: { overfetch: 20, rrfC: 60 },
  }
  const perQuestion = [{
    id: 'rag-001',
    question: 'q?',
    byRetriever: {
      vector: {
        metrics: { scored: true, relevanceType: 'chunk', hit: true, recallAtK: 0.5, mrr: 0.5,
                   firstRelevantRank: 2, expectedCount: 2, retrievedRelevantCount: 1,
                   missingExpectedChunkIds: ['x'], missingExpectedNoteIds: [] },
        trace: { traceId: 't1', retriever: 'vector', timings: { embedMs: 10, searchMs: 5, totalMs: 16 },
                 candidates: [{ rank: 1, chunkId: 'a' }] },
      },
      hybrid: {
        metrics: { scored: true, relevanceType: 'chunk', hit: true, recallAtK: 1, mrr: 1,
                   firstRelevantRank: 1, expectedCount: 2, retrievedRelevantCount: 2,
                   missingExpectedChunkIds: [], missingExpectedNoteIds: [] },
        trace: { traceId: 't2', retriever: 'hybrid',
                 timings: { embedMs: 10, vectorSearchMs: 5, keywordSearchMs: 1, fuseMs: 1, totalMs: 17 },
                 fusion: { rrfC: 60, overfetch: 20, vectorCount: 20, keywordCount: 8, fusedUniqueCount: 26, finalK: 5 },
                 candidates: [{ rank: 1, chunkId: 'a', rrfScore: 0.033, sourceRanks: { vector: 1, keyword: 2 } }] },
      },
    },
  }]
  const summary = {
    questions: 1, scoredQuestions: 1, unscoredQuestions: 0,
    byRetriever: {
      vector: { hitRateAtK: 1, recallAtK: 0.5, mrr: 0.5, latency: { p50Ms: 16, p95Ms: 16, maxMs: 16 } },
      hybrid: { hitRateAtK: 1, recallAtK: 1, mrr: 1, latency: { p50Ms: 17, p95Ms: 17, maxMs: 17 } },
    },
    deltas: [{ from: 'vector', to: 'hybrid', hitRateAtK: 0, recallAtK: 0.5, mrr: 0.5 }],
    wins: { vector: 0, hybrid: 1, tie: 0, bothMiss: 0 },
  }

  const report = buildReport({
    generatedAt: '2026-05-07T12:00:00.000Z',
    config, perQuestion, summary,
  })

  assert.equal(report.config.retrievers.length, 2)
  assert.deepEqual(report.config.hybrid, { overfetch: 20, rrfC: 60 })
  assert.deepEqual(report.summary, summary)
  assert.equal(report.results[0].id, 'rag-001')
  assert.equal(report.results[0].winner, 'hybrid')
  assert.equal(report.results[0].byRetriever.vector.metrics.hit, true)
  assert.deepEqual(report.results[0].byRetriever.vector.metrics.missingExpectedChunkIds, ['x'])
  assert.equal(report.results[0].byRetriever.hybrid.trace.fusion.fusedUniqueCount, 26)
})

test('buildReport works for single-retriever runs (no winner, no hybrid config block)', () => {
  const config = {
    k: 5,
    vectorStoreDirectory: '/tmp/store',
    embedding: { interfaceType: 'ollama', model: 'bge-m3', baseUrl: 'http://localhost:11434' },
    retrievers: ['vector'],
  }
  const perQuestion = [{
    id: 'rag-001',
    question: 'q?',
    byRetriever: {
      vector: {
        metrics: { scored: true, hit: true, mrr: 1, recallAtK: 1, firstRelevantRank: 1,
                   relevanceType: 'chunk', expectedCount: 1, retrievedRelevantCount: 1,
                   missingExpectedChunkIds: [], missingExpectedNoteIds: [] },
        trace: { traceId: 't', retriever: 'vector', timings: { embedMs: 0, searchMs: 5, totalMs: 5 }, candidates: [] },
      },
    },
  }]
  const summary = {
    questions: 1, scoredQuestions: 1, unscoredQuestions: 0,
    byRetriever: { vector: { hitRateAtK: 1, recallAtK: 1, mrr: 1, latency: { p50Ms: 5, p95Ms: 5, maxMs: 5 } } },
    deltas: [],
    wins: null,
  }
  const report = buildReport({
    generatedAt: '2026-05-07T12:00:00.000Z',
    config, perQuestion, summary,
  })
  assert.equal(report.config.hybrid, undefined)
  assert.equal(report.results[0].winner, undefined)
})
```

- [ ] **Step 2: Run and confirm fails**

Run: `node --test scripts/rag-eval-retrieval-lib.test.js`
Expected: FAIL on report shape assertions.

- [ ] **Step 3: Replace buildReport**

Edit `scripts/rag-eval-retrieval-lib.js`. Replace the existing `buildReport` function with:

```js
function buildReport({ generatedAt, config, perQuestion, summary }) {
  const configBlock = {
    k: config.k,
    vectorStoreDirectory: config.vectorStoreDirectory,
    embedding: {
      provider: config.embedding.interfaceType,
      model: config.embedding.model,
      baseUrl: config.embedding.baseUrl,
    },
    retrievers: config.retrievers,
  }
  if (Array.isArray(config.retrievers) && config.retrievers.includes('hybrid') && config.hybrid) {
    configBlock.hybrid = { overfetch: config.hybrid.overfetch, rrfC: config.hybrid.rrfC }
  }

  const results = perQuestion.map((q) => {
    const entry = {
      id: q.id,
      question: q.question,
      byRetriever: q.byRetriever,
    }
    if (q.byRetriever.vector && q.byRetriever.hybrid) {
      entry.winner = computeWinner({
        vector: q.byRetriever.vector.metrics,
        hybrid: q.byRetriever.hybrid.metrics,
      })
    }
    return entry
  })

  return {
    generatedAt,
    config: configBlock,
    summary,
    results,
  }
}
```

- [ ] **Step 4: Run and confirm passes**

Run: `node --test scripts/rag-eval-retrieval-lib.test.js`
Expected: PASS (22 tests).

- [ ] **Step 5: Commit**

```bash
git add scripts/rag-eval-retrieval-lib.js scripts/rag-eval-retrieval-lib.test.js
git commit -m "feat: buildReport emits nested byRetriever schema with winner"
```

---

## Task 11: lib formatTerminalSummary table layout

**Files:**
- Modify: `scripts/rag-eval-retrieval-lib.js`
- Modify: `scripts/rag-eval-retrieval-lib.test.js`

- [ ] **Step 1: Append failing tests**

Append to `scripts/rag-eval-retrieval-lib.test.js`:

```js
test('formatTerminalSummary renders a vector-vs-hybrid table with delta and wins', () => {
  const summary = {
    questions: 20, scoredQuestions: 18, unscoredQuestions: 2,
    byRetriever: {
      vector: { hitRateAtK: 0.61, recallAtK: 0.62, mrr: 0.51, latency: { p50Ms: 132, p95Ms: 280 } },
      hybrid: { hitRateAtK: 0.78, recallAtK: 0.78, mrr: 0.65, latency: { p50Ms: 140, p95Ms: 290 } },
    },
    deltas: [{ from: 'vector', to: 'hybrid', hitRateAtK: 0.17, recallAtK: 0.16, mrr: 0.14 }],
    wins: { vector: 2, hybrid: 11, tie: 5, bothMiss: 2 },
  }
  const text = formatTerminalSummary(summary, 'docs/rag/eval/latest-report.json')

  assert.match(text, /^RAG Retrieval Eval \(vector vs hybrid\)$/m)
  assert.match(text, /Questions: 20.*Scored: 18.*Unscored: 2/)
  assert.match(text, /vector\s+0\.61\s+0\.62\s+0\.51\s+132ms\s+280ms/)
  assert.match(text, /hybrid\s+0\.78\s+0\.78\s+0\.65\s+140ms\s+290ms/)
  assert.match(text, /delta\s+\+0\.17\s+\+0\.16\s+\+0\.14/)
  assert.match(text, /Wins: hybrid 11, vector 2, tie 5, both-miss 2/)
  assert.match(text, /Report: docs\/rag\/eval\/latest-report\.json/)
})

test('formatTerminalSummary renders single-retriever runs without delta or wins', () => {
  const summary = {
    questions: 1, scoredQuestions: 1, unscoredQuestions: 0,
    byRetriever: {
      vector: { hitRateAtK: 1, recallAtK: 1, mrr: 1, latency: { p50Ms: 16, p95Ms: 16 } },
    },
    deltas: [],
    wins: null,
  }
  const text = formatTerminalSummary(summary, 'r.json')
  assert.match(text, /^RAG Retrieval Eval$/m)
  assert.match(text, /vector\s+1\.00\s+1\.00\s+1\.00\s+16ms\s+16ms/)
  assert.equal(text.includes('delta'), false)
  assert.equal(text.includes('Wins:'), false)
})

test('formatTerminalSummary renders n/a for null quality metrics', () => {
  const summary = {
    questions: 1, scoredQuestions: 0, unscoredQuestions: 1,
    byRetriever: {
      vector: { hitRateAtK: null, recallAtK: null, mrr: null, latency: { p50Ms: null, p95Ms: null } },
      hybrid: { hitRateAtK: null, recallAtK: null, mrr: null, latency: { p50Ms: null, p95Ms: null } },
    },
    deltas: [null],
    wins: { vector: 0, hybrid: 0, tie: 0, bothMiss: 0 },
  }
  const text = formatTerminalSummary(summary, 'r.json')
  assert.match(text, /vector\s+n\/a\s+n\/a\s+n\/a\s+n\/a\s+n\/a/)
  assert.equal(text.includes('delta'), false)
})
```

- [ ] **Step 2: Run and confirm fails**

Run: `node --test scripts/rag-eval-retrieval-lib.test.js`
Expected: FAIL on table format assertions.

- [ ] **Step 3: Replace formatTerminalSummary**

Edit `scripts/rag-eval-retrieval-lib.js`. Replace the existing `formatTerminalSummary` function and any helper formatters with:

```js
function formatNumber(value) {
  if (value == null) return 'n/a'
  return Number(value).toFixed(2)
}

function formatLatency(value) {
  if (value == null) return 'n/a'
  return `${value}ms`
}

function formatSignedNumber(value) {
  if (value == null) return 'n/a'
  const num = Number(value)
  const fixed = num.toFixed(2)
  if (num > 0) return `+${fixed}`
  return fixed
}

function padCell(value, width) {
  return String(value).padEnd(width, ' ')
}

function formatTerminalSummary(summary, reportPath) {
  const retrieverNames = Object.keys(summary.byRetriever)
  const isAB = retrieverNames.includes('vector') && retrieverNames.includes('hybrid')
  const lines = []
  lines.push(isAB ? 'RAG Retrieval Eval (vector vs hybrid)' : 'RAG Retrieval Eval')
  lines.push(`Questions: ${summary.questions}  Scored: ${summary.scoredQuestions}  Unscored: ${summary.unscoredQuestions}`)
  lines.push('')

  const labelWidth = Math.max('delta'.length, ...retrieverNames.map((n) => n.length)) + 1

  const header = padCell('', labelWidth)
    + padCell('Hit@5', 8)
    + padCell('Recall@5', 10)
    + padCell('MRR', 7)
    + padCell('p50', 9)
    + padCell('p95', 9)
  lines.push(header)

  for (const name of retrieverNames) {
    const m = summary.byRetriever[name]
    lines.push(
      padCell(name, labelWidth)
      + padCell(formatNumber(m.hitRateAtK), 8)
      + padCell(formatNumber(m.recallAtK), 10)
      + padCell(formatNumber(m.mrr), 7)
      + padCell(formatLatency(m.latency.p50Ms), 9)
      + padCell(formatLatency(m.latency.p95Ms), 9),
    )
  }

  if (isAB && summary.deltas && summary.deltas[0]) {
    const d = summary.deltas[0]
    lines.push(
      padCell('delta', labelWidth)
      + padCell(formatSignedNumber(d.hitRateAtK), 8)
      + padCell(formatSignedNumber(d.recallAtK), 10)
      + padCell(formatSignedNumber(d.mrr), 7),
    )
  }

  if (summary.wins) {
    lines.push(`Wins: hybrid ${summary.wins.hybrid}, vector ${summary.wins.vector}, tie ${summary.wins.tie}, both-miss ${summary.wins.bothMiss}`)
  }

  lines.push(`Report: ${reportPath}`)
  return lines.join('\n')
}
```

- [ ] **Step 4: Run all lib tests**

Run: `node --test scripts/rag-eval-retrieval-lib.test.js`
Expected: PASS (25 tests).

- [ ] **Step 5: Commit**

```bash
git add scripts/rag-eval-retrieval-lib.js scripts/rag-eval-retrieval-lib.test.js
git commit -m "feat: terminal summary table with delta row and wins"
```

---

## Task 12: CLI runs both retrievers with shared embedding

**Files:**
- Modify: `scripts/rag-eval-retrieval.js`
- Modify: `scripts/rag-eval-retrieval-lib.js` (extend `resolveConfigFromEnv` to surface retriever list and hybrid params)

- [ ] **Step 1: Extend resolveConfigFromEnv to surface retrievers and hybrid params**

Edit `scripts/rag-eval-retrieval-lib.js`. Replace the `resolveConfigFromEnv` function with:

```js
function resolveConfigFromEnv(env = process.env) {
  const vectorStoreDirectory = env.AIDOC_RAG_VECTOR_STORE
  if (!vectorStoreDirectory) {
    throw new Error(
      'AIDOC_RAG_VECTOR_STORE is required for real retrieval eval.\n' +
      'Example:\n' +
      '  AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" npm run eval:rag:retrieval'
    )
  }

  const retrievers = (env.AIDOC_RAG_EVAL_RETRIEVERS || 'vector,hybrid')
    .split(',').map((s) => s.trim()).filter(Boolean)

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
    retrievers,
    hybrid: { overfetch: 20, rrfC: 60 },
  }
}
```

- [ ] **Step 2: Add a regression test for the new fields**

Append to `scripts/rag-eval-retrieval-lib.test.js`:

```js
test('resolveConfigFromEnv exposes retrievers and hybrid params with defaults', () => {
  const cfg = resolveConfigFromEnv({ AIDOC_RAG_VECTOR_STORE: '/x' })
  assert.deepEqual(cfg.retrievers, ['vector', 'hybrid'])
  assert.deepEqual(cfg.hybrid, { overfetch: 20, rrfC: 60 })
})

test('resolveConfigFromEnv honors AIDOC_RAG_EVAL_RETRIEVERS', () => {
  const cfg = resolveConfigFromEnv({ AIDOC_RAG_VECTOR_STORE: '/x', AIDOC_RAG_EVAL_RETRIEVERS: 'vector' })
  assert.deepEqual(cfg.retrievers, ['vector'])
})
```

Run:

```bash
node --test scripts/rag-eval-retrieval-lib.test.js
```

Expected: PASS (27 tests).

- [ ] **Step 3: Rewrite scripts/rag-eval-retrieval.js to run both retrievers**

Replace the entire content of `scripts/rag-eval-retrieval.js` with:

```js
#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')

const lancedb = require('@lancedb/lancedb')

const { createOllamaEmbeddings } = require('../electron/embedding/ollamaEmbeddings')
const { RAG_TABLE_NAME } = require('../electron/embedding/ragVectorIndex')
const { retrieveVectorCandidates } = require('../electron/rag/retrieval/vectorRetriever')
const {
  buildKeywordIndex,
  retrieveKeywordCandidates,
} = require('../electron/rag/retrieval/keywordRetriever')
const {
  HYBRID_OVERFETCH,
  HYBRID_RRF_C,
  rrfFuse,
  composeHybridTrace,
} = require('../electron/rag/retrieval/hybridRetriever')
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
  computeDeltas,
  computeWinner,
} = require('./rag-eval-retrieval-lib')

function readQuestions(questionsPath) {
  const absolute = path.isAbsolute(questionsPath) ? questionsPath : path.join(process.cwd(), questionsPath)
  return JSON.parse(fs.readFileSync(absolute, 'utf8'))
}

function ensureReportDir(reportPath) {
  const absolute = path.isAbsolute(reportPath) ? reportPath : path.join(process.cwd(), reportPath)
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

  const wantHybrid = config.retrievers.includes('hybrid')
  const wantVector = config.retrievers.includes('vector')

  const keywordIndex = wantHybrid ? await buildKeywordIndex({ table }) : null

  const perQuestion = []
  const latenciesByRetriever = { vector: [], hybrid: [] }

  for (const question of questions) {
    const queryVector = await embeddings.embedQuery(question.question)

    let vectorOverfetch = null
    let keywordOverfetch = null

    try {
      vectorOverfetch = await retrieveVectorCandidates({
        query: question.question, queryVector,
        k: HYBRID_OVERFETCH, noteId: null,
        table, embeddings, questionId: question.id,
      })
    } catch (error) {
      throw new Error(`RAG retrieval eval could not run vector path for ${question.id}: ${error.message}`)
    }

    if (wantHybrid) {
      try {
        keywordOverfetch = await retrieveKeywordCandidates({
          query: question.question, k: HYBRID_OVERFETCH,
          keywordIndex, questionId: question.id,
        })
      } catch (error) {
        throw new Error(`RAG keyword retrieval failed for query ${question.id}: ${error.message}`)
      }
    }

    const byRetriever = {}

    if (wantVector) {
      const topK = vectorOverfetch.candidates.slice(0, config.k)
      const traceTopK = {
        ...vectorOverfetch.trace,
        candidates: vectorOverfetch.trace.candidates.slice(0, config.k),
      }
      byRetriever.vector = {
        metrics: computeQuestionMetrics({ question, candidates: topK, k: config.k }),
        trace: traceTopK,
      }
      latenciesByRetriever.vector.push(traceTopK.timings.totalMs)
    }

    if (wantHybrid) {
      const fuseStart = Date.now()
      const fused = rrfFuse(
        [vectorOverfetch.candidates, keywordOverfetch.candidates],
        { c: HYBRID_RRF_C, k: config.k },
      )
      const fuseMs = Date.now() - fuseStart
      const trace = composeHybridTrace({
        query: question.question, k: config.k, noteId: null,
        questionId: question.id,
        vectorTrace: vectorOverfetch.trace,
        keywordTrace: keywordOverfetch.trace,
        fusedCandidates: fused,
        fuseMs,
      })
      byRetriever.hybrid = {
        metrics: computeQuestionMetrics({ question, candidates: fused, k: config.k }),
        trace,
      }
      latenciesByRetriever.hybrid.push(trace.timings.totalMs)
    }

    perQuestion.push({ id: question.id, question: question.question, byRetriever })
  }

  const summaryByRetriever = {}
  for (const name of config.retrievers) {
    const metrics = perQuestion
      .map((q) => q.byRetriever[name]?.metrics)
      .filter(Boolean)
    summaryByRetriever[name] = aggregateMetrics({
      perQuestion: metrics,
      latencies: latenciesByRetriever[name],
    })
  }

  const wins = wantVector && wantHybrid
    ? perQuestion.reduce((acc, q) => {
        const w = computeWinner({
          vector: q.byRetriever.vector?.metrics,
          hybrid: q.byRetriever.hybrid?.metrics,
        })
        if (w === 'unscored') return acc
        if (w === 'tie') acc.tie += 1
        else if (w === 'bothMiss') acc.bothMiss += 1
        else if (w === 'vector') acc.vector += 1
        else if (w === 'hybrid') acc.hybrid += 1
        return acc
      }, { vector: 0, hybrid: 0, tie: 0, bothMiss: 0 })
    : null

  const summary = {
    questions: questions.length,
    scoredQuestions: summaryByRetriever[config.retrievers[0]].scoredQuestions,
    unscoredQuestions: summaryByRetriever[config.retrievers[0]].unscoredQuestions,
    byRetriever: summaryByRetriever,
    deltas: computeDeltas(summaryByRetriever),
    wins,
  }

  const generatedAt = new Date().toISOString()
  const report = buildReport({ generatedAt, config, perQuestion, summary })

  writeReport(config.reportPath, report)
  console.log(formatTerminalSummary(summary, config.reportPath))
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
```

- [ ] **Step 4: Smoke-check the CLI fails fast on missing env**

Run:

```bash
node scripts/rag-eval-retrieval.js
```

Expected: non-zero exit with the `AIDOC_RAG_VECTOR_STORE is required` message. (No code path inside the loop is exercised.)

- [ ] **Step 5: Commit**

```bash
git add scripts/rag-eval-retrieval.js scripts/rag-eval-retrieval-lib.js scripts/rag-eval-retrieval-lib.test.js
git commit -m "feat: rag eval CLI runs vector and hybrid AB with shared embedding"
```

---

## Task 13: Final verification

**Files:** none

- [ ] **Step 1: Run the full automated test surface**

```bash
npm run test:embedding
npm run test:rag
npm run test:ai-generation
npm run test:rag-retrieval
npm run eval:rag:baseline
npm run build
```

All commands MUST pass. If `test:rag-retrieval` fails, debug before proceeding.

- [ ] **Step 2: CLI fast-fail behavior**

```bash
node scripts/rag-eval-retrieval.js
```

Expected: non-zero exit, message starts with `AIDOC_RAG_VECTOR_STORE is required`.

- [ ] **Step 3: Manual real-data smoke (optional, requires Ollama + indexed notes)**

If Ollama is running and the local app has indexed at least one note:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
  npm run eval:rag:retrieval
```

Expected:

- Terminal prints the `RAG Retrieval Eval (vector vs hybrid)` table with both retriever rows.
- `delta` row appears with signed numbers (or `n/a` if all questions are unscored — fixture currently has 1 unscored question).
- `Wins:` line appears.
- `docs/rag/eval/latest-report.json` written; contents nest by `byRetriever` and include `summary.byRetriever`, `summary.deltas`, `summary.wins`.

If the eval embedding model does not match the index profile, expect a profile-mismatch error before the loop runs (regression test for the existing gate).

- [ ] **Step 4: Single-retriever mode smoke (optional)**

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
  AIDOC_RAG_EVAL_RETRIEVERS=vector \
  npm run eval:rag:retrieval
```

Expected: terminal prints the `RAG Retrieval Eval` (no `vs hybrid` suffix), only the `vector` row, no `delta`, no `Wins:`. Report has `config.retrievers: ['vector']` and no `config.hybrid`.

- [ ] **Step 5: Sanity scan**

```bash
grep -n "retrieveVectorCandidates" electron/RagVector.js
grep -n "tokenize: 'strict'" electron/rag/retrieval
```

Expected:

- The first `grep` finds zero matches in `electron/RagVector.js` (only hybrid path is used now). The function is still imported by `hybridRetriever.js` and the CLI — that's correct.
- The second `grep` finds zero matches anywhere (we use a custom tokenize function).

- [ ] **Step 6: Final commit if anything was tidied**

If steps 1-5 produced no diffs, skip. Otherwise:

```bash
git add -p
git commit -m "chore: address final verification follow-ups"
```

---

## Success Criteria Checklist

- [ ] `bigramTokenizer.tokenize` covers ASCII alnum + `_` + `-`, CJK basic + Ext A + Compat, with hiragana/katakana acting as separators.
- [ ] `keywordRetriever.buildKeywordIndex` builds a session-scoped FlexSearch index with `idToRow` map and propagates table errors.
- [ ] `keywordRetriever.retrieveKeywordCandidates` returns candidates with `distance: null`, `displaySimilarity: null`, applies `noteId` post-filter, records `staleIds` in trace.
- [ ] `hybridRetriever.rrfFuse` computes RRF with `c=60`, sums scores on overlap, tie-breaks by smaller known distance, exports `HYBRID_OVERFETCH=20`.
- [ ] `hybridRetriever.composeHybridTrace` produces the canonical hybrid trace shape used by both runtime and CLI.
- [ ] `hybridRetriever.retrieveHybridCandidates` embeds once, runs both retrievers in parallel at `HYBRID_OVERFETCH`, fuses to top-k, wraps keyword path errors with context.
- [ ] `vectorRetriever.retrieveVectorCandidates` accepts an injected `queryVector` (skips embedding, sets `embedMs: 0`) and emits `retriever: 'vector'` in trace.
- [ ] `RagVector.initialize()` builds `this.keywordIndex` after table validation and fails-fast if it can't.
- [ ] `RagVector.removeDocuments(noteId)` evicts matching `idToRow` entries.
- [ ] `RagVector.deleteSavedRagIndex()` resets `this.keywordIndex = null`.
- [ ] `RagVector.performRAG()` defaults to hybrid; renderer-facing `[doc, distance]` tuple contract preserved.
- [ ] `lib.computeWinner` returns `'unscored' | 'bothMiss' | 'tie' | 'vector' | 'hybrid'`.
- [ ] `lib.computeDeltas` returns vector→hybrid signed deltas (or `[null]` / `[]` per spec).
- [ ] `lib.buildReport` emits nested `byRetriever`, per-question `winner`, `config.retrievers`, `config.hybrid` (when applicable).
- [ ] `lib.formatTerminalSummary` renders an aligned table with delta row and wins line for A/B; degrades to single-line block for one retriever; renders `n/a` for null metrics.
- [ ] `scripts/rag-eval-retrieval.js` shares `queryVector` and the overfetched LanceDB candidates across vector + hybrid metrics, writes nested report, prints the comparison table.
- [ ] `AIDOC_RAG_EVAL_RETRIEVERS=vector` (or `=hybrid`) runs a single retriever and degrades the report and terminal accordingly.
- [ ] `npm run test:embedding`, `npm run test:rag`, `npm run test:ai-generation`, `npm run test:rag-retrieval`, `npm run eval:rag:baseline`, `npm run build` all pass.
- [ ] No new runtime dependencies added.
- [ ] Generated `docs/rag/eval/latest-report.json` remains git-ignored.
