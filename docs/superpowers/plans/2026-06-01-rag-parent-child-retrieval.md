# RAG Parent-Child Retrieval Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add same-section neighbor context expansion after rerank so small chunks stay precise for retrieval while expanded evidence gives the LLM enough local context to answer fully.

**Architecture:** Add a pure `contextExpander` module that takes reranked candidates and an injected note-chunk loader, expands each hit with same-`headingPath` neighbor chunks, and returns `{ candidates, expansionTrace }`. Production `RagVector.performRAG()` and the eval CLI both call this same expander after rerank/multi-query, using a new filtered LanceDB note-row reader so expansion does not scan the whole vector table.

**Tech Stack:** Node.js `node:test`, CommonJS Electron main-process modules, LanceDB table query chains, existing RAG retrieval/eval utilities.

---

## File Structure

| File | Responsibility |
|---|---|
| `electron/rag/chunkCache.js` | Add `readRowsForNoteFiltered(table, noteId)`, a hot-path safe LanceDB query helper using `where(noteid = "...")` and `assertSafeNoteId`. Keep existing `readRowsForNote` for indexing cache logic. |
| `electron/rag/chunkCache.test.js` | Verify filtered helper uses DB-side `where`, does not call `limit(rowCount)`, and rejects unsafe note IDs. |
| `electron/rag/retrieval/contextExpander.js` | New pure expansion module: same-section neighbor lookup, heading-prefix stripping, overlap dedupe, token budget, disabled path, and trace return contract. |
| `electron/rag/retrieval/contextExpander.test.js` | Unit coverage for section boundaries, heading dedupe, overlap, budget, disable, failure trace, and per-note memoization. |
| `electron/RagVector.js` | Call `expandCandidates` after `retrieveHybridCandidates` / `retrieveMultiQuery`, wire `readRowsForNoteFiltered`, and attach `lastRetrievalTrace.expansion`. |
| `scripts/rag-eval-retrieval-lib.js` | Add expand retriever names, category `I`, preferred delta order, and an A4 expectation for `PointCov` on cross-chunk questions. |
| `scripts/rag-eval-retrieval-lib.test.js` | Update defaults/order/category tests and add A4 expectation coverage. |
| `scripts/rag-eval-summary-md.js` | Render category `I` in the category matrix. |
| `scripts/rag-eval-retrieval.js` | Add `*+expand` eval variants by calling the same `expandCandidates` after reranked candidates are available. |
| `docs/rag/eval/baseline-questions.json` | Add 2 cross-chunk category `I` fixture questions for the same seed note. |
| `docs/rag/eval/AUTHORING.md` | Document category `I`, expand variants, and the seed-note materialization requirement. |

---

## Task 1: Add Filtered Note-Row Loading

**Files:**
- Modify: `electron/rag/chunkCache.js`
- Modify: `electron/rag/chunkCache.test.js`

- [ ] **Step 1: Write failing tests for filtered note-row loading**

Append these tests to `electron/rag/chunkCache.test.js`:

```js
test('readRowsForNoteFiltered uses DB-side where and no full-table limit', async () => {
  const calls = []
  const rows = [
    { noteid: 'note-1', chunkid: 'a' },
    { noteid: 'note-1', chunkid: 'b' },
  ]
  const chain = {
    where(expr) {
      calls.push(['where', expr])
      return chain
    },
    limit(value) {
      calls.push(['limit', value])
      return chain
    },
    async toArray() {
      calls.push(['toArray'])
      return rows
    },
  }
  const table = {
    query() {
      calls.push(['query'])
      return chain
    },
    async countRows() {
      calls.push(['countRows'])
      return 999
    },
  }

  const { readRowsForNoteFiltered } = require('./chunkCache')
  const result = await readRowsForNoteFiltered(table, 'note-1')

  assert.deepEqual(result, rows)
  assert.deepEqual(calls, [
    ['query'],
    ['where', 'noteid = "note-1"'],
    ['toArray'],
  ])
})

test('readRowsForNoteFiltered rejects unsafe noteId before querying', async () => {
  const { readRowsForNoteFiltered } = require('./chunkCache')
  const table = {
    query() {
      throw new Error('query should not run')
    },
  }

  await assert.rejects(
    () => readRowsForNoteFiltered(table, 'bad"id'),
    /unsupported characters/,
  )
})
```

- [ ] **Step 2: Run tests and verify they fail**

Run:

```bash
npm run test:rag-retrieval -- electron/rag/chunkCache.test.js
```

Expected: FAIL with `readRowsForNoteFiltered is not a function`.

- [ ] **Step 3: Implement `readRowsForNoteFiltered`**

Replace the top of `electron/rag/chunkCache.js` with:

```js
const { assertSafeNoteId } = require('./retrieval/vectorRetriever')

async function readRowsForNote(table, noteId) {
  const rowCount = await table.countRows()
  if (rowCount === 0) {
    return []
  }

  if (typeof table.query === 'function') {
    const rows = await table.query().limit(rowCount).toArray()
    return rows.filter((row) => row.noteid === noteId)
  }

  if (typeof table.toArray === 'function') {
    const rows = await table.toArray()
    return rows.filter((row) => row.noteid === noteId)
  }

  return []
}

async function readRowsForNoteFiltered(table, noteId) {
  assertSafeNoteId(noteId)
  if (!noteId) return []

  if (!table || typeof table.query !== 'function') {
    throw new Error('readRowsForNoteFiltered requires a LanceDB table with query()')
  }

  const chain = table.query()
  if (!chain || typeof chain.where !== 'function' || typeof chain.toArray !== 'function') {
    throw new Error('readRowsForNoteFiltered requires query().where().toArray()')
  }

  return chain.where(`noteid = "${noteId}"`).toArray()
}
```

Update the export block at the bottom of `electron/rag/chunkCache.js`:

```js
module.exports = {
  buildStaleChunkDeleteWhere,
  readRowsForNote,
  readRowsForNoteFiltered,
  splitCachedDocuments,
}
```

- [ ] **Step 4: Run tests and verify they pass**

Run:

```bash
node --test electron/rag/chunkCache.test.js
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add electron/rag/chunkCache.js electron/rag/chunkCache.test.js
git commit -m "feat(rag): add filtered note chunk loader"
```

---

## Task 2: Build Context Expander Core

**Files:**
- Create: `electron/rag/retrieval/contextExpander.js`
- Create: `electron/rag/retrieval/contextExpander.test.js`

- [ ] **Step 1: Create failing expander tests**

Create `electron/rag/retrieval/contextExpander.test.js` with:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  MIN_OVERLAP_CHARS,
  dedupeOverlap,
  expandCandidates,
  headingPathEqual,
  renderHeadingContext,
  stripHeadingPrefix,
} = require('./contextExpander')

