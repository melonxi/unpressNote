# RAG Multi-Query Expansion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land an LLM-based query rewriter (`expandQuery`) that paraphrases the standalone query into N variants, plus a `retrieveMultiQuery` orchestrator that fuses per-query hybrid retrievals with second-level RRF and feeds them into the existing rerank step. Composes after A2 standalone query, before A1 rerank. Single-query path stays byte-equivalent.

**Architecture:** see `docs/superpowers/specs/2026-05-07-rag-multi-query-expansion-design.md`. TL;DR:

- new ESM module `src/rag/query/expand.js` produces `{ queries, rewrites, original, ms, skipped, error }`;
- new CommonJS module `electron/rag/retrieval/multiQueryRetriever.js` runs N parallel `retrieveHybridCandidates` calls without rerank, RRF-fuses the per-query lists, then reranks once with `queries[0]`;
- a tiny generalization of `rrfFuse` adds an optional `names` param so trace `sourceRanks` are meaningful when N > 2 lists are fused;
- `performRAG` widens to `string | string[]` in both `src/store/ragStore.js` and `electron/RagVector.js`; arrays of length ≤ 1 still hit the existing single-query branch unchanged;
- `src/store/docChatStore.js#sendMessage` calls `expandQuery` after `standaloneQuery`, persists the result on `assistantMessage.queryExpansion`, and passes `expansion.queries` to `performRAG`. Generation still uses the **original user content**.

**Tech Stack:** existing — Vue 3 / Pinia / Vercel AI SDK / `node:test` + `node:assert/strict`. ESM under `src/rag/`, CommonJS under `electron/rag/`. No new deps.

**Worktree:** `.worktrees/rag-multi-query-expansion/` on branch `feature/rag-multi-query-expansion` (already prepared; baseline: `npm run test:rag` 36 tests, `npm run test:rag-retrieval` 99 tests, all green).

---

## Conventions

- All commands run from the worktree root: `.worktrees/rag-multi-query-expansion/`.
- New code in `src/rag/query/` uses **ESM** (`import` / `export`), matching `src/rag/citation/` and `src/rag/chunking/`. Sibling `*.test.js` is also ESM.
- New / modified code in `electron/rag/retrieval/` uses **CommonJS** (`require` / `module.exports`), matching its siblings.
- Tests use `node:test` + `node:assert/strict`.
  - `npm run test:rag` runs `src/rag/**/*.test.js`.
  - `npm run test:rag-retrieval` runs `electron/rag/**/*.test.js` and `scripts/rag-eval-*.test.js`.
- Commit messages: conventional commits (`feat:` / `refactor:` / `test:` / `docs:`). Match `git log --oneline -20`.
- Each task ends with a commit. New commit on hook failure (no `--amend`).
- Stop on first verification failure.

---

## Task 3.1: `expandQuery` — skip paths, parsing, happy-path

**Files:**
- Create: `src/rag/query/expand.js`
- Test: `src/rag/query/expand.test.js`

This task lands the function plus the core skip-path / happy-path / parser behavior. Failure paths and prompt-structure assertions come in Task 3.2.

- [ ] **Step 1: Write the failing tests**

Create `src/rag/query/expand.test.js`:

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'

import { expandQuery } from './expand.js'

function neverGenerate() {
  throw new Error('generate must not be called in this scenario')
}

test('throws synchronously when generate is missing', () => {
  assert.throws(
    () => expandQuery({ question: 'q' }),
    /generate/,
  )
})

test('skips LLM and returns [question] when question is empty or whitespace', async () => {
  for (const q of ['', '   ', '\n\t']) {
    const result = await expandQuery({
      question: q,
      generate: neverGenerate,
      now: () => 0,
    })
    assert.equal(result.skipped, true)
    assert.deepEqual(result.queries, [q])
    assert.deepEqual(result.rewrites, [])
    assert.equal(result.original, q)
    assert.equal(result.error, 'empty question')
    assert.equal(result.ms, 0)
  }
})

test('skips LLM when question.length < minLength (default 12)', async () => {
  const result = await expandQuery({
    question: '太短了',
    generate: neverGenerate,
    now: () => 0,
  })
  assert.equal(result.skipped, true)
  assert.deepEqual(result.queries, ['太短了'])
  assert.deepEqual(result.rewrites, [])
  assert.equal(result.error, null)
  assert.equal(result.ms, 0)
})

test('honors a custom minLength override', async () => {
  let called = 0
  const result = await expandQuery({
    question: '短问题',
    generate: async () => { called += 1; return { text: '改写一\n改写二' } },
    minLength: 1,
    now: () => 0,
  })
  assert.equal(called, 1)
  assert.equal(result.skipped, false)
  assert.equal(result.queries.length, 3)
  assert.deepEqual(result.rewrites, ['改写一', '改写二'])
  assert.equal(result.original, '短问题')
})

test('happy path: 2 rewrites returned by default count=2', async () => {
  let receivedMessages = null
  const generate = async ({ messages }) => {
    receivedMessages = messages
    return { text: 'bge-m3 在多语言场景下的优势？\n相对 e5，bge-m3 的中英文表现如何？' }
  }
  const result = await expandQuery({
    question: 'bge-m3 在中英文混合场景下相对 e5 的优势是什么？',
    generate,
    now: () => 0,
  })
  assert.equal(result.skipped, false)
  assert.equal(result.error, null)
  assert.equal(result.queries.length, 3)
  assert.equal(result.queries[0], 'bge-m3 在中英文混合场景下相对 e5 的优势是什么？')
  assert.equal(result.queries[1], 'bge-m3 在多语言场景下的优势？')
  assert.equal(result.queries[2], '相对 e5，bge-m3 的中英文表现如何？')
  assert.deepEqual(result.rewrites, [
    'bge-m3 在多语言场景下的优势？',
    '相对 e5，bge-m3 的中英文表现如何？',
  ])
  assert.equal(result.original, 'bge-m3 在中英文混合场景下相对 e5 的优势是什么？')
  assert.equal(receivedMessages.length, 2)
  assert.equal(receivedMessages[0].role, 'system')
  assert.equal(receivedMessages[1].role, 'user')
})

test('honors custom count override (count=3)', async () => {
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => ({ text: '改写A\n改写B\n改写C' }),
    count: 3,
    now: () => 0,
  })
  assert.equal(result.queries.length, 4)
  assert.deepEqual(result.rewrites, ['改写A', '改写B', '改写C'])
})

test('caps to count when LLM returns more lines than requested', async () => {
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => ({ text: 'A\nB\nC\nD\nE' }),
    count: 2,
    now: () => 0,
  })
  assert.equal(result.rewrites.length, 2)
  assert.deepEqual(result.rewrites, ['A', 'B'])
})

test('returns what is available when LLM returns fewer than count', async () => {
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => ({ text: '只有一个改写' }),
    count: 2,
    now: () => 0,
  })
  assert.equal(result.rewrites.length, 1)
  assert.deepEqual(result.rewrites, ['只有一个改写'])
  assert.equal(result.queries.length, 2)
})