function row({
  noteId = 'note-1',
  chunkIndex,
  chunkId = `c${chunkIndex}`,
  headingPath = ['Section'],
  text,
}) {
  const heading = renderHeadingContext(headingPath)
  return {
    noteId,
    chunkIndex,
    chunkId,
    headingPath,
    text: text ?? `${heading}\n\nbody ${chunkIndex}`,
  }
}

function candidate({
  noteId = 'note-1',
  chunkIndex,
  chunkId = `c${chunkIndex}`,
  headingPath = ['Section'],
  pageContent,
}) {
  const heading = renderHeadingContext(headingPath)
  return {
    rank: 1,
    distance: 0.1,
    displaySimilarity: 0.9,
    pageContent: pageContent ?? `${heading}\n\nbody ${chunkIndex}`,
    metadata: {
      noteId,
      chunkId,
      chunkIndex,
      headingPath,
      blockType: 'paragraph',
      contentHash: chunkId,
    },
  }
}

test('renderHeadingContext matches chunk heading format', () => {
  assert.equal(renderHeadingContext(['Top', '', 'Deep']), '# Top\n### Deep')
})

test('headingPathEqual compares normalized string values', () => {
  assert.equal(headingPathEqual(['A', 2], ['A', '2']), true)
  assert.equal(headingPathEqual(['A'], ['A', 'B']), false)
})

test('stripHeadingPrefix removes only the repeated heading prefix', () => {
  assert.equal(stripHeadingPrefix('# A\n## B\n\nbody', ['A', 'B']), 'body')
  assert.equal(stripHeadingPrefix('body without heading', ['A']), 'body without heading')
})

test('dedupeOverlap trims only sufficiently long suffix-prefix overlap', () => {
  const overlap = 'x'.repeat(MIN_OVERLAP_CHARS)
  const result = dedupeOverlap([`alpha ${overlap}`, `${overlap} beta`])
  assert.deepEqual(result, [`alpha ${overlap}`, ' beta'])

  const short = 'abc'
  assert.deepEqual(dedupeOverlap([`left ${short}`, `${short} right`]), [`left ${short}`, `${short} right`])
})

test('expandCandidates fills same-section neighbors in chunk order', async () => {
  const rows = [
    row({ chunkIndex: 0, text: '# Section\n\nleft body' }),
    row({ chunkIndex: 1, text: '# Section\n\nhit body' }),
    row({ chunkIndex: 2, text: '# Section\n\nright body' }),
  ]
  const hit = candidate({ chunkIndex: 1, pageContent: '# Section\n\nhit body' })

  const { candidates, expansionTrace } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: { windowN: 1, maxExpandedTokens: 1200 },
    env: {},
  })

  assert.equal(candidates.length, 1)
  assert.equal(candidates[0], hit)
  assert.equal(candidates[0].pageContent, '# Section\n\nleft body\n\nhit body\n\nright body')
  assert.deepEqual(candidates[0].metadata.neighborChunkIds, ['c0', 'c2'])
  assert.equal(candidates[0].metadata.expandedFrom, 'c1')
  assert.equal(expansionTrace.enabled, true)
  assert.deepEqual(expansionTrace.perHit[0].neighborChunkIds, ['c0', 'c2'])
  assert.equal(expansionTrace.perHit[0].expandFailed, false)
})

test('expandCandidates stops at section boundaries', async () => {
  const rows = [
    row({ chunkIndex: 0, headingPath: ['Other'], text: '# Other\n\nother body' }),
    row({ chunkIndex: 1, headingPath: ['Section'], text: '# Section\n\nhit body' }),
    row({ chunkIndex: 2, headingPath: ['Other'], text: '# Other\n\nother body 2' }),
  ]
  const hit = candidate({ chunkIndex: 1, headingPath: ['Section'], pageContent: '# Section\n\nhit body' })

  const { candidates } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: { windowN: 1 },
    env: {},
  })

  assert.equal(candidates[0].pageContent, '# Section\n\nhit body')
  assert.deepEqual(candidates[0].metadata.neighborChunkIds, [])
})

test('expandCandidates keeps one heading prefix after merging three chunks', async () => {
  const rows = [
    row({ chunkIndex: 0, text: '# Section\n\nleft' }),
    row({ chunkIndex: 1, text: '# Section\n\nhit' }),
    row({ chunkIndex: 2, text: '# Section\n\nright' }),
  ]
  const hit = candidate({ chunkIndex: 1, pageContent: '# Section\n\nhit' })

  const { candidates } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: { windowN: 1 },
    env: {},
  })

  assert.equal((candidates[0].pageContent.match(/# Section/g) || []).length, 1)
})

test('expandCandidates trims overlap between adjacent bodies', async () => {
  const overlap = 'shared overlap text that is definitely long enough'
  const rows = [
    row({ chunkIndex: 0, text: `# Section\n\nleft ${overlap}` }),
    row({ chunkIndex: 1, text: `# Section\n\n${overlap} hit` }),
  ]
  const hit = candidate({ chunkIndex: 1, pageContent: `# Section\n\n${overlap} hit` })

  const { candidates } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: { windowN: 1 },
    env: {},
  })

  assert.equal(candidates[0].pageContent, `# Section\n\nleft ${overlap}\n\n hit`)
})

test('expandCandidates respects maxExpandedTokens while preserving hit body', async () => {
  const longLeft = 'L'.repeat(1200)
  const hitBody = 'hit'
  const rightBody = 'right'
  const rows = [
    row({ chunkIndex: 0, text: `# Section\n\n${longLeft}` }),
    row({ chunkIndex: 1, text: `# Section\n\n${hitBody}` }),
    row({ chunkIndex: 2, text: `# Section\n\n${rightBody}` }),
  ]
  const hit = candidate({ chunkIndex: 1, pageContent: `# Section\n\n${hitBody}` })

  const { candidates, expansionTrace } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: { windowN: 1, maxExpandedTokens: 2 },
    env: {},
  })

  assert.equal(candidates[0].pageContent.includes(hitBody), true)
  assert.equal(candidates[0].pageContent.includes(longLeft), false)
  assert.equal(candidates[0].pageContent.includes(rightBody), false)
  assert.equal(candidates[0].metadata.expansionTruncated, true)
  assert.equal(expansionTrace.perHit[0].truncated, true)
})

test('expandCandidates returns original candidates when disabled by option or env', async () => {
  const hit = candidate({ chunkIndex: 0 })
  const byOption = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => { throw new Error('should not load') },
    options: { expandContext: false },
    env: {},
  })
  assert.equal(byOption.candidates[0], hit)
  assert.equal(byOption.expansionTrace.enabled, false)

  const byEnv = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => { throw new Error('should not load') },
    options: {},
    env: { RAG_CONTEXT_EXPANSION_DISABLE: '1' },
  })
  assert.equal(byEnv.expansionTrace.enabled, false)
})

test('expandCandidates memoizes loadNoteChunks per note', async () => {
  const calls = []
  const rowsByNote = {
    a: [row({ noteId: 'a', chunkIndex: 0 }), row({ noteId: 'a', chunkIndex: 1 })],
    b: [row({ noteId: 'b', chunkIndex: 0 })],
  }
  const hits = [
    candidate({ noteId: 'a', chunkIndex: 0 }),
    candidate({ noteId: 'a', chunkIndex: 1 }),
    candidate({ noteId: 'b', chunkIndex: 0 }),
  ]

  await expandCandidates({
    candidates: hits,
    loadNoteChunks: async (noteId) => {
      calls.push(noteId)
      return rowsByNote[noteId]
    },
    options: { windowN: 1 },
    env: {},
  })

  assert.deepEqual(calls, ['a', 'b'])
})

test('expandCandidates records expandFailed and leaves hit unchanged on loader failure', async () => {
  const hit = candidate({ chunkIndex: 0, pageContent: '# Section\n\noriginal' })

  const { candidates, expansionTrace } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => { throw new Error('db unavailable') },
    options: { windowN: 1 },
    env: {},
  })

  assert.equal(candidates[0].pageContent, '# Section\n\noriginal')
  assert.equal(expansionTrace.perHit[0].expandFailed, true)
  assert.match(expansionTrace.perHit[0].error, /db unavailable/)
})
```

- [ ] **Step 2: Run tests and verify they fail**

Run:

```bash
node --test electron/rag/retrieval/contextExpander.test.js
```

Expected: FAIL with `Cannot find module './contextExpander'`.

- [ ] **Step 3: Implement `contextExpander.js`**

Create `electron/rag/retrieval/contextExpander.js`:

```js
const DEFAULT_WINDOW_N = 1
const DEFAULT_MAX_EXPANDED_TOKENS = 1200
const DEFAULT_OVERLAP_TOKENS = 60
const MIN_OVERLAP_CHARS = 24

function estimateTokens(text) {
  if (!text) return 0
  return Math.ceil(String(text).length / 4)
}

function headingPrefix(level) {
  return '#'.repeat(Math.max(1, Math.min(Number(level) || 1, 6)))
}

function normalizeHeadingPath(value) {
  if (value == null) return []
  if (Array.isArray(value)) return value.filter(Boolean).map(String)
  if (typeof value[Symbol.iterator] !== 'function') return []
  return Array.from(value).filter(Boolean).map(String)
}

function renderHeadingContext(headingPath) {
  return normalizeHeadingPath(headingPath)
    .map((heading, index) => (heading ? `${headingPrefix(index + 1)} ${heading}` : null))
    .filter(Boolean)
    .join('\n')
}

function stripHeadingPrefix(text, headingPath) {
  const value = String(text || '')
  const prefix = renderHeadingContext(headingPath)
  if (!prefix) return value.trim()
  const fullPrefix = `${prefix}\n\n`
  if (value.startsWith(fullPrefix)) return value.slice(fullPrefix.length).trim()
  return value.trim()
}

function headingPathEqual(a, b) {
  const aa = normalizeHeadingPath(a)
  const bb = normalizeHeadingPath(b)
  if (aa.length !== bb.length) return false
  return aa.every((value, index) => value === bb[index])
}

function longestSuffixPrefixOverlap(left, right, maxOverlapChars) {
  const a = String(left || '')
  const b = String(right || '')
  const max = Math.min(a.length, b.length, maxOverlapChars)
  for (let len = max; len >= MIN_OVERLAP_CHARS; len -= 1) {
    if (a.slice(a.length - len) === b.slice(0, len)) return len
  }
  return 0
}

function dedupeOverlap(bodies, { overlapTokens = DEFAULT_OVERLAP_TOKENS } = {}) {
  const maxOverlapChars = Math.max(MIN_OVERLAP_CHARS, overlapTokens * 4)
  const out = []
  for (const body of bodies) {
    const current = String(body || '')
    if (out.length === 0) {
      out.push(current)
      continue
    }
    const prev = out[out.length - 1]
    const overlap = longestSuffixPrefixOverlap(prev, current, maxOverlapChars)
    out.push(overlap > 0 ? current.slice(overlap) : current)
  }
  return out
}

function applyTokenBudget(bodies, hitIndex, maxExpandedTokens) {
  const maxTokens = Math.max(1, Number(maxExpandedTokens) || DEFAULT_MAX_EXPANDED_TOKENS)
  const kept = new Set([hitIndex])
  let total = estimateTokens(bodies[hitIndex])
  let truncated = bodies.length > 1 && total > maxTokens

  if (total <= maxTokens) {
    for (let distance = 1; distance < bodies.length; distance += 1) {
      const left = hitIndex - distance
      const right = hitIndex + distance
      let addedThisRound = false

      if (left >= 0) {
        const tokens = estimateTokens(bodies[left])
        if (total + tokens <= maxTokens) {
          kept.add(left)
          total += tokens
          addedThisRound = true
        } else {
          truncated = true
        }
      }

      if (right < bodies.length) {
        const tokens = estimateTokens(bodies[right])
        if (total + tokens <= maxTokens) {
          kept.add(right)
          total += tokens
          addedThisRound = true
        } else {
          truncated = true
        }
      }

      if (!addedThisRound && left < 0 && right >= bodies.length) break
    }
  }

  const keptIndexes = [...kept].sort((a, b) => a - b)
  return {
    body: keptIndexes.map((index) => bodies[index]).filter(Boolean).join('\n\n'),
    keptIndexes,
    tokenEstimate: estimateTokens(keptIndexes.map((index) => bodies[index]).join('\n\n')),
    truncated: truncated || keptIndexes.length < bodies.length,
  }
}

function makeTrace({ enabled, windowN, maxExpandedTokens }) {
  return {
    enabled,
    windowN,
    maxExpandedTokens,
    perHit: [],
  }
}

function makePerHit({ hit, neighborChunkIds = [], mergedTokenEstimate = null, truncated = false, expandFailed = false, error = null }) {
  const item = {
    chunkId: hit?.metadata?.chunkId ?? null,
    neighborChunkIds,
    mergedTokenEstimate,
    truncated,
    expandFailed,
  }
  if (error) item.error = error
  return item
}