test('strips bullets, numbering, and quotes from rewrites', async () => {
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => ({
      text: [
        '1. 第一个改写',
        '2) 第二个改写',
        '3、第三个改写',
        '- 第四个改写',
        '* 第五个改写',
        '"第六个改写"',
        '「第七个改写」',
      ].join('\n'),
    }),
    count: 7,
    now: () => 0,
  })
  assert.deepEqual(result.rewrites, [
    '第一个改写',
    '第二个改写',
    '第三个改写',
    '第四个改写',
    '第五个改写',
    '第六个改写',
    '第七个改写',
  ])
})

test('drops case-insensitive duplicates of the original question', async () => {
  const original = 'How to make local KB more accurate?'
  const result = await expandQuery({
    question: original,
    generate: async () => ({
      text: [
        original,
        original.toUpperCase(),
        original.toLowerCase(),
        'A genuinely different paraphrase about local KB accuracy',
      ].join('\n'),
    }),
    count: 2,
    now: () => 0,
  })
  assert.deepEqual(result.rewrites, [
    'A genuinely different paraphrase about local KB accuracy',
  ])
  assert.equal(result.queries.length, 2)
  assert.equal(result.queries[0], original)
})

test('dedupes case-insensitive duplicates across rewrites', async () => {
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => ({ text: 'Foo\nFOO\nfoo\nBar' }),
    count: 4,
    now: () => 0,
  })
  assert.deepEqual(result.rewrites, ['Foo', 'Bar'])
})

test('ms is computed from injected now()', async () => {
  let calls = 0
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => ({ text: '改写一\n改写二' }),
    now: () => {
      calls += 1
      return calls === 1 ? 1000 : 1042
    },
  })
  assert.equal(result.ms, 42)
})
```

- [ ] **Step 2: Run tests, expect failure**

```
node --test src/rag/query/expand.test.js
```
Expected: FAIL with `Cannot find module './expand.js'`.

- [ ] **Step 3: Implement the module**

Create `src/rag/query/expand.js`:

```javascript
function buildSystemPrompt(count) {
  return [
    `你是 query 改写助手。给定一个检索问题，请生成 ${count} 个表述不同但语义相同的改写问题，每行一个。`,
    '- 用同义词或近义词替换关键词。',
    '- 调整语序或问法（陈述 ↔ 疑问 ↔ "如何"/"怎样"）。',
    '- 保持核心实体和限定条件不变。',
    '- 不要解释，不要列点编号，每行一个改写，不加引号或 Markdown 标记。',
    '- 不要输出原问题。',
  ].join('\n')
}

function buildUserPrompt(question) {
  return [
    `原问题：${question}`,
    '',
    '改写：',
  ].join('\n')
}

function parseRewrites(text, { count, original }) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .map((line) => line.replace(/^[-*•·]\s*/, ''))
    .map((line) => line.replace(/^\d+[.)、]\s*/, ''))
    .map((line) => line.replace(/^["「『]|["」』]$/g, '').trim())
    .filter((line) => line.length > 0)

  const seen = new Set([original.trim().toLowerCase()])
  const rewrites = []
  for (const line of lines) {
    const key = line.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    rewrites.push(line)
    if (rewrites.length >= count) break
  }
  return rewrites
}

function buildResult({ original, rewrites, ms, skipped, error }) {
  const queries = [original, ...rewrites]
  return {
    queries,
    rewrites,
    original,
    ms,
    skipped,
    error: error ?? null,
  }
}

export function expandQuery(options = {}) {
  const { generate } = options
  if (typeof generate !== 'function') {
    throw new Error('expandQuery requires a generate({ messages }) => { text } function')
  }
  return runExpandQuery(options)
}

async function runExpandQuery({
  question,
  generate,
  count = 2,
  minLength = 12,
  now = Date.now,
}) {
  const original = typeof question === 'string' ? question : ''
  const trimmedQ = original.trim()

  if (trimmedQ.length === 0) {
    return buildResult({
      original,
      rewrites: [],
      ms: 0,
      skipped: true,
      error: 'empty question',
    })
  }
  if (original.length < minLength) {
    return buildResult({
      original,
      rewrites: [],
      ms: 0,
      skipped: true,
    })
  }

  const messages = [
    { role: 'system', content: buildSystemPrompt(count) },
    { role: 'user', content: buildUserPrompt(original) },
  ]
  const t0 = now()
  let result
  try {
    result = await generate({ messages })
  } catch (err) {
    const t1 = now()
    return buildResult({
      original,
      rewrites: [],
      ms: t1 - t0,
      skipped: false,
      error: err?.message ?? String(err),
    })
  }
  const t1 = now()
  const text = result?.text ?? ''
  const rewrites = parseRewrites(text, { count, original })
  if (rewrites.length === 0 && (typeof text !== 'string' || text.trim().length === 0)) {
    return buildResult({
      original,
      rewrites: [],
      ms: t1 - t0,
      skipped: false,
      error: 'no valid rewrites',
    })
  }
  return buildResult({
    original,
    rewrites,
    ms: t1 - t0,
    skipped: false,
    error: null,
  })
}
```

- [ ] **Step 4: Run tests, expect pass**

```
node --test src/rag/query/expand.test.js
```
Expected: PASS (12 tests).

- [ ] **Step 5: Commit**

```
git add src/rag/query/expand.js src/rag/query/expand.test.js
git commit -m "feat: query expansion — skip paths, parser, happy paths"
```

---

## Task 3.2: `expandQuery` — failure paths & prompt structure

**Files:**
- Modify: `src/rag/query/expand.test.js` (append tests)
- Modify: `src/rag/query/expand.js` (only if a test forces it; the Task 3.1 implementation should already cover most cases)

This task locks down the rest of the spec's testing matrix: error fallback, "all rewrites equal original", and prompt-structure assertions including `count` propagation into the system prompt.

- [ ] **Step 1: Append the failing tests**

Append to `src/rag/query/expand.test.js`:

```javascript
test('falls back to [question] when generate throws', async () => {
  const result = await expandQuery({
    question: '如何让本地知识库回答得更准？',
    generate: async () => { throw new Error('network down') },
    now: () => 0,
  }).catch((e) => e)
  assert.ok(!(result instanceof Error), 'expandQuery must not propagate generate() errors')
  assert.deepEqual(result.queries, ['如何让本地知识库回答得更准？'])
  assert.deepEqual(result.rewrites, [])
  assert.equal(result.skipped, false)
  assert.equal(result.error, 'network down')
})

test('falls back to [question] when generate returns empty/whitespace text', async () => {
  for (const text of ['', '   ', '\n\t  ']) {
    const result = await expandQuery({
      question: '如何让本地知识库回答得更准？',
      generate: async () => ({ text }),
      now: () => 0,
    })
    assert.deepEqual(result.queries, ['如何让本地知识库回答得更准？'])
    assert.deepEqual(result.rewrites, [])
    assert.equal(result.error, 'no valid rewrites')
    assert.equal(result.skipped, false)
  }
})

test('falls back to [question] when generate returns null/undefined/missing-text shapes', async () => {
  for (const value of [null, undefined, {}, { text: null }, { text: undefined }]) {
    const out = await expandQuery({
      question: '如何让本地知识库回答得更准？',
      generate: async () => value,
      now: () => 0,
    })
    assert.deepEqual(out.queries, ['如何让本地知识库回答得更准？'])
    assert.deepEqual(out.rewrites, [])
    assert.equal(out.error, 'no valid rewrites')
  }
})