function normalizeRows(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => ({
      noteId: row.noteId ?? row.noteid ?? '',
      chunkIndex: Number(row.chunkIndex ?? row.chunkindex),
      chunkId: String(row.chunkId ?? row.chunkid ?? ''),
      headingPath: normalizeHeadingPath(row.headingPath ?? row.headingpath),
      text: String(row.text ?? row.pageContent ?? ''),
    }))
    .filter((row) => Number.isFinite(row.chunkIndex) && row.chunkId && row.text)
    .sort((a, b) => a.chunkIndex - b.chunkIndex)
}

function getCandidateHitRow(hit, rowsByIndex) {
  const idx = Number(hit?.metadata?.chunkIndex)
  if (!Number.isFinite(idx)) return null
  return rowsByIndex.get(idx) || null
}

async function expandCandidates({
  candidates,
  loadNoteChunks,
  options = {},
  env = process.env,
}) {
  const list = Array.isArray(candidates) ? candidates : []
  const windowN = Math.max(0, Number(options.windowN ?? DEFAULT_WINDOW_N) || 0)
  const maxExpandedTokens = Math.max(1, Number(options.maxExpandedTokens ?? DEFAULT_MAX_EXPANDED_TOKENS) || DEFAULT_MAX_EXPANDED_TOKENS)
  const disabled = options.expandContext === false || env?.RAG_CONTEXT_EXPANSION_DISABLE === '1'
  const expansionTrace = makeTrace({ enabled: !disabled, windowN, maxExpandedTokens })

  if (disabled || list.length === 0) {
    return { candidates: list, expansionTrace }
  }
  if (typeof loadNoteChunks !== 'function') {
    throw new Error('expandCandidates requires loadNoteChunks(noteId)')
  }

  const noteCache = new Map()

  for (const hit of list) {
    const noteId = hit?.metadata?.noteId
    try {
      if (!noteId) {
        expansionTrace.perHit.push(makePerHit({ hit, expandFailed: true, error: 'missing noteId' }))
        continue
      }

      if (!noteCache.has(noteId)) {
        noteCache.set(noteId, normalizeRows(await loadNoteChunks(noteId)))
      }
      const rows = noteCache.get(noteId)
      if (!rows.length) {
        expansionTrace.perHit.push(makePerHit({ hit, expandFailed: true, error: 'no rows for note' }))
        continue
      }

      const rowsByIndex = new Map(rows.map((item) => [item.chunkIndex, item]))
      const hitRow = getCandidateHitRow(hit, rowsByIndex)
      if (!hitRow) {
        expansionTrace.perHit.push(makePerHit({ hit, expandFailed: false }))
        continue
      }

      const hitHeadingPath = normalizeHeadingPath(hit.metadata?.headingPath)
      const left = []
      for (let j = hitRow.chunkIndex - 1; j >= hitRow.chunkIndex - windowN; j -= 1) {
        const neighbor = rowsByIndex.get(j)
        if (!neighbor || !headingPathEqual(neighbor.headingPath, hitHeadingPath)) break
        left.unshift(neighbor)
      }

      const right = []
      for (let j = hitRow.chunkIndex + 1; j <= hitRow.chunkIndex + windowN; j += 1) {
        const neighbor = rowsByIndex.get(j)
        if (!neighbor || !headingPathEqual(neighbor.headingPath, hitHeadingPath)) break
        right.push(neighbor)
      }

      const windowRows = [...left, hitRow, ...right]
      const bodies = dedupeOverlap(
        windowRows.map((item) => stripHeadingPrefix(item.text, item.headingPath)),
        { overlapTokens: options.overlapTokens ?? DEFAULT_OVERLAP_TOKENS },
      )
      const budgeted = applyTokenBudget(bodies, left.length, maxExpandedTokens)
      const heading = renderHeadingContext(hitHeadingPath)
      hit.pageContent = [heading, budgeted.body].filter(Boolean).join('\n\n')

      const keptRows = budgeted.keptIndexes.map((index) => windowRows[index])
      const neighborChunkIds = keptRows
        .filter((item) => item.chunkId !== hitRow.chunkId)
        .map((item) => item.chunkId)

      hit.metadata = {
        ...hit.metadata,
        expandedFrom: hit.metadata.chunkId,
        neighborChunkIds,
        expansionTruncated: budgeted.truncated,
      }

      expansionTrace.perHit.push(makePerHit({
        hit,
        neighborChunkIds,
        mergedTokenEstimate: budgeted.tokenEstimate,
        truncated: budgeted.truncated,
        expandFailed: false,
      }))
    } catch (error) {
      expansionTrace.perHit.push(makePerHit({
        hit,
        expandFailed: true,
        error: error?.message || String(error),
      }))
    }
  }

  return { candidates: list, expansionTrace }
}

module.exports = {
  DEFAULT_MAX_EXPANDED_TOKENS,
  DEFAULT_OVERLAP_TOKENS,
  DEFAULT_WINDOW_N,
  MIN_OVERLAP_CHARS,
  applyTokenBudget,
  dedupeOverlap,
  estimateTokens,
  expandCandidates,
  headingPathEqual,
  normalizeRows,
  renderHeadingContext,
  stripHeadingPrefix,
}
```

- [ ] **Step 4: Run expander tests**

Run:

```bash
node --test electron/rag/retrieval/contextExpander.test.js
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add electron/rag/retrieval/contextExpander.js electron/rag/retrieval/contextExpander.test.js
git commit -m "feat(rag): add same-section context expander"
```

---

## Task 3: Integrate Expansion Into `RagVector.performRAG`

**Files:**
- Modify: `electron/RagVector.js`

- [ ] **Step 1: Import expansion dependencies**

At the top of `electron/RagVector.js`, update imports:

```js
const {
  RAG_TABLE_NAME,
  createRagIndexProfile,
  ensureRagIndexProfile,
} = require('./embedding/ragVectorIndex');
const { buildKeywordIndex } = require('./rag/retrieval/keywordRetriever');
const { retrieveHybridCandidates } = require('./rag/retrieval/hybridRetriever');
const { expandCandidates, normalizeRows } = require('./rag/retrieval/contextExpander');
const { getRagIndexStatus } = require('./rag/indexStatus');
const {
  buildStaleChunkDeleteWhere,
  readRowsForNote,
  readRowsForNoteFiltered,
  splitCachedDocuments,
} = require('./rag/chunkCache');
```

- [ ] **Step 2: Add post-rerank expansion inside `performRAG`**

In `electron/RagVector.js`, locate `performRAG()`. Leave the retrieval `if (queries.length <= 1) { ... } else { ... }` block unchanged. Insert expansion immediately after that block and immediately before the existing `this.lastRetrievalTrace = trace;` line. In the current file, the anchor looks like this:

```js
      } else {
        const { retrieveMultiQuery } = require('./rag/retrieval/multiQueryRetriever')
        ;({ candidates, trace } = await retrieveMultiQuery({
          queries,
          k,
          noteId,
          table: this.table,
          embeddings: this.embeddings,
          keywordIndex: this.keywordIndex,
          rerankStrategy,
        }))
      }

      this.lastRetrievalTrace = trace;
```

Replace only the final `this.lastRetrievalTrace = trace;` line with this expansion block plus the same assignment:

```js
      if (
        options.expandContext !== false
        && process.env.RAG_CONTEXT_EXPANSION_DISABLE !== '1'
      ) {
        const expansionStart = Date.now()
        const expanded = await expandCandidates({
          candidates,
          loadNoteChunks: async (candidateNoteId) => normalizeRows(
            await readRowsForNoteFiltered(this.table, candidateNoteId),
          ),
          options,
        })
        const expansionMs = Date.now() - expansionStart
        candidates = expanded.candidates
        trace = {
          ...trace,
          expansion: expanded.expansionTrace,
          timings: {
            ...trace.timings,
            expansionMs,
            totalMs: (trace.timings?.totalMs ?? 0) + expansionMs,
          },
        }
      }

      this.lastRetrievalTrace = trace;
```

- [ ] **Step 3: Run targeted retrieval tests**

Run:

```bash
npm run test:rag-retrieval
```

Expected: PASS. These tests do not instantiate `RagVector`, but they catch import/export regressions in the retrieval modules touched by this task.

- [ ] **Step 4: Manually verify disabled behavior by code inspection**

Confirm the expansion call is guarded by both conditions:

```js
options.expandContext !== false
process.env.RAG_CONTEXT_EXPANSION_DISABLE !== '1'
```

Confirm no code changes `RAG_INDEX_SCHEMA_VERSION`:

```bash
rg -n "RAG_INDEX_SCHEMA_VERSION" electron
```

Expected: the value remains `3`.

- [ ] **Step 5: Commit**

```bash
git add electron/RagVector.js
git commit -m "feat(rag): expand retrieved context at runtime"
```

---

## Task 4: Add Eval Config, Category I, and A4 Expectation

**Files:**
- Modify: `scripts/rag-eval-retrieval-lib.js`
- Modify: `scripts/rag-eval-retrieval-lib.test.js`
- Modify: `scripts/rag-eval-summary-md.js`

- [ ] **Step 1: Update failing lib tests**

In `scripts/rag-eval-retrieval-lib.test.js`, update the default retriever assertion in `resolveConfigFromEnv applies defaults for optional vars` to:

```js
  assert.deepEqual(config.retrievers, [
    'vector',
    'hybrid',
    'hybrid-rerank',
    'hybrid-rerank+expand',
    'hybrid-cross-rerank',
    'hybrid-cross-rerank+expand',
    'multi-query',
    'multi-query+expand',
    'multi-query-cross-rerank',
    'multi-query-cross-rerank+expand',
  ])
```

Append these tests to `scripts/rag-eval-retrieval-lib.test.js`:

```js
test('validateQuestion accepts category I for cross-chunk context questions', () => {
  assert.doesNotThrow(() => validateQuestion({
    id: 'rag-031',
    question: 'small-to-big 为什么要回填邻块？',
    expectedNoteIds: ['seed-rag-parent-child-context'],
    expectedChunkIds: [],
    mustCite: true,
    category: 'I',
    expectedAnswerPoints: ['小 chunk 保召回精度', '答案上下文完整性'],
  }, 30))
})

test('computeDeltas keeps expand variants adjacent to their base retrievers', () => {
  const deltas = computeDeltas({
    vector: { hitRateAtK: 0.5, recallAtK: 0.5, mrr: 0.5 },
    hybrid: { hitRateAtK: 0.5, recallAtK: 0.5, mrr: 0.5 },
    'hybrid-rerank+expand': { hitRateAtK: 0.7, recallAtK: 0.7, mrr: 0.7 },
    'hybrid-rerank': { hitRateAtK: 0.6, recallAtK: 0.6, mrr: 0.6 },
  })
  assert.deepEqual(deltas.map((d) => d && `${d.from}->${d.to}`), [
    'vector->hybrid',
    'hybrid->hybrid-rerank',
    'hybrid-rerank->hybrid-rerank+expand',
  ])
})

test('buildExpectations adds A4 expansion lift on I class PointCov', () => {
  const expectations = buildExpectations({
    I: {
      questionCount: 2,
      byRetriever: {
        'hybrid-rerank': {
          mrr: 1,
          answerReadiness: { pointCoverage: 0.5 },
        },
        'hybrid-rerank+expand': {
          mrr: 1,
          answerReadiness: { pointCoverage: 1 },
        },
      },
    },
  })

  const a4 = expectations.find((item) => item.name === 'A4 context expansion lift on I class')
  assert.equal(a4.metric, 'PointCov')
  assert.equal(a4.left.retriever, 'hybrid-rerank')
  assert.equal(a4.right.retriever, 'hybrid-rerank+expand')
  assert.equal(a4.delta, 0.5)
  assert.equal(a4.met, true)
})
```

- [ ] **Step 2: Run tests and verify they fail**

Run:

```bash
node --test scripts/rag-eval-retrieval-lib.test.js
```

Expected: FAIL on default retrievers/category `I`/A4 expectation.

- [ ] **Step 3: Update `scripts/rag-eval-retrieval-lib.js`**

Change the default retriever string in `resolveConfigFromEnv`:

```js
  const retrievers = (env.AIDOC_RAG_EVAL_RETRIEVERS
    || [
      'vector',
      'hybrid',
      'hybrid-rerank',
      'hybrid-rerank+expand',
      'hybrid-cross-rerank',
      'hybrid-cross-rerank+expand',
      'multi-query',
      'multi-query+expand',
      'multi-query-cross-rerank',
      'multi-query-cross-rerank+expand',
    ].join(',')
  ).split(',').map((s) => s.trim()).filter(Boolean)
```

Allow category `I` in `validateQuestion`:

```js
      const allowed = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'X']
```

Update `computeDeltas` preferred order:

```js
  const preferredOrder = [
    'vector',
    'hybrid',
    'hybrid-rerank',
    'hybrid-rerank+expand',
    'hybrid-cross-rerank',
    'hybrid-cross-rerank+expand',
    'multi-query',
    'multi-query+expand',
    'multi-query-cross-rerank',
    'multi-query-cross-rerank+expand',
  ]
```

Update category list in `aggregateByCategory`:

```js
  const categories = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'X', '?']