test('returns rewrites=[] with error=null when LLM only echoes the original (case-insensitive)', async () => {
  const original = '如何让本地知识库回答得更准？'
  const result = await expandQuery({
    question: original,
    generate: async () => ({ text: `${original}\n${original.toUpperCase()}\n  ${original}  ` }),
    now: () => 0,
  })
  assert.deepEqual(result.queries, [original])
  assert.deepEqual(result.rewrites, [])
  assert.equal(result.error, null)
  assert.equal(result.skipped, false)
})

test('prompt structure: system message includes count, user prompt has 原问题/改写 markers', async () => {
  let captured = null
  await expandQuery({
    question: 'bge-m3 在中英文场景下的优势是什么？',
    generate: async ({ messages }) => { captured = messages; return { text: 'r1\nr2' } },
    now: () => 0,
  })
  assert.equal(captured.length, 2)
  assert.equal(captured[0].role, 'system')
  assert.ok(captured[0].content.includes('生成 2 个'),
    'system prompt must declare the count requested')
  assert.ok(captured[0].content.includes('每行一个'))
  assert.ok(captured[0].content.includes('不要输出原问题'))
  assert.equal(captured[1].role, 'user')
  assert.ok(captured[1].content.startsWith('原问题：'))
  assert.ok(captured[1].content.includes('bge-m3 在中英文场景下的优势是什么？'))
  assert.ok(captured[1].content.endsWith('改写：'))
})