```

Append this block near the end of `buildExpectations`, before `return out`:

```js
  if (byCategory.I) {
    const left = byCategory.I.byRetriever?.['hybrid-rerank']?.answerReadiness?.pointCoverage ?? null
    const right = byCategory.I.byRetriever?.['hybrid-rerank+expand']?.answerReadiness?.pointCoverage ?? null
    if (left != null || right != null) {
      out.push(makeExpectation({
        name: 'A4 context expansion lift on I class',
        category: 'I',
        metric: 'PointCov',
        left: { retriever: 'hybrid-rerank', value: left },
        right: { retriever: 'hybrid-rerank+expand', value: right },
        expectation: 'right',
      }))
    }
  }
```

- [ ] **Step 4: Update markdown summary category list**

In `scripts/rag-eval-summary-md.js`, update the loop in `renderCategoryMatrix`:

```js
  for (const cat of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'X', '?']) {
```

- [ ] **Step 5: Run lib tests**

Run:

```bash
node --test scripts/rag-eval-retrieval-lib.test.js scripts/rag-eval-summary-md.test.js
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add scripts/rag-eval-retrieval-lib.js scripts/rag-eval-retrieval-lib.test.js scripts/rag-eval-summary-md.js
git commit -m "feat(eval): add context expansion comparison slots"
```

---

## Task 5: Add `*+expand` Variants to Retrieval Eval

**Files:**
- Modify: `scripts/rag-eval-retrieval.js`

- [ ] **Step 1: Add imports**

At the top of `scripts/rag-eval-retrieval.js`, add:

```js
const { readRowsForNoteFiltered } = require('../electron/rag/chunkCache')
const {
  expandCandidates,
  normalizeRows,
} = require('../electron/rag/retrieval/contextExpander')
```

- [ ] **Step 2: Replace static retriever booleans and latency map**

In `scripts/rag-eval-retrieval.js`, replace the contiguous setup block that starts with:

```js
  const wantHybrid = config.retrievers.includes('hybrid')
```

and ends after the current hard-coded `latenciesByRetriever` object:

```js
  const perQuestion = []
  const latenciesByRetriever = {
    vector: [], hybrid: [],
    'hybrid-rerank': [], 'hybrid-cross-rerank': [],
    'multi-query': [], 'multi-query-cross-rerank': [],
  }
```

Use this replacement block:

```js
  const hasRetriever = (name) => config.retrievers.includes(name)
  const wantHybrid = hasRetriever('hybrid')
  const wantHybridRerank = hasRetriever('hybrid-rerank')
  const wantHybridRerankExpand = hasRetriever('hybrid-rerank+expand')
  const wantHybridCrossRerank = hasRetriever('hybrid-cross-rerank')
  const wantHybridCrossRerankExpand = hasRetriever('hybrid-cross-rerank+expand')
  const wantMultiQuery = hasRetriever('multi-query')
  const wantMultiQueryExpand = hasRetriever('multi-query+expand')
  const wantMultiQueryCrossRerank = hasRetriever('multi-query-cross-rerank')
  const wantMultiQueryCrossRerankExpand = hasRetriever('multi-query-cross-rerank+expand')
  const wantVector = hasRetriever('vector')

  const keywordIndex = (
    wantHybrid || wantHybridRerank || wantHybridRerankExpand
    || wantHybridCrossRerank || wantHybridCrossRerankExpand
    || wantMultiQuery || wantMultiQueryExpand
    || wantMultiQueryCrossRerank || wantMultiQueryCrossRerankExpand
  ) ? await buildKeywordIndex({ table }) : null

  let crossEncoderStrategy = null
  if (wantHybridCrossRerank || wantHybridCrossRerankExpand || wantMultiQueryCrossRerank || wantMultiQueryCrossRerankExpand) {
    const { createCrossEncoderStrategy } = require('../electron/rag/retrieval/crossEncoderReranker')
    const { createCrossEncoderScoreFn } = require('../electron/rag/retrieval/crossEncoderModel')
    const scoreFn = createCrossEncoderScoreFn({ app: null })
    crossEncoderStrategy = createCrossEncoderStrategy({ scoreFn })
  }

  const perQuestion = []
  const latenciesByRetriever = Object.fromEntries(config.retrievers.map((name) => [name, []]))
```

- [ ] **Step 3: Add eval expansion helpers inside `main()` before `runRetrieversForQuery`**

Insert:

```js
  function cloneCandidate(candidate) {
    return {
      ...candidate,
      metadata: { ...(candidate.metadata || {}) },
    }
  }

  async function expandForEval({ candidates, trace }) {
    const expansionStart = Date.now()
    const expanded = await expandCandidates({
      candidates: candidates.map(cloneCandidate),
      loadNoteChunks: async (noteId) => normalizeRows(await readRowsForNoteFiltered(table, noteId)),
      options: {},
      env: {},
    })
    const expansionMs = Date.now() - expansionStart
    return {
      candidates: expanded.candidates,
      trace: {
        ...trace,
        retriever: `${trace.retriever}+expand`,
        expansion: expanded.expansionTrace,
        timings: {
          ...trace.timings,
          expansionMs,
          totalMs: (trace.timings?.totalMs ?? 0) + expansionMs,
        },
      },
    }
  }

  function recordRetriever({ byRetriever, name, question, candidates, trace }) {
    byRetriever[name] = {
      metrics: computeQuestionMetrics({ question, candidates, k: config.k }),
      answerReadiness: computeAnswerReadiness({ question, candidates, k: config.k }),
      trace,
    }
    latenciesByRetriever[name].push(trace.timings?.totalMs ?? 0)
  }
```

- [ ] **Step 4: Expand `hybrid-rerank` path**

Change the `if (wantHybridRerank) { ... }` condition to:

```js
    if (wantHybridRerank || wantHybridRerankExpand) {
```

Inside that block, replace the final assignment/push with:

```js
      if (wantHybridRerank) {
        recordRetriever({
          byRetriever,
          name: 'hybrid-rerank',
          question,
          candidates: reranked,
          trace,
        })
      }
      if (wantHybridRerankExpand) {
        const expanded = await expandForEval({ candidates: reranked, trace })
        recordRetriever({
          byRetriever,
          name: 'hybrid-rerank+expand',
          question,
          candidates: expanded.candidates,
          trace: expanded.trace,
        })
      }
```

- [ ] **Step 5: Expand `hybrid-cross-rerank` path**

Change the `if (wantHybridCrossRerank) { ... }` condition to:

```js
    if (wantHybridCrossRerank || wantHybridCrossRerankExpand) {
```

Inside that block, replace the final assignment/push with:

```js
      if (wantHybridCrossRerank) {
        recordRetriever({
          byRetriever,
          name: 'hybrid-cross-rerank',
          question,
          candidates: reranked,
          trace,
        })
      }
      if (wantHybridCrossRerankExpand) {
        const expanded = await expandForEval({ candidates: reranked, trace })
        recordRetriever({
          byRetriever,
          name: 'hybrid-cross-rerank+expand',
          question,
          candidates: expanded.candidates,
          trace: expanded.trace,
        })
      }
```

- [ ] **Step 6: Expand `multi-query` path**

Change the `if (wantMultiQuery) { ... }` condition to:

```js
    if (wantMultiQuery || wantMultiQueryExpand) {
```

Inside that block, replace the final assignment/push with:

```js
      if (wantMultiQuery) {
        recordRetriever({
          byRetriever,
          name: 'multi-query',
          question,
          candidates: result.candidates,
          trace: result.trace,
        })
      }
      if (wantMultiQueryExpand) {
        const expanded = await expandForEval({ candidates: result.candidates, trace: result.trace })
        recordRetriever({
          byRetriever,
          name: 'multi-query+expand',
          question,
          candidates: expanded.candidates,
          trace: expanded.trace,
        })
      }
```

- [ ] **Step 7: Expand `multi-query-cross-rerank` path**

Change the `if (wantMultiQueryCrossRerank) { ... }` condition to:

```js
    if (wantMultiQueryCrossRerank || wantMultiQueryCrossRerankExpand) {
```

Inside that block, replace the final assignment/push with:

```js
      if (wantMultiQueryCrossRerank) {
        recordRetriever({
          byRetriever,
          name: 'multi-query-cross-rerank',
          question,
          candidates: result.candidates,
          trace: result.trace,
        })
      }
      if (wantMultiQueryCrossRerankExpand) {
        const expanded = await expandForEval({ candidates: result.candidates, trace: result.trace })
        recordRetriever({
          byRetriever,
          name: 'multi-query-cross-rerank+expand',
          question,
          candidates: expanded.candidates,
          trace: expanded.trace,
        })
      }
```

- [ ] **Step 8: Run eval unit tests**

Run:

```bash
npm run test:rag-retrieval
```

Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add scripts/rag-eval-retrieval.js
git commit -m "feat(eval): compare expanded retrieval contexts"
```

---

## Task 6: Add Cross-Chunk Eval Fixture and Docs

**Files:**
- Modify: `docs/rag/eval/baseline-questions.json`
- Modify: `docs/rag/eval/AUTHORING.md`

- [ ] **Step 1: Materialize the cross-chunk seed note in the local app**

Create or update a note with noteId `seed-rag-parent-child-context` and this exact content. The repeated filler is intentional: it forces the existing `maxTokens=500` chunker to split the same heading into multiple adjacent chunks while keeping one `headingPath`.

```markdown
# Small-to-big retrieval 面试种子

small-to-big retrieval 的核心取舍是：小 chunk 负责找准，大上下文负责讲全。小 chunk 更容易和用户问题形成高相似度，因此适合进入 vector、keyword、RRF 和 rerank；但小 chunk 单独送给 LLM 时，可能缺少定义、前提、限制条件或上一段里的术语解释。

为了保留召回精度，系统仍然先检索小 chunk。命中小 chunk 后，系统根据同一 note 里的 chunkIndex 找到相邻 chunk，并要求 headingPath 完全相等，才把邻块正文回填进命中证据。这样不会跨到相邻小节，也不会因为标题前缀相似就拉入无关内容。

这个策略的默认参数是 windowN = 1，也就是命中块左右各看一个邻块；maxExpandedTokens = 1200，用来限制扩展后的证据长度；headingPath 必须完全相等，用来定义保守的 section 边界；如果相邻正文存在由 chunk overlap 产生的重复文本，只有当 suffix-prefix 重叠长度至少达到 MIN_OVERLAP_CHARS 时才去重。

这段填充文字用于让同一个 section 足够长，从而被 chunker 切成多个连续 chunk。它不提供新事实，只提供长度。RAG 面试评估需要一个跨块样本，否则 PointCov 无法体现上下文扩展的收益。填充段落一：small-to-big retrieval 不是为了改变命中来源，而是为了让已经命中的来源带上更多局部上下文。填充段落二：邻块回填应该发生在 rerank 之后，因为 rerank 已经选出了最值得送给模型的候选。填充段落三：扩展后的 evidence 条数保持不变，citationId 也保持不变，用户仍然看到同一个引用编号。填充段落四：如果扩展失败，系统保留原始命中块，并在 trace 里记录 expandFailed。

面试回答时可以把它概括为：先用放大镜找准句子，再把句子所在的小段上下文拿出来给模型看。可量化的收益不应该只看 Recall 或 MRR，因为来源本来就命中了；更应该看 PointCov，也就是 topK 证据是否覆盖了回答需要的要点。
```

After editing the note in the app, reindex it so LanceDB contains rows whose `noteid` is `seed-rag-parent-child-context`.

- [ ] **Step 2: Append category I questions**

Append these entries before the closing `]` in `docs/rag/eval/baseline-questions.json`, adding a comma after the existing `rag-030` object:

```json
  {
    "id": "rag-031",
    "question": "small-to-big retrieval 为什么要先用小 chunk 召回，再把邻块上下文补给模型？",
    "expectedNoteIds": ["seed-rag-parent-child-context"],
    "expectedChunkIds": [],
    "mustCite": true,
    "category": "I",
    "expectedAnswerPoints": ["小 chunk 负责找准", "大上下文负责讲全", "PointCov"],
    "tags": ["cross-chunk", "small-to-big", "context-expansion"]
  },
  {
    "id": "rag-032",
    "question": "这版同 section 邻块回填的默认限制是什么？",
    "expectedNoteIds": ["seed-rag-parent-child-context"],
    "expectedChunkIds": [],
    "mustCite": true,
    "category": "I",
    "expectedAnswerPoints": ["windowN = 1", "maxExpandedTokens = 1200", "headingPath 完全相等", "MIN_OVERLAP_CHARS"],
    "tags": ["cross-chunk", "small-to-big", "runtime-expansion"]
  }
```

- [ ] **Step 3: Validate JSON and fixture schema**

Run:

```bash
node - <<'NODE'
const fs = require('node:fs')
const { validateQuestions } = require('./scripts/rag-eval-retrieval-lib')
const questions = JSON.parse(fs.readFileSync('docs/rag/eval/baseline-questions.json', 'utf8'))
validateQuestions(questions)
console.log(`valid questions: ${questions.length}`)
NODE
```

Expected: `valid questions: 32`.

- [ ] **Step 4: Update `AUTHORING.md`**

In `docs/rag/eval/AUTHORING.md`, update the category table with this row:

```markdown
| **I. 跨块上下文 / small-to-big** | 2-3 条 | 命中来源本身正确，但答案要点分散在同 section 相邻 chunk；检验 `*+expand` 是否提升 PointCov |
```

Update the retriever list with these entries:

```markdown
- `hybrid-rerank+expand`：`hybrid-rerank` 的 reranked topK 经同 section 邻块回填后的证据。
- `hybrid-cross-rerank+expand`：`hybrid-cross-rerank` 的 reranked topK 经同 section 邻块回填后的证据。
- `multi-query+expand`：`multi-query` 的 reranked topK 经同 section 邻块回填后的证据。
- `multi-query-cross-rerank+expand`：`multi-query-cross-rerank` 的 reranked topK 经同 section 邻块回填后的证据。
```

Add this note to the fixture guidance:

```markdown
Category I requires a local seed note with noteId `seed-rag-parent-child-context`. The note is intentionally long under one heading so the existing chunker splits it into adjacent chunks with the same `headingPath`; without that seed note, expansion can run but the I-class questions cannot demonstrate PointCov lift.
```

- [ ] **Step 5: Commit**

```bash
git add docs/rag/eval/baseline-questions.json docs/rag/eval/AUTHORING.md
git commit -m "test(eval): add cross-chunk context fixture"
```

---

## Task 7: Verification and Evidence Capture

**Files:**
- No new source files.
- Generated files: `docs/rag/eval/latest-summary.md`, `docs/rag/eval/latest-report.json` are gitignored eval outputs.

- [ ] **Step 1: Run focused unit tests**

```bash
node --test electron/rag/chunkCache.test.js electron/rag/retrieval/contextExpander.test.js
```

Expected: PASS.

- [ ] **Step 2: Run full RAG retrieval tests**

```bash
npm run test:rag-retrieval
```

Expected: PASS.

- [ ] **Step 3: Run adjacent RAG and embedding regression suites**

```bash
npm run test:rag
npm run test:embedding
```

Expected: PASS for both commands.

- [ ] **Step 4: Verify the cross-chunk seed note exists in LanceDB**

Run this before eval so failures are clearly separated from implementation bugs:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
node - <<'NODE'
const lancedb = require('@lancedb/lancedb')
const { RAG_TABLE_NAME } = require('./electron/embedding/ragVectorIndex')

const targetNoteId = 'seed-rag-parent-child-context'
const dir = process.env.AIDOC_RAG_VECTOR_STORE

function headingKey(value) {
  if (Array.isArray(value)) return JSON.stringify(value)
  if (value && typeof value[Symbol.iterator] === 'function') return JSON.stringify(Array.from(value))
  return JSON.stringify([])
}

(async () => {
  const db = await lancedb.connect(dir)
  const table = await db.openTable(RAG_TABLE_NAME)
  const rows = await table.query().where(`noteid = "${targetNoteId}"`).toArray()
  const sorted = rows
    .map((row) => ({
      chunkindex: Number(row.chunkindex),
      headingpath: row.headingpath,
      chunkid: row.chunkid,
    }))
    .sort((a, b) => a.chunkindex - b.chunkindex)

  const hasConsecutiveSameSection = sorted.some((row, index) => {
    const next = sorted[index + 1]
    return next
      && next.chunkindex === row.chunkindex + 1
      && headingKey(next.headingpath) === headingKey(row.headingpath)
  })

  if (sorted.length < 2) {
    throw new Error(`${targetNoteId} must have at least 2 indexed chunks; found ${sorted.length}`)
  }
  if (!hasConsecutiveSameSection) {
    throw new Error(`${targetNoteId} has no consecutive chunks with the same headingPath`)
  }

  console.log(`${targetNoteId}: ${sorted.length} chunks, consecutive same-section chunks found`)
})().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
NODE
```

Expected: prints `seed-rag-parent-child-context: <n> chunks, consecutive same-section chunks found`.

- [ ] **Step 5: Run cheap expansion eval first**

Use the local LanceDB path that already backs the existing RAG eval:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
AIDOC_RAG_EVAL_RETRIEVERS="hybrid-rerank,hybrid-rerank+expand,multi-query,multi-query+expand" \
npm run eval:rag:retrieval
```

Expected:
- The Overall table includes `hybrid-rerank+expand` and `multi-query+expand`.
- Category `I` appears in `docs/rag/eval/latest-summary.md`.
- A4 expectation appears and compares `hybrid-rerank` vs `hybrid-rerank+expand` on `PointCov`.

- [ ] **Step 6: Inspect expansion trace in the generated report**

```bash
node - <<'NODE'
const report = require('./docs/rag/eval/latest-report.json')
for (const result of report.results.filter((r) => r.category === 'I')) {
  const trace = result.byRetriever['hybrid-rerank+expand']?.trace
  console.log(result.id, trace?.expansion?.perHit?.map((hit) => ({
    chunkId: hit.chunkId,
    neighborChunkIds: hit.neighborChunkIds,
    truncated: hit.truncated,
    expandFailed: hit.expandFailed,
  })))
}
NODE
```

Expected: at least one category `I` result prints a non-empty `neighborChunkIds` array for `hybrid-rerank+expand`.

- [ ] **Step 7: Run full eval when the cheap eval is healthy**

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
npm run eval:rag:retrieval
```

Expected:
- Full default retriever set runs.
- `*+expand` variants have latency p50/p95 near their non-expanded counterparts plus local DB read overhead.
- Existing A1/A2/A3 expectation blocks still render.
- A4 expectation renders.

- [ ] **Step 8: Confirm no schema migration happened**

```bash
git diff -- electron/embedding/ragVectorIndex.js electron/embedding/indexProfile.js
```

Expected: no diff.

- [ ] **Step 9: Commit final verification docs if source docs changed during verification**

Only stage source/doc changes, not generated reports:

```bash
git status --short
git add electron scripts docs/rag/eval/baseline-questions.json docs/rag/eval/AUTHORING.md
git commit -m "feat(rag): evaluate same-section context expansion"
```

If there are no unstaged source/doc changes after previous task commits, skip this commit.

---

## Self-Review

- Spec coverage:
  - Same-section neighbor expansion: Task 2.
  - No schema bump / no rebuild: Task 3 and Task 7.
  - Filtered hot-path note reads: Task 1.
  - `{ candidates, expansionTrace }` return contract: Task 2.
  - Production integration: Task 3.
  - Eval integration with `*+expand`: Task 5.
  - Cross-chunk fixture and PointCov comparison: Tasks 4, 6, 7.
  - Disable switches: Task 2 tests and Task 3 guard.
  - Trace fields: Tasks 2, 3, 5, 7.
- Placeholder scan: the plan uses exact function names, file paths, JSON entries, commands, and expected outputs.
- Type consistency:
  - `expandCandidates({ candidates, loadNoteChunks, options, env })` returns `{ candidates, expansionTrace }` everywhere.
  - Expansion trace uses `perHit[].neighborChunkIds`, `truncated`, and `expandFailed` in tests, production, and eval.
  - Eval variants use `+expand` suffix consistently.