test('count override propagates into system prompt', async () => {
  let captured = null
  await expandQuery({
    question: 'bge-m3 在中英文场景下的优势是什么？',
    generate: async ({ messages }) => { captured = messages; return { text: 'r1\nr2\nr3' } },
    count: 3,
    now: () => 0,
  })
  assert.ok(captured[0].content.includes('生成 3 个'),
    'system prompt must reflect overridden count')
})
```

- [ ] **Step 2: Run tests**

```
node --test src/rag/query/expand.test.js
```
Expected: PASS (now 18 tests). The Task 3.1 implementation should already satisfy these assertions — if any fail, fix the implementation in `expand.js` under TDD; do NOT relax the tests.

- [ ] **Step 3: Run the full src/rag suite to confirm no regressions**

```
npm run test:rag
```
Expected: PASS (existing 36 + new 18 = 54 tests in `src/rag/**`).

- [ ] **Step 4: Commit**

```
git add src/rag/query/expand.test.js
git commit -m "test: query expansion coverage for fallback, dedupe, prompt"
```

> If you also had to modify `expand.js` during Step 2, include it in the commit:
> `git add src/rag/query/expand.js src/rag/query/expand.test.js`
> and use `feat:` instead of `test:`.

---

## Task 3.3: Generalize `rrfFuse` with optional `names` parameter

**Files:**
- Modify: `electron/rag/retrieval/hybridRetriever.js` (small change to `rrfFuse`)
- Modify: `electron/rag/retrieval/hybridRetriever.test.js` (one new test)

`rrfFuse` currently hard-codes `['vector', 'keyword']` for the first two lists, with a `listN` fallback for extras. Multi-query passes N variant lists; we want the trace's `sourceRanks` field to use `q0`...`qN-1` for clarity. Keep the default identical so existing callers are unchanged.

- [ ] **Step 1: Write the failing test**

Append to `electron/rag/retrieval/hybridRetriever.test.js` (right after the existing `rrfFuse` block, before the `composeHybridTrace` block):

```javascript
test('rrfFuse uses provided names array for sourceRanks labels', () => {
  const fused = rrfFuse(
    [
      [cand('a', 0.1), cand('b', 0.2)],
      [cand('a', null), cand('c', null)],
      [cand('d', null)],
    ],
    { c: 60, k: 4, names: ['q0', 'q1', 'q2'] },
  )
  // Find the candidate that appears in q0 rank 1 and q1 rank 1: that's 'a'.
  const a = fused.find((c) => c.metadata.chunkId === 'a')
  assert.equal(a.sourceRanks.q0, 1)
  assert.equal(a.sourceRanks.q1, 1)
  assert.equal(a.sourceRanks.q2 ?? null, null)
  // 'd' only appears in q2 rank 1
  const d = fused.find((c) => c.metadata.chunkId === 'd')
  assert.equal(d.sourceRanks.q0 ?? null, null)
  assert.equal(d.sourceRanks.q2, 1)
})

test('rrfFuse falls back to default vector/keyword names when names is omitted', () => {
  const fused = rrfFuse(
    [[cand('a', 0.1)], [cand('a', null)]],
    { c: 60, k: 1 },
  )
  assert.deepEqual(fused[0].sourceRanks, { vector: 1, keyword: 1 })
})
```

- [ ] **Step 2: Run the test, expect failure on the names-array case**

```
node --test electron/rag/retrieval/hybridRetriever.test.js
```
Expected: FAIL on the new "names array" test. The candidate `a` will have `sourceRanks.vector === 1` and `sourceRanks.keyword === 1`, not `q0`/`q1`. The default-names test should already pass.

- [ ] **Step 3: Modify `rrfFuse`**

In `electron/rag/retrieval/hybridRetriever.js`, replace the existing `rrfFuse` definition:

```javascript
const DEFAULT_RRF_NAMES = ['vector', 'keyword']

function rrfFuse(rankedLists, { c = HYBRID_RRF_C, k, names = DEFAULT_RRF_NAMES } = {}) {
  const acc = new Map()
  const initialSourceRanks = () => {
    const obj = {}
    for (const n of DEFAULT_RRF_NAMES) obj[n] = null
    return obj
  }

  rankedLists.forEach((list, listIdx) => {
    const sourceName = names[listIdx] || `list${listIdx}`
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
        const sourceRanks = names === DEFAULT_RRF_NAMES
          ? initialSourceRanks()
          : {}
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
```

> Why the `names === DEFAULT_RRF_NAMES` branch? When the caller passes no `names`, we want the legacy `{ vector: null, keyword: null }` shape so existing snapshot-style tests keep matching. When the caller passes a custom `names` array, we start with `{}` and only set the keys actually used.

- [ ] **Step 4: Re-run the suite, expect pass**

```
node --test electron/rag/retrieval/hybridRetriever.test.js
```
Expected: PASS (existing 14 tests + 2 new = 16). Note: the existing `'fused candidates carry rrfScore and sourceRanks'` test asserts `deepEqual(sourceRanks, { vector: 1, keyword: 1 })` — that is preserved by the default-names code path.

- [ ] **Step 5: Run the full retrieval suite**

```
npm run test:rag-retrieval
```
Expected: PASS (existing 99 + 2 new = 101).

- [ ] **Step 6: Commit**

```
git add electron/rag/retrieval/hybridRetriever.js electron/rag/retrieval/hybridRetriever.test.js
git commit -m "refactor: rrfFuse accepts custom names for fused lists"
```

---

## Task 3.4: `retrieveMultiQuery` orchestrator

**Files:**
- Create: `electron/rag/retrieval/multiQueryRetriever.js`
- Test: `electron/rag/retrieval/multiQueryRetriever.test.js`

This is the core of A3. Single-query inputs short-circuit to the existing `retrieveHybridCandidates` with rerank=true (byte-equivalent behavior). Multi-query inputs run N parallel hybrid retrievals without rerank, RRF-fuse the per-query top-20 lists into a single top-20, then run the rerank step once with `queries[0]`.

- [ ] **Step 1: Write the failing tests**

Create `electron/rag/retrieval/multiQueryRetriever.test.js`:

```javascript
const test = require('node:test')
const assert = require('node:assert/strict')

const { retrieveMultiQuery } = require('./multiQueryRetriever')
const { HYBRID_OVERFETCH, HYBRID_RRF_C } = require('./hybridRetriever')

function makeStubTable(rowsPerQuery, capture = {}) {
  capture.searches = []
  return {
    search(vector) {
      const callIdx = capture.searches.length
      capture.searches.push({ vector })
      const rows = Array.isArray(rowsPerQuery)
        ? (rowsPerQuery[callIdx] || [])
        : rowsPerQuery
      const chain = {
        distanceType() { return chain },
        limit() { return chain },
        where(filter) { capture.searches[callIdx].where = filter; return chain },
        async toArray() { return rows },
      }
      return chain
    },
  }
}

function makeStubEmbeddings({ vectorsByQuery = null, capture = {} } = {}) {
  capture.calls = []
  return {
    config: { interfaceType: 'ollama', model: 'bge-m3', baseUrl: 'http://localhost:11434' },
    async embedQuery(text) {
      capture.calls.push(text)
      const idx = capture.calls.length - 1
      const fallback = [0.1 + idx * 0.01, 0.2]
      return vectorsByQuery ? (vectorsByQuery[idx] || fallback) : fallback
    },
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

function row(chunkId, distance) {
  return {
    text: `content-${chunkId}`,
    _distance: distance,
    noteid: 'note-x',
    source: 'note',
    timestamp: 1,
    chunkindex: 0,
    chunkid: chunkId,
    headingpath: [],
    blocktype: 'paragraph',
    tokenestimate: 5,
    contenthash: chunkId,
  }
}

function makeNow(start = 1000, step = 1) {
  let t = start
  return () => { const v = t; t += step; return v }
}

test('throws when queries is empty', async () => {
  await assert.rejects(
    () => retrieveMultiQuery({
      queries: [],
      table: makeStubTable([]),
      embeddings: makeStubEmbeddings(),
      keywordIndex: makeStubKeywordIndex(),
      now: makeNow(),
    }),
    /non-empty queries/,
  )
})

test('throws when queries is not an array', async () => {
  await assert.rejects(
    () => retrieveMultiQuery({
      queries: 'just a string',
      table: makeStubTable([]),
      embeddings: makeStubEmbeddings(),
      keywordIndex: makeStubKeywordIndex(),
      now: makeNow(),
    }),
    /non-empty queries/,
  )
})

test('single-query short-circuits to retrieveHybridCandidates with rerank=true', async () => {
  const embedCapture = {}
  const tableCapture = {}
  const result = await retrieveMultiQuery({
    queries: ['solo question'],
    k: 5,
    table: makeStubTable([], tableCapture),
    embeddings: makeStubEmbeddings({ capture: embedCapture }),
    keywordIndex: makeStubKeywordIndex(),
    now: makeNow(),
  })
  assert.equal(embedCapture.calls.length, 1)
  assert.equal(embedCapture.calls[0], 'solo question')
  assert.equal(result.trace.retriever, 'hybrid-rerank')
  assert.equal(result.trace.fusion.finalK, 5)
})

test('multi-query happy path: 3 queries fan out to 3 hybrid calls without rerank, then RRF-fuse + rerank', async () => {
  const embedCapture = {}
  const tableCapture = {}
  const result = await retrieveMultiQuery({
    queries: ['original q', 'paraphrase one', 'paraphrase two'],
    k: 2,
    table: makeStubTable(
      [
        [row('a', 0.1), row('b', 0.2)],
        [row('b', 0.15), row('c', 0.25)],
        [row('c', 0.18), row('a', 0.3)],
      ],
      tableCapture,
    ),
    embeddings: makeStubEmbeddings({ capture: embedCapture }),
    keywordIndex: makeStubKeywordIndex(),
    now: makeNow(),
  })

  assert.equal(embedCapture.calls.length, 3,
    'one embedQuery per query')
  assert.equal(tableCapture.searches.length, 3,
    'one vector search per query')
  assert.equal(result.candidates.length, 2, 'rerank caps to k=2')
  assert.equal(result.trace.retriever, 'multi-query')
  assert.deepEqual(result.trace.queries, ['original q', 'paraphrase one', 'paraphrase two'])
  assert.equal(result.trace.fusion.numQueries, 3)
  assert.equal(result.trace.fusion.rrfC, HYBRID_RRF_C)
  assert.equal(result.trace.fusion.overfetch, HYBRID_OVERFETCH)
  assert.equal(result.trace.fusion.finalK, 2)
  assert.equal(result.trace.fusion.fusedUniqueCount >= 1, true)
  assert.equal(result.trace.perQueryTraces.length, 3)
  assert.equal(result.trace.perQueryTraces[0].query, 'original q')
  assert.equal(typeof result.trace.timings.totalMs, 'number')
  assert.equal(typeof result.trace.timings.perQueryMaxMs, 'number')
  assert.equal(typeof result.trace.timings.fuseMs, 'number')
  assert.equal(typeof result.trace.timings.rerankMs, 'number')
  assert.equal(typeof result.trace.rerank.inputCount, 'number')
  assert.equal(result.trace.rerank.outputCount, 2)
})

test('multi-query reranks with queries[0] as the rerank query', async () => {
  const calls = []
  const strategy = {
    name: 'capture',
    async rerank({ query, candidates, k }) {
      calls.push({ query, count: candidates.length, k })
      return candidates.slice(0, k).map((c, i) => ({
        ...c,
        rank: i + 1,
        rerank: { originalRank: c.rank ?? i + 1, score: 1, signals: {} },
      }))
    },
  }
  await retrieveMultiQuery({
    queries: ['original q', 'paraphrase one'],
    k: 3,
    table: makeStubTable([[row('a', 0.1)], [row('b', 0.2)]]),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    rerankStrategy: strategy,
    now: makeNow(),
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].query, 'original q',
    'rerank receives queries[0], NOT a paraphrase')
  assert.equal(calls[0].k, 3)
})

test('trace.retriever uses multi-query-<strategy.name> for non-heuristic strategies', async () => {
  const strategy = {
    name: 'cross-encoder',
    async rerank({ candidates, k }) {
      return candidates.slice(0, k).map((c, i) => ({
        ...c, rank: i + 1, rerank: { originalRank: i + 1, score: 1, signals: {} },
      }))
    },
  }
  const result = await retrieveMultiQuery({
    queries: ['q', 'q paraphrase'],
    k: 1,
    table: makeStubTable([[row('a', 0.1)], [row('b', 0.2)]]),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    rerankStrategy: strategy,
    now: makeNow(),
  })
  assert.equal(result.trace.retriever, 'multi-query-cross-encoder')
})

test('multi-query propagates noteId to per-query hybrid calls (vector path)', async () => {
  const tableCapture = {}
  await retrieveMultiQuery({
    queries: ['q1', 'q2'],
    k: 1,
    noteId: 'note-42',
    table: makeStubTable([[row('a', 0.1)], [row('b', 0.2)]], tableCapture),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    now: makeNow(),
  })
  assert.equal(tableCapture.searches.length, 2)
  for (const search of tableCapture.searches) {
    assert.equal(search.where, 'noteid = "note-42"',
      'each per-query vector search must filter by noteId')
  }
})

test('multi-query propagates per-query hybrid errors (keyword path)', async () => {
  await assert.rejects(
    () => retrieveMultiQuery({
      queries: ['q1', 'q2'],
      k: 1,
      table: makeStubTable([[row('a', 0.1)], [row('b', 0.2)]]),
      embeddings: makeStubEmbeddings(),
      keywordIndex: {
        index: { search: () => { throw new Error('flex broken') } },
        idToRow: new Map(),
      },
      now: makeNow(),
    }),
    /RAG keyword retrieval failed.*flex broken/,
  )
})

test('multi-query trace perQueryTraces includes embed/search/fuse timings per query', async () => {
  const result = await retrieveMultiQuery({
    queries: ['a', 'b'],
    k: 1,
    table: makeStubTable([[row('x', 0.1)], [row('y', 0.2)]]),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    now: makeNow(),
  })
  assert.equal(result.trace.perQueryTraces.length, 2)
  for (const pt of result.trace.perQueryTraces) {
    assert.equal(typeof pt.embedMs, 'number')
    assert.equal(typeof pt.vectorSearchMs, 'number')
    assert.equal(typeof pt.keywordSearchMs, 'number')
    assert.equal(typeof pt.fuseMs, 'number')
    assert.equal(typeof pt.totalMs, 'number')
    assert.equal(Array.isArray(pt.candidates), true)
  }
})
```

- [ ] **Step 2: Run tests, expect failure**

```
node --test electron/rag/retrieval/multiQueryRetriever.test.js
```
Expected: FAIL with `Cannot find module './multiQueryRetriever'`.

- [ ] **Step 3: Implement the module**

Create `electron/rag/retrieval/multiQueryRetriever.js`:

```javascript
const {
  HYBRID_OVERFETCH,
  HYBRID_RRF_C,
  rrfFuse,
  retrieveHybridCandidates,
} = require('./hybridRetriever')
const { applyRerankStrategy, createHeuristicStrategy } = require('./rerankStrategy')

async function retrieveMultiQuery({
  queries,
  k = 5,
  noteId = null,
  table,
  embeddings,
  keywordIndex,
  rerankStrategy = null,
  questionId = null,
  now = () => Date.now(),
}) {
  if (!Array.isArray(queries) || queries.length === 0) {
    throw new Error('retrieveMultiQuery requires a non-empty queries array')
  }

  if (queries.length === 1) {
    return retrieveHybridCandidates({
      query: queries[0],
      k, noteId, table, embeddings, keywordIndex,
      questionId, rerank: true, rerankStrategy, now,
    })
  }

  const tStart = now()

  const perQueryResults = await Promise.all(
    queries.map((query) => retrieveHybridCandidates({
      query,
      k: HYBRID_OVERFETCH,
      noteId, table, embeddings, keywordIndex,
      questionId, rerank: false, now,
    })),
  )

  const fuseStart = now()
  const fused = rrfFuse(
    perQueryResults.map((r) => r.candidates),
    {
      c: HYBRID_RRF_C,
      k: HYBRID_OVERFETCH,
      names: queries.map((_, i) => `q${i}`),
    },
  )
  const fuseMs = now() - fuseStart

  const strategy = rerankStrategy || createHeuristicStrategy()
  const rerankStart = now()
  const reranked = await applyRerankStrategy({
    strategy,
    query: queries[0],
    candidates: fused,
    k,
  })
  const rerankMs = now() - rerankStart

  const totalMs = now() - tStart
  const perQueryMaxMs = perQueryResults.reduce(
    (m, r) => Math.max(m, r.trace?.timings?.totalMs ?? 0),
    0,
  )
  const composedRetriever = strategy.name === 'heuristic'
    ? 'multi-query'
    : `multi-query-${strategy.name}`

  return {
    candidates: reranked,
    trace: {
      retriever: composedRetriever,
      queries: [...queries],
      k,
      noteId,
      perQueryTraces: perQueryResults.map((r, i) => ({
        query: queries[i],
        embedMs: r.trace?.timings?.embedMs ?? null,
        vectorSearchMs: r.trace?.timings?.vectorSearchMs ?? null,
        keywordSearchMs: r.trace?.timings?.keywordSearchMs ?? null,
        fuseMs: r.trace?.timings?.fuseMs ?? null,
        totalMs: r.trace?.timings?.totalMs ?? null,
        candidates: r.trace?.candidates ?? [],
      })),
      fusion: {
        numQueries: queries.length,
        fusedUniqueCount: fused.length,
        rrfC: HYBRID_RRF_C,
        overfetch: HYBRID_OVERFETCH,
        finalK: k,
      },
      rerank: {
        inputCount: fused.length,
        outputCount: reranked.length,
        rerankMs,
      },
      timings: {
        totalMs,
        perQueryMaxMs,
        fuseMs,
        rerankMs,
      },
    },
  }
}

module.exports = { retrieveMultiQuery }
```

- [ ] **Step 4: Run tests, expect pass**

```
node --test electron/rag/retrieval/multiQueryRetriever.test.js
```
Expected: PASS (9 tests).

- [ ] **Step 5: Run the full retrieval suite to confirm no regressions**

```
npm run test:rag-retrieval
```
Expected: PASS (existing 101 after Task 3.3 + new 9 = 110).

- [ ] **Step 6: Commit**

```
git add electron/rag/retrieval/multiQueryRetriever.js electron/rag/retrieval/multiQueryRetriever.test.js
git commit -m "feat: retrieveMultiQuery orchestrates per-query hybrid + RRF + rerank"
```

---

## Task 3.5: Widen `performRAG` to accept `string | string[]`

**Files:**
- Modify: `electron/RagVector.js` (route to `retrieveMultiQuery` when array)
- Modify: `src/store/ragStore.js` (forward the array transparently)

The renderer-facing tuple shape `[Document, distance][]` stays unchanged. Single-string callers and single-element arrays both keep hitting `retrieveHybridCandidates` directly. Only arrays of length ≥ 2 invoke `retrieveMultiQuery` (which itself short-circuits length-1 arrays as a defense in depth).

Note: there are no unit tests for these wrapper layers — `RagVector.performRAG` requires a real LanceDB table and `ragStore.performRAG` lives in a Pinia store wired to `window.electronAPI`. We rely on the unit tests of `retrieveMultiQuery` (Task 3.4) plus the manual e2e in Task 3.8 to verify the integration.

- [ ] **Step 1: Modify `electron/RagVector.js`**

Locate the `performRAG` method (around line 249) and replace it with the dual-branch version:

```javascript
async performRAG(queryOrQueries, k, noteId = null, options = {}) {
  const queries = Array.isArray(queryOrQueries) ? queryOrQueries : [queryOrQueries]
  const strategyName = options.rerankStrategyName || 'heuristic'
  console.log(
    `执行RAG搜索，queries=${queries.length}, k=${k}${noteId ? `, noteId: ${noteId}` : ''}, strategy: ${strategyName}`,
  )
  try {
    const rerankStrategy = await this.resolveRerankStrategy(strategyName)

    let candidates, trace
    if (queries.length <= 1) {
      ({ candidates, trace } = await retrieveHybridCandidates({
        query: queries[0],
        k,
        noteId,
        table: this.table,
        embeddings: this.embeddings,
        keywordIndex: this.keywordIndex,
        rerank: true,
        rerankStrategy,
      }))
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

    this.lastRetrievalTrace = trace
    console.log(`RAG搜索完成（${trace.retriever}，${candidates.length} 个结果）`)

    return candidates.map((candidate) => [
      {
        pageContent: candidate.pageContent,
        metadata: candidate.metadata,
      },
      candidate.distance,
    ])
  } catch (error) {
    console.error('执行RAG搜索时出错：', error)
    throw error
  }
}
```

> Why `require()` inline rather than at top of file? `retrieveMultiQuery` is only used on the multi-query branch; lazy-requiring keeps the single-query path's startup cost identical to before. This matches the same lazy pattern used for `crossEncoderReranker` in `resolveRerankStrategy`.

- [ ] **Step 2: Modify `src/store/ragStore.js`**

Locate `performRAG` (around line 127) and widen the signature:

```javascript
async function performRAG(queryOrQueries, k = 5, noteId = null, options = {}) {
  if (!globalStore.isVectorStoreInitialized) {
    console.log('Vector store not initialized. Initializing...');
    await globalStore.initializeVectorStores();
  }

  const queryDescription = Array.isArray(queryOrQueries)
    ? `${queryOrQueries.length} queries`
    : `"${queryOrQueries}"`
  console.log(`Performing RAG ${queryDescription} with k=${k}${noteId ? ` for noteId=${noteId}` : ''}`);

  console.time('similaritySearch');
  const results = await window.electronAPI.performRAG(queryOrQueries, k, noteId, options);
  console.timeEnd('similaritySearch');

  console.log('Raw results:', results);

  if (!Array.isArray(results)) {
    console.error('Expected results to be an array, but got:', typeof results);
    return 'Error: Unexpected result format from RAG query';
  }

  console.log(`Retrieved ${results.length} results:`);
  const processedResults = results.map((result, index) => {
    if (!Array.isArray(result) || result.length !== 2) {
      console.error(`Unexpected format for result ${index}:`, result);
      return `[Error: Invalid result format] Unable to process this result`;
    }
    const [document, score] = result;
    return `[Score: ${score.toFixed(4)}] ${document.pageContent}`;
  });

  const combinedResults = processedResults.join('\n\n');

  //console.log('Combined results:', combinedResults);
  return results;
  //return combinedResults;
}
```

> The only behavioral changes: (a) signature widened to `queryOrQueries` + `options`; (b) the log line summarizes either a string or N queries; (c) `options` is forwarded to IPC. The IPC layer serializes both shapes transparently (Electron's structured clone handles plain JS values), so no preload changes needed.

- [ ] **Step 3: Verify both files parse**

```
node --check electron/RagVector.js && node --check src/store/ragStore.js
```
Expected: no output (success). `node --check` validates only syntax, not module resolution.

- [ ] **Step 4: Re-run all retrieval tests for safety**

```
npm run test:rag-retrieval
```
Expected: PASS (110, unchanged from end of Task 3.4 — we did not modify any tested module).

- [ ] **Step 5: Commit**

```
git add electron/RagVector.js src/store/ragStore.js
git commit -m "feat: performRAG accepts string | string[] for multi-query retrieval"
```

---

## Task 3.6: Wire `expandQuery` into `docChatStore.sendMessage`

**Files:**
- Modify: `src/store/docChatStore.js`

This is the final integration point. Renderer-only change; no new IPC, no preload changes. The expansion runs **after** `standaloneQuery` (so it expands the already-coreference-resolved question, not the raw user input) and **before** `performRAG`.

- [ ] **Step 1: Add the `expandQuery` import**

In `src/store/docChatStore.js`, locate the existing import:

```javascript
import { standaloneQuery } from '@/rag/query/standalone'
```

Add immediately below it:

```javascript
import { expandQuery } from '@/rag/query/expand'
```

- [ ] **Step 2: Insert `expandQuery` between `standaloneQuery` and `performRAG`**

Locate the `if (useRag)` branch inside `sendMessage` (around line 268). The current structure (after A2) is:

```javascript
if (useRag) {
  const standalone = await standaloneQuery({ ... })
  assistantMessage.standaloneQuery = standalone

  const queryForRetrieval = standalone.rewritten
  const results = await ragStore.performRAG(queryForRetrieval, 5, noteId)
  citations = toEvidenceList(results, { ... })
  ragInfo = citations.map((item) => ({ ... }))
  if (ragInfo.length) {
    assistantMessage.ragInfo = ragInfo
    assistantMessage.citations = citations
  }
}
```

Replace with:

```javascript
if (useRag) {
  const standalone = await standaloneQuery({
    question: content,
    history: toRaw(currentDocChat.value.messages).slice(0, -1),
    generate: async ({ messages }) => {
      const result = await generateChatCompletion({
        profile: currentChatProfile.value,
        messages,
      })
      return { text: result.fullContent ?? result.text ?? '' }
    },
  })
  assistantMessage.standaloneQuery = standalone

  const expansion = await expandQuery({
    question: standalone.rewritten,
    generate: async ({ messages }) => {
      const result = await generateChatCompletion({
        profile: currentChatProfile.value,
        messages,
      })
      return { text: result.fullContent ?? result.text ?? '' }
    },
  })
  assistantMessage.queryExpansion = expansion

  const queriesForRetrieval = expansion.queries
  const results = await ragStore.performRAG(queriesForRetrieval, 5, noteId)
  citations = toEvidenceList(results, {
    getNoteTitle: (retrievedNoteId) => noteStore.noteTreeMap[retrievedNoteId]?.title || 'Unknown Note',
  })
  ragInfo = citations.map((item) => ({
    ...item,
    score: item.score,
    preview: item.preview,
    content: item.content,
    noteId: item.noteId,
    noteTitle: item.noteTitle,
  }))
  if (ragInfo.length) {
    assistantMessage.ragInfo = ragInfo
    assistantMessage.citations = citations
  }
}
```

> Notes:
> - The keep-existing `standaloneQuery` block is shown verbatim above so the executor can replace the whole `if (useRag)` body in one edit. If the file has drifted (different argument order, additional flags), keep the surrounding code and only insert the `expandQuery` block + change the `performRAG` argument from `standalone.rewritten` to `expansion.queries`.
> - Generation is **unchanged**: `buildGroundedMessages({ history, question: content, evidence: citations })` later in the function still uses the raw `content`. Only retrieval sees the expansion.

- [ ] **Step 3: Verify the file parses**

```
node --check src/store/docChatStore.js
```
Expected: no output (success).

- [ ] **Step 4: Re-run the renderer-side rag suite**

```
npm run test:rag
```
Expected: PASS (54, unchanged — no test files touched).

- [ ] **Step 5: Re-run the retrieval suite (sanity)**

```
npm run test:rag-retrieval
```
Expected: PASS (110, unchanged — no electron-side files touched).

- [ ] **Step 6: Commit**

```
git add src/store/docChatStore.js
git commit -m "feat: docChat sendMessage expands query before RAG retrieval"
```

---

## Task 3.7: Documentation — research note 0.C

**Files:**
- Modify: `docs/reasearch/rag-infrastructure-optimization.md`

- [ ] **Step 1: Add a progress entry**

In `docs/reasearch/rag-infrastructure-optimization.md`, after the "0.B 多轮 standalone query 重写（A2 实施已落地）" section (and any sub-blocks underneath it), append:

```
### 0.C 多 query 改写检索（A3 实施已落地）

- `src/rag/query/expand.js` 提供 `expandQuery({ question, generate, count?, minLength?, now? })`，把单个（已经过 A2 standalone 改写的）问题扩展成 `count` 个语义相同但表述不同的改写，返回 `{ queries: [original, ...rewrites], rewrites, original, ms, skipped, error }`。`queries` 永远以原问题打头，长度 ≥ 1。
- `electron/rag/retrieval/multiQueryRetriever.js` 提供 `retrieveMultiQuery({ queries, k, noteId, table, embeddings, keywordIndex, rerankStrategy?, questionId?, now? })`，对每条 query 并行跑 `retrieveHybridCandidates({ rerank: false, k: 20 })`，再对 N 个 top-20 做二级 RRF 融合得到一个 top-20，最后用 `queries[0]` 作为 rerank query 跑一遍 rerank 输出 top-k。`queries.length === 1` 时短路直接调用 `retrieveHybridCandidates({ rerank: true })`，与既有单 query 路径字节等价。
- `electron/rag/retrieval/hybridRetriever.js#rrfFuse` 增加可选 `names` 参数：缺省时仍是 `['vector', 'keyword']`（兼容旧 trace），`multiQueryRetriever` 传入 `['q0', ..., 'qN-1']` 让 trace 的 `sourceRanks` 可读。
- `electron/RagVector.js#performRAG` 与 `src/store/ragStore.js#performRAG` 同步扩展为 `(queryOrQueries: string | string[], k, noteId?, options?)`。`length <= 1` 走老路，`length >= 2` 走 `retrieveMultiQuery`。返回的 `[Document, distance][]` 形状不变；renderer / IPC / preload 都不改。
- `src/store/docChatStore.js#sendMessage` 在 `useRag === true` 分支里，按 `standaloneQuery` → `expandQuery` → `performRAG(expansion.queries)` 顺序调用，并把 `expansion` 持久化到 `assistantMessage.queryExpansion`。生成阶段仍用 **原始用户 content**，UI 看到的依然是用户原文。
- 失败兜底：`expandQuery` 在 `generate` 抛错 / 返回空文本 / 解析不出非空改写时 fallback 到 `queries: [question]`，错误信息留在 `assistantMessage.queryExpansion.error`；`retrieveMultiQuery` 单 query 短路 + 任一 per-query 调用抛错 propagate（与 `retrieveHybridCandidates` 一致）。短问题（`length < minLength`，默认 12）跳过 LLM 调用直接返回 `[question]`。
- 不引入 cache、不改 LanceDB schema、不改 chunking / embedding，不引入 HyDE / decompose（v1 只做 rephrase 模式，留待 fixture 扩展后再迭代），不改 eval CLI（saturated 的 12 题 fixture 无法体现 multi-query 收益）。
- 单元测试：`src/rag/query/expand.test.js` 18 个（skip / parse / dedupe / fallback / prompt 结构 / count 注入），`electron/rag/retrieval/multiQueryRetriever.test.js` 9 个（empty 抛错 / 单 query 短路 / 多 query happy / rerank query 是 queries[0] / strategy 命名 / noteId 传播 / 错误传播 / perQueryTraces 形状），`hybridRetriever.test.js` 增 2 个（names 参数 + 默认兼容）。`RagVector` / `ragStore` / `docChatStore` 集成靠手动 e2e 验证（见下）。
- 延迟预算：每轮 RAG 现在约 2 次 LLM 调用（A2 + A3）+ 3× embed + 3× LanceDB scan + 3× keyword scan + 1× rerank。p95 单用户场景下从 ~2s 涨到 ~3-5s。可接受；若以后成为瓶颈，A2/A3 共用 lightweight model profile 即可。
```

- [ ] **Step 2: Commit**

```
git add docs/reasearch/rag-infrastructure-optimization.md
git commit -m "docs: multi-query expansion (A3) progress note"
```

---

## Task 3.8: Manual e2e verification

**Files:** none (read-only verification of the running app, then a doc append).

This is the human gate. Automated tests prove `expandQuery` + `retrieveMultiQuery` work in isolation; this confirms the whole chain — `docChatStore.sendMessage` → `expandQuery` → `ragStore.performRAG` → IPC → `RagVector.performRAG` → `retrieveMultiQuery` → renderer evidence list — works against a real chat model and a real LanceDB.

If the worktree's symlinked `node_modules` makes `electron:dev` unhappy, run from the main worktree post-merge instead. The behavior to verify is identical.

- [ ] **Step 1: Build conditions**

Make sure:

- The local app builds and runs (`npm run electron:dev` from the worktree, or post-merge from the main repo).
- A chat profile is configured in settings (any provider; needs to actually be reachable).
- The notes index has at least one note and the LanceDB profile is up to date (verify via `getRagIndexStatus` from devtools or storage settings UI).

- [ ] **Step 2: Send a long, multi-clause question with useRag**

In the running app, open a doc chat with `useRag` enabled. Send a question that benefits from paraphrasing — e.g.:

```
bge-m3 在中英文混合场景下相对 e5 的优势是什么，又有哪些场景不如 e5？
```

Open DevTools (Cmd+Opt+I), then:

```javascript
const { useDocChatStore } = await import('/src/store/docChatStore.js')
const store = useDocChatStore()
const last = store.currentDocChat?.messages?.at(-1)
console.log('queryExpansion:', last?.queryExpansion)
console.log('standaloneQuery:', last?.standaloneQuery)
console.log('citations:', last?.citations)
```

Verify:

- `queryExpansion.original === standaloneQuery.rewritten` (expansion happens on top of the standalone-rewritten query).
- `queryExpansion.queries.length === 3` (1 original + 2 rewrites by default).
- `queryExpansion.rewrites.length === 2`.
- `queryExpansion.skipped === false` and `queryExpansion.error === null`.
- The `citations` list is non-empty (assuming notes contain related content).

- [ ] **Step 3: Verify the short-question skip path**

Send a short question (length < 12 characters), e.g.:

```
e5 是什么？
```

Inspect `last.queryExpansion`:

- `skipped === true`.
- `queries === [question]`, `rewrites === []`, `error === null`.
- LLM was **not** called for expansion (only A2's standalone might have been called, depending on history).

- [ ] **Step 4: Verify the single-query short-circuit path is byte-equivalent**

Send a question that is long enough to trigger expansion, but in a fresh chat (no history). The `queryExpansion` should still produce 3 queries; `RagVector.performRAG` should route through `retrieveMultiQuery`, which fans out to 3 hybrid calls.

To compare against the single-query baseline manually: temporarily change `expansion.queries` to `[expansion.original]` in DevTools (or comment out the `expandQuery` call locally) and confirm the answer quality and citations against the multi-query version on the same question. (This is the "win/lose/tie" qualitative read described in the spec; record observations in step 5.)

- [ ] **Step 5: Capture observations into the research doc**

In `docs/reasearch/rag-infrastructure-optimization.md`, under the 0.C section added in Task 3.7, append a sub-block:

```
**Manual e2e（2026-05-07）：**

| 场景 | 原 question | rewrites（实测） | 多 query 检索新增命中？ | 用时 (ms) |
|---|---|---|---|---|
| 长多子句 | bge-m3 在中英文混合场景下相对 e5 的优势是什么，又有哪些场景不如 e5？ | <填> | <Y/N，举例> | <填> |
| 词汇错配 | 如何让本地知识库回答得更准 | <填> | <Y/N> | <填> |
| 短问题（应 skip） | e5 是什么？ | （skipped） | N/A | 0 |
| 已独立单 query | bge-m3 适合中文吗？ | <填，预期≥1 个不同改写> | <Y/N> | <填> |

观察：
- `queryExpansion.ms` 平均 <填> ms（取决于 chat profile 模型与网络）。
- `retrieveMultiQuery` 端到端 `trace.timings.totalMs`（在 `lastRetrievalTrace` 上）平均 <填> ms。
- 多 query 相对单 query 是否带来 citations 上的可观察差异：<填观察>。

如果发现重写质量不达预期（鬼扯改写、改写偏离原意、把"问句"改成"陈述句"等），下一步是在 prompt 中加 1-2 个 few-shot 例子（v2 调优）；当前 prompt 仅有规则列表无示例。
```

- [ ] **Step 6: Commit observations**

```
git add docs/reasearch/rag-infrastructure-optimization.md
git commit -m "docs: A3 manual e2e observations against real chat model"
```

> If e2e cannot be run locally (no notes indexed, no LLM credentials, no Electron build), record that limitation in the doc and mark this task as deferred. The unit tests are sufficient to merge; e2e is a quality gate, not a release gate.

---

## Self-Review

Per superpowers/writing-plans self-review checklist:

**1. Spec coverage** — Every section maps to a task:

| Spec section | Task |
|---|---|
| Goal: `expandQuery` contract + invariants | 3.1 (skip / happy / parse / dedupe), 3.2 (failure / dupes-only / prompt / count) |
| Goal: `retrieveMultiQuery` orchestration | 3.4 |
| Architecture: `expandQuery` ESM at `src/rag/query/expand.js` | 3.1 |
| Architecture: `retrieveMultiQuery` CJS + lazy require | 3.4, 3.5 |
| Architecture: `performRAG(string \| string[])` widening | 3.5 |
| Architecture: `docChatStore` integration | 3.6 |
| Function contract: `expandQuery` invariants (queries[0]===question, queries.length>=1, rewrites excludes original, dedupe case-insensitive, skipped vs error) | 3.1 + 3.2 testing matrix |
| Function contract: `retrieveMultiQuery` invariants (empty rejected, length=1 short-circuit, retriever name pattern, candidates.length<=k) | 3.4 testing matrix |
| Function contract: `performRAG` widened signature | 3.5 |
| Prompt template (system+user, count in system, "改写：" trailing) | 3.1 (system const), 3.2 (structure assertion) |
| Parsing the LLM response (bullets / numbers / quotes / dedupe) | 3.1 (parse + dedupe tests) |
| RRF generalization (`names` param, default unchanged) | 3.3 |
| Failure modes & fallbacks (empty / short / throws / empty parse / all-dupes / empty-queries / single short-circuit / per-query throw) | 3.1, 3.2, 3.4 |
| Testing strategy: `expand.test.js` matrix | 3.1 + 3.2 (18 tests cover all 14 spec rows) |
| Testing strategy: `multiQueryRetriever.test.js` matrix | 3.4 (9 tests cover all 9 spec rows) |
| Testing strategy: `RagVector.performRAG` widening | 3.5 (no unit; relies on 3.4 + 3.8) |
| Acceptance 1 `npm run test:rag` ≥ 50 | end of 3.2 (≥54) |
| Acceptance 2 `npm run test:rag-retrieval` ≥ 99 + new | end of 3.4 (≥110) |
| Acceptance 3 `expandQuery` integrated into `sendMessage` | 3.6 |
| Acceptance 4 `assistantMessage.queryExpansion` populated | 3.6 + 3.8 verification |
| Acceptance 5 CLI smoke (mock generate) | 3.1 happy path test acts as the smoke (mock generate) |
| Acceptance 6 manual e2e | 3.8 |
| Acceptance 7 research doc updated | 3.7 |

**2. Placeholder scan** — No "TBD", "implement later", or unfilled code in steps. The Task 3.8 e2e table has `<填>` placeholders intentionally — they are runtime observations the executor records.

**3. Type consistency** —

- `expandQuery` parameter shape (`{ question, generate, count?, minLength?, now? }`) consistent across 3.1, 3.2, 3.6.
- `expandQuery` return shape (`{ queries, rewrites, original, ms, skipped, error }`) consistent across 3.1, 3.2, 3.6, 3.8.
- `generate` argument shape (`async ({ messages }) => { text }`) consistent with A2's `standaloneQuery` and reused in 3.6.
- `retrieveMultiQuery` parameter shape and return shape consistent across 3.4, 3.5.
- `rrfFuse(rankedLists, { c, k, names })` consistent across 3.3 (definition), 3.4 (call site).
- `performRAG(queryOrQueries, k, noteId, options)` consistent across 3.5 (`RagVector` + `ragStore`) and 3.6 (caller).
- Trace `retriever` field naming: `'multi-query'` for heuristic, `'multi-query-${strategy.name}'` otherwise — consistent with `hybrid` / `hybrid-${name}` convention used in `retrieveHybridCandidates`.
- `assistantMessage.queryExpansion` shape consistent between 3.6 (writes) and 3.8 (reads).

**4. Project conventions** —

- ESM (`import` / `export`) for `src/rag/**`, matching `src/rag/query/standalone.js`: ✅
- CommonJS (`require` / `module.exports`) for `electron/rag/**`, matching siblings: ✅
- `node:test` + `node:assert/strict`, sibling `.test.js`: ✅
- Conventional commits: ✅
- Globs covered by `npm run test:rag` (`src/rag/**`) and `npm run test:rag-retrieval` (`electron/rag/**`): ✅
- Lazy `require()` for `multiQueryRetriever` inside `RagVector.performRAG` mirrors `crossEncoderReranker` lazy loading: ✅

---

## Execution

Inline execution begins immediately after this plan commit, on branch `feature/rag-multi-query-expansion`. Tasks 3.1 → 3.7 are sequential (3.6 depends on 3.1+3.5; 3.5 depends on 3.4; 3.4 depends on 3.3). Task 3.8 (manual e2e) can be deferred until the user runs the app.
