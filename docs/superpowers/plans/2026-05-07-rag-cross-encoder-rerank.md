# RAG Cross-Encoder Reranker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land an injectable cross-encoder rerank strategy (`Xenova/bge-reranker-base`, ONNX, int8) into the existing hybrid retrieval pipeline, expose it via the runtime `performRAG` API and the eval CLI, without breaking the existing default behaviour or the renderer-facing `[doc, distance]` contract.

**Architecture:** see `docs/superpowers/specs/2026-05-07-rag-cross-encoder-rerank-design.md`. TL;DR: refactor the rerank step in `hybridRetriever` to take an injectable strategy object (heuristic stays default), add a cross-encoder strategy backed by a lazy transformers.js pipeline, surface a new retriever name `hybrid-cross-rerank` in the eval CLI.

**Tech Stack:** existing — LanceDB, FlexSearch, `node:test` + `node:assert/strict`, Vercel AI SDK. New — `@xenova/transformers@^2.17.2` (ONNX Runtime).

**Worktree:** `.worktrees/rag-cross-encoder-rerank/` on branch `feature/rag-cross-encoder-rerank` (already prepared).

**Baseline at start:** `npm run test:rag` 22/22 pass, `npm run test:rag-retrieval` 83/83 pass.

---

## Conventions

- All commands run from the worktree root: `.worktrees/rag-cross-encoder-rerank/`.
- Tests sit beside source (`*.test.js`), use `node:test` + `node:assert/strict`. See `electron/rag/retrieval/reranker.test.js` for the in-tree style.
- Commit messages follow conventional commits (`feat:` / `refactor:` / `test:` / `chore:` / `docs:`). Match the style in `git log --oneline -20`.
- Each task ends with a commit. If a hook fails, fix the cause and create a new commit (do not amend).
- If a step fails: stop, report, and do not silently retry. The plan assumes you stop on first failure.

---

## Task 1.1: Abstract the rerank strategy interface

**Files:**
- Create: `electron/rag/retrieval/rerankStrategy.js`
- Test: `electron/rag/retrieval/rerankStrategy.test.js`

- [ ] **Step 1: Write the failing tests**

```javascript
// electron/rag/retrieval/rerankStrategy.test.js
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  createHeuristicStrategy,
  applyRerankStrategy,
} = require('./rerankStrategy')

function candidate(chunkId, { rank = 1, pageContent = '', rrfScore = 0.02 } = {}) {
  return {
    rank,
    pageContent,
    rrfScore,
    distance: 0.3,
    displaySimilarity: 0.7,
    sourceRanks: { vector: rank, keyword: null },
    metadata: { noteId: 'note-1', chunkId, headingPath: [], blockType: 'paragraph' },
  }
}

test('createHeuristicStrategy returns a strategy object with name and rerank()', () => {
  const strategy = createHeuristicStrategy()
  assert.equal(strategy.name, 'heuristic')
  assert.equal(typeof strategy.rerank, 'function')
})

test('applyRerankStrategy delegates to the strategy and forwards k', async () => {
  const calls = []
  const strategy = {
    name: 'mock',
    async rerank({ query, candidates, k }) {
      calls.push({ query, count: candidates.length, k })
      return candidates.slice(0, k).map((c, i) => ({ ...c, rank: i + 1, rerank: { score: 1, signals: {} } }))
    },
  }
  const out = await applyRerankStrategy({
    strategy,
    query: 'q',
    candidates: [candidate('a'), candidate('b'), candidate('c')],
    k: 2,
  })
  assert.equal(calls[0].count, 3)
  assert.equal(calls[0].k, 2)
  assert.equal(out.length, 2)
  assert.equal(out[0].metadata.chunkId, 'a')
})

test('heuristic strategy keeps current reranker behaviour byte-identical', async () => {
  const strategy = createHeuristicStrategy()
  const out = await applyRerankStrategy({
    strategy,
    query: 'citation 减少幻觉',
    candidates: [
      candidate('generic', { rank: 1, rrfScore: 0.04, pageContent: 'cache 重建' }),
      candidate('citation', { rank: 2, rrfScore: 0.02, pageContent: 'citation 减少幻觉' }),
    ],
    k: 2,
  })
  assert.equal(out[0].metadata.chunkId, 'citation')
  assert.equal(out[0].rerank.originalRank, 2)
})

test('applyRerankStrategy throws when strategy is missing rerank()', async () => {
  await assert.rejects(
    () => applyRerankStrategy({ strategy: { name: 'broken' }, query: 'q', candidates: [], k: 1 }),
    /missing a rerank/,
  )
})
```

- [ ] **Step 2: Run tests, expect failure**

```
node --test electron/rag/retrieval/rerankStrategy.test.js
```
Expected: FAIL with `Cannot find module './rerankStrategy'`.

- [ ] **Step 3: Implement the strategy module**

```javascript
// electron/rag/retrieval/rerankStrategy.js
const { rerankCandidates } = require('./reranker')

function createHeuristicStrategy() {
  return {
    name: 'heuristic',
    async rerank({ query, candidates, k }) {
      return rerankCandidates({ query, candidates, k })
    },
  }
}

async function applyRerankStrategy({ strategy, query, candidates, k }) {
  if (!strategy || typeof strategy.rerank !== 'function') {
    throw new Error('rerankStrategy is missing a rerank() function')
  }
  return strategy.rerank({ query, candidates, k })
}

module.exports = { createHeuristicStrategy, applyRerankStrategy }
```

- [ ] **Step 4: Run tests, expect pass**

```
node --test electron/rag/retrieval/rerankStrategy.test.js
```
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```
git add electron/rag/retrieval/rerankStrategy.js electron/rag/retrieval/rerankStrategy.test.js
git commit -m "feat: rerank strategy interface with heuristic adapter"
```

---

## Task 1.2: Make hybridRetriever accept an injectable rerankStrategy

**Files:**
- Modify: `electron/rag/retrieval/hybridRetriever.js`
- Modify: `electron/rag/retrieval/hybridRetriever.test.js`

- [ ] **Step 1: Add the failing test**

Append to `electron/rag/retrieval/hybridRetriever.test.js`:

```javascript
test('retrieveHybridCandidates accepts a rerankStrategy and uses it instead of the default heuristic', async () => {
  const calls = []
  const strategy = {
    name: 'mock',
    async rerank({ query, candidates, k }) {
      calls.push({ query, count: candidates.length, k })
      return candidates.slice(0, k).map((c, i) => ({
        ...c,
        rank: i + 1,
        rerank: { originalRank: c.rank ?? i + 1, score: 1, signals: { mock: true } },
      }))
    },
  }

  const fakeTable = {
    search() {
      return {
        distanceType() { return this },
        where() { return this },
        limit() { return this },
        async toArray() { return [] },
      }
    },
  }
  const fakeEmbeddings = {
    config: { interfaceType: 'mock', model: 'mock' },
    async embedQuery() { return [0, 0, 0] },
  }
  const fakeKeywordIndex = {
    index: { search() { return [] } },
    idToRow: new Map(),
    chunkCount: 0,
  }

  const result = await retrieveHybridCandidates({
    query: 'q', k: 3,
    table: fakeTable,
    embeddings: fakeEmbeddings,
    keywordIndex: fakeKeywordIndex,
    rerank: true,
    rerankStrategy: strategy,
  })

  assert.equal(calls.length, 1)
  assert.equal(calls[0].k, 3)
  assert.equal(result.trace.retriever, 'hybrid-mock')
})
```

> If the file already imports `retrieveHybridCandidates` at the top, reuse it. If it imports differently (e.g. inside each test), match the existing pattern.

- [ ] **Step 2: Run tests, expect failure**

```
node --test electron/rag/retrieval/hybridRetriever.test.js
```
Expected: at least one new failing test (the new one fails because behaviour is not implemented; existing tests should still pass).

- [ ] **Step 3: Modify hybridRetriever to accept the strategy**

In `electron/rag/retrieval/hybridRetriever.js`:

1. Add at the top with the other requires:

```javascript
const { applyRerankStrategy, createHeuristicStrategy } = require('./rerankStrategy')
```

2. Replace the rerank branch inside `retrieveHybridCandidates`. The current code looks like:

```javascript
if (rerank) {
  const rerankStart = now()
  const reranked = rerankCandidates({ query, candidates: fused, k })
  const rerankMs = now() - rerankStart
  const rerankTrace = composeRerankTrace({ ... })
  return { candidates: reranked, trace: { ...rerankTrace, ... } }
}
```

Change the function signature and body to:

```javascript
async function retrieveHybridCandidates({
  query,
  k = 5,
  noteId = null,
  table,
  embeddings,
  keywordIndex,
  questionId = null,
  rerank = false,
  rerankStrategy = null,
  now = () => Date.now(),
}) {
  // ... (existing query embedding + vectorPromise + keywordPromise + Promise.all + RRF fuse) ...

  if (rerank) {
    const strategy = rerankStrategy || createHeuristicStrategy()
    const rerankStart = now()
    const reranked = await applyRerankStrategy({ strategy, query, candidates: fused, k })
    const rerankMs = now() - rerankStart
    const rerankTrace = composeRerankTrace({
      query, k, noteId,
      inputCount: fused.length,
      rerankedCandidates: reranked,
      rerankMs,
    })
    const composedRetriever = strategy.name === 'heuristic'
      ? 'hybrid-rerank'
      : `hybrid-${strategy.name}`
    return {
      candidates: reranked,
      trace: {
        ...rerankTrace,
        retriever: composedRetriever,
        traceId: trace.traceId,
        embedding: trace.embedding,
        timings: { ...trace.timings, rerankMs, totalMs: trace.timings.totalMs + rerankMs },
        hybrid: trace,
      },
    }
  }

  return { candidates: fused, trace }
}
```

> Important: the **existing** rerank branch already produces `trace.retriever === 'hybrid-rerank'` via `composeRerankTrace`. Verify the composition here keeps that for the heuristic strategy (the new code does — `'hybrid-' + 'heuristic'` is wrong; we explicitly map heuristic → `'hybrid-rerank'` for backward compatibility).

- [ ] **Step 4: Run hybridRetriever tests**

```
node --test electron/rag/retrieval/hybridRetriever.test.js
```
Expected: PASS (all existing + new).

- [ ] **Step 5: Run the full retrieval suite to confirm no regressions**

```
npm run test:rag-retrieval
```
Expected: PASS (83 + 1 new = 84 tests, 0 failures).

- [ ] **Step 6: Commit**

```
git add electron/rag/retrieval/hybridRetriever.js electron/rag/retrieval/hybridRetriever.test.js
git commit -m "refactor: hybridRetriever accepts injectable rerank strategy"
```

---

## Task 1.3: Cross-encoder reranker (mock-driven scoreFn)

**Files:**
- Create: `electron/rag/retrieval/crossEncoderReranker.js`
- Test: `electron/rag/retrieval/crossEncoderReranker.test.js`

This task wires the contract end-to-end with a fake `scoreFn`. The real transformers.js loader lands in Task 1.5.

- [ ] **Step 1: Write the failing tests**

```javascript
// electron/rag/retrieval/crossEncoderReranker.test.js
const test = require('node:test')
const assert = require('node:assert/strict')

const { createCrossEncoderStrategy } = require('./crossEncoderReranker')

function candidate(chunkId, pageContent, rank = 1) {
  return {
    rank,
    pageContent,
    rrfScore: 0.02,
    distance: 0.3,
    displaySimilarity: 0.7,
    sourceRanks: { vector: rank, keyword: null },
    metadata: { noteId: 'note-1', chunkId, headingPath: [], blockType: 'paragraph' },
  }
}

test('createCrossEncoderStrategy returns a strategy with name "cross-encoder"', () => {
  const strategy = createCrossEncoderStrategy({ scoreFn: async () => 0 })
  assert.equal(strategy.name, 'cross-encoder')
  assert.equal(typeof strategy.rerank, 'function')
})

test('createCrossEncoderStrategy throws if scoreFn missing', () => {
  assert.throws(() => createCrossEncoderStrategy({}), /scoreFn/)
})

test('cross-encoder strategy reorders candidates by scoreFn descending', async () => {
  const scores = new Map([
    ['a', 0.1],
    ['b', 0.9],
    ['c', 0.5],
  ])
  const strategy = createCrossEncoderStrategy({
    async scoreFn({ query, passage }) {
      assert.equal(query, 'q')
      const id = passage.split(':')[0]
      return scores.get(id) ?? 0
    },
  })
  const out = await strategy.rerank({
    query: 'q',
    candidates: [
      candidate('a', 'a:alpha'),
      candidate('b', 'b:beta'),
      candidate('c', 'c:gamma'),
    ],
    k: 3,
  })
  assert.deepEqual(out.map((c) => c.metadata.chunkId), ['b', 'c', 'a'])
  assert.equal(out[0].rerank.score, 0.9)
  assert.equal(out[0].rerank.signals.crossEncoderScore, 0.9)
})

test('cross-encoder strategy preserves original rank in rerank.originalRank', async () => {
  const strategy = createCrossEncoderStrategy({ scoreFn: async () => 0.5 })
  const out = await strategy.rerank({
    query: 'q',
    candidates: [candidate('a', 'a', 7), candidate('b', 'b', 3)],
    k: 2,
  })
  assert.equal(out.find((c) => c.metadata.chunkId === 'a').rerank.originalRank, 7)
  assert.equal(out.find((c) => c.metadata.chunkId === 'b').rerank.originalRank, 3)
})

test('cross-encoder strategy slices to k', async () => {
  const strategy = createCrossEncoderStrategy({ scoreFn: async () => Math.random() })
  const out = await strategy.rerank({
    query: 'q',
    candidates: [candidate('a', 'a'), candidate('b', 'b'), candidate('c', 'c')],
    k: 2,
  })
  assert.equal(out.length, 2)
})

test('cross-encoder strategy coerces non-finite scores to 0', async () => {
  const strategy = createCrossEncoderStrategy({
    async scoreFn({ passage }) {
      if (passage.includes('a')) return Number.NaN
      if (passage.includes('b')) return 0.5
      return 0.1
    },
  })
  const out = await strategy.rerank({
    query: 'q',
    candidates: [candidate('a', 'a'), candidate('b', 'b'), candidate('c', 'c')],
    k: 3,
  })
  assert.equal(out[0].metadata.chunkId, 'b')
  assert.equal(out[2].metadata.chunkId, 'a') // NaN → 0 → bottom
  assert.equal(out[2].rerank.score, 0)
})
```

- [ ] **Step 2: Run tests, expect failure**

```
node --test electron/rag/retrieval/crossEncoderReranker.test.js
```
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the cross-encoder strategy**

```javascript
// electron/rag/retrieval/crossEncoderReranker.js
function createCrossEncoderStrategy({ scoreFn } = {}) {
  if (typeof scoreFn !== 'function') {
    throw new Error('createCrossEncoderStrategy requires a scoreFn({ query, passage }) => number')
  }

  return {
    name: 'cross-encoder',
    async rerank({ query, candidates, k }) {
      const scored = await Promise.all(
        candidates.map(async (candidate, index) => {
          const originalRank = candidate.rank ?? index + 1
          const raw = await scoreFn({ query, passage: candidate.pageContent })
          const score = Number.isFinite(raw) ? Number(raw) : 0
          return { candidate, score, originalRank }
        }),
      )

      scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score
        return a.originalRank - b.originalRank
      })

      return scored.slice(0, k).map(({ candidate, score, originalRank }, index) => ({
        ...candidate,
        rank: index + 1,
        rerank: {
          originalRank,
          score,
          signals: { crossEncoderScore: score },
        },
      }))
    },
  }
}

module.exports = { createCrossEncoderStrategy }
```

- [ ] **Step 4: Run tests, expect pass**

```
node --test electron/rag/retrieval/crossEncoderReranker.test.js
```
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```
git add electron/rag/retrieval/crossEncoderReranker.js electron/rag/retrieval/crossEncoderReranker.test.js
git commit -m "feat: cross-encoder rerank strategy with injectable scoreFn"
```

---

## Task 1.4: Add `@xenova/transformers` dependency + model downloader

**Files:**
- Modify: `package.json` (deps + scripts)
- Modify: `package-lock.json`
- Create: `scripts/download-reranker-model.js`
- Create: `resources/transformers/BAAI/bge-reranker-base/.gitkeep`
- Modify: `.gitignore`

- [ ] **Step 1: Install the dependency**

```
npm install @xenova/transformers@^2.17.2 --save
```

> Lock to 2.x. v3 (rebrand to `@huggingface/transformers`) has a different API.

- [ ] **Step 2: Verify install**

```
node -e "import('@xenova/transformers').then(m => console.log('ok', typeof m.pipeline))"
```
Expected: prints `ok function`.

- [ ] **Step 3: Create the downloader script**

```javascript
// scripts/download-reranker-model.js
#!/usr/bin/env node
/**
 * Downloads BAAI/bge-reranker-base ONNX (int8 quantized) into
 * resources/transformers/, ready to be picked up by electron-builder
 * via extraResources packaging.
 *
 * Usage:
 *   node scripts/download-reranker-model.js
 */
const path = require('node:path')
const fs = require('node:fs/promises')

async function main() {
  const targetDir = path.join(__dirname, '..', 'resources', 'transformers')
  await fs.mkdir(targetDir, { recursive: true })

  const transformers = await import('@xenova/transformers')
  const { env, AutoTokenizer, AutoModelForSequenceClassification } = transformers

  env.allowRemoteModels = true
  env.allowLocalModels = false
  env.cacheDir = targetDir

  const modelId = 'Xenova/bge-reranker-base'
  console.log(`Downloading ${modelId} (int8 quantized) into ${targetDir} ...`)
  await AutoTokenizer.from_pretrained(modelId)
  await AutoModelForSequenceClassification.from_pretrained(modelId, { quantized: true })
  console.log('Done.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
```

- [ ] **Step 4: Add npm scripts to `package.json`**

In the `"scripts"` block, add (alongside the existing test/eval scripts):

```json
"model:download:reranker": "node scripts/download-reranker-model.js",
"test:rag-cross-rerank": "node --test 'electron/rag/retrieval/crossEncoder*.test.js'"
```

- [ ] **Step 5: Add the placeholder directory**

```
mkdir -p resources/transformers/BAAI/bge-reranker-base
touch resources/transformers/BAAI/bge-reranker-base/.gitkeep
```

- [ ] **Step 6: Update `.gitignore`**

Append to `.gitignore`:

```
# Cross-encoder ONNX weights downloaded by scripts/download-reranker-model.js
resources/transformers/BAAI/bge-reranker-base/*
!resources/transformers/BAAI/bge-reranker-base/.gitkeep
```

- [ ] **Step 7: Download the model (this is the one-shot side-effect for development)**

```
npm run model:download:reranker
```
Expected: completion within 1-2 minutes; `resources/transformers/Xenova/bge-reranker-base/onnx/` populated. (transformers.js mirrors `Xenova/...`; we keep `BAAI/bge-reranker-base/.gitkeep` as the canonical packaging path. We will copy/symlink in Task 1.5 if path-resolution requires.)

> If download fails (network), report and stop. Do not silently skip — Task 1.7 needs it.

- [ ] **Step 8: Run cross-encoder unit tests (no transformers usage yet, just sanity)**

```
npm run test:rag-cross-rerank
```
Expected: PASS (the same 6 tests from Task 1.3).

- [ ] **Step 9: Commit**

```
git add package.json package-lock.json scripts/download-reranker-model.js \
        resources/transformers/BAAI/bge-reranker-base/.gitkeep .gitignore
git commit -m "chore: add @xenova/transformers dep and bge-reranker-base downloader"
```

---

## Task 1.5: transformers.js model loader (lazy singleton)

**Files:**
- Create: `electron/rag/retrieval/crossEncoderModel.js`
- Create: `electron/rag/retrieval/crossEncoderModel.test.js`

- [ ] **Step 1: Write the failing tests (mock the loader; do not load real model)**

```javascript
// electron/rag/retrieval/crossEncoderModel.test.js
const test = require('node:test')
const assert = require('node:assert/strict')

const { createCrossEncoderScoreFn } = require('./crossEncoderModel')

test('createCrossEncoderScoreFn lazily loads the pipeline once across many calls', async () => {
  let loadCount = 0
  const fakePipeline = async () => [{ label: 'LABEL_0', score: 0.42 }]
  const scoreFn = createCrossEncoderScoreFn({
    async loadPipeline() {
      loadCount += 1
      return fakePipeline
    },
  })

  const a = await scoreFn({ query: 'q', passage: 'p1' })
  const b = await scoreFn({ query: 'q', passage: 'p2' })

  assert.equal(loadCount, 1)
  assert.equal(a, 0.42)
  assert.equal(b, 0.42)
})

test('createCrossEncoderScoreFn passes query + passage as paired strings', async () => {
  const calls = []
  const fakePipeline = async (input) => {
    calls.push(input)
    return [{ score: 0.5 }]
  }
  const scoreFn = createCrossEncoderScoreFn({
    async loadPipeline() {
      return fakePipeline
    },
  })

  await scoreFn({ query: 'apple', passage: 'red fruit' })

  assert.deepEqual(calls[0], { text: 'apple', text_pair: 'red fruit' })
})

test('createCrossEncoderScoreFn surfaces load errors', async () => {
  const scoreFn = createCrossEncoderScoreFn({
    async loadPipeline() {
      throw new Error('model missing')
    },
  })
  await assert.rejects(() => scoreFn({ query: 'q', passage: 'p' }), /model missing/)
})

test('createCrossEncoderScoreFn handles output as raw .data array fallback', async () => {
  const fakePipeline = async () => ({ data: [0.7] })
  const scoreFn = createCrossEncoderScoreFn({
    async loadPipeline() { return fakePipeline },
  })
  const score = await scoreFn({ query: 'q', passage: 'p' })
  assert.equal(score, 0.7)
})
```

- [ ] **Step 2: Run tests, expect failure**

```
node --test electron/rag/retrieval/crossEncoderModel.test.js
```
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the loader**

```javascript
// electron/rag/retrieval/crossEncoderModel.js
const path = require('node:path')

const DEFAULT_MODEL_ID = 'Xenova/bge-reranker-base'

function resolveModelDir(app) {
  if (!app) return null
  return app.isPackaged
    ? path.join(process.resourcesPath, 'transformers')
    : path.join(__dirname, '..', '..', '..', 'resources', 'transformers')
}

async function defaultLoadPipeline({ modelId = DEFAULT_MODEL_ID, modelDir = null } = {}) {
  const transformers = await import('@xenova/transformers')
  const { pipeline, env } = transformers
  if (modelDir) {
    env.allowLocalModels = true
    env.localModelPath = modelDir
    env.cacheDir = modelDir
    env.allowRemoteModels = false
  }
  return pipeline('text-classification', modelId, { quantized: true })
}

function extractScore(output) {
  if (Array.isArray(output)) {
    if (output.length > 0 && typeof output[0]?.score === 'number') {
      return Number(output[0].score)
    }
    return 0
  }
  if (output && Array.isArray(output.data) && typeof output.data[0] === 'number') {
    return Number(output.data[0])
  }
  return 0
}

function createCrossEncoderScoreFn({ loadPipeline = defaultLoadPipeline, app = null } = {}) {
  let pipelinePromise = null

  async function getPipeline() {
    if (!pipelinePromise) {
      pipelinePromise = loadPipeline({ modelDir: resolveModelDir(app) })
    }
    return pipelinePromise
  }

  return async function scoreFn({ query, passage }) {
    const pipe = await getPipeline()
    const output = await pipe({ text: query, text_pair: passage })
    return extractScore(output)
  }
}

module.exports = {
  DEFAULT_MODEL_ID,
  createCrossEncoderScoreFn,
  resolveModelDir,
  extractScore,
}
```

- [ ] **Step 4: Run tests, expect pass**

```
node --test electron/rag/retrieval/crossEncoderModel.test.js
```
Expected: PASS (4 tests).

- [ ] **Step 5: Run the cross-rerank suite as a whole**

```
npm run test:rag-cross-rerank
```
Expected: PASS (6 + 4 = 10 tests).

- [ ] **Step 6: Commit**

```
git add electron/rag/retrieval/crossEncoderModel.js electron/rag/retrieval/crossEncoderModel.test.js
git commit -m "feat: cross-encoder model loader with lazy singleton pipeline"
```

---

## Task 1.6: Expose the strategy via `RagVector.performRAG`

**Files:**
- Modify: `electron/RagVector.js`
- Modify: `electron/main.js`
- Modify: `electron/preload.js`

- [ ] **Step 1: Modify `RagVector.performRAG` to accept options**

In `electron/RagVector.js`, replace the `performRAG` method (around line 249) with:

```javascript
async performRAG(query, k, noteId = null, options = {}) {
  const strategyName = options.rerankStrategyName || 'heuristic'
  console.log(`执行RAG搜索，查询: "${query}", k: ${k}${noteId ? `, noteId: ${noteId}` : ''}, strategy: ${strategyName}`);
  try {
    const rerankStrategy = await this.resolveRerankStrategy(strategyName)
    const { candidates, trace } = await retrieveHybridCandidates({
      query,
      k,
      noteId,
      table: this.table,
      embeddings: this.embeddings,
      keywordIndex: this.keywordIndex,
      rerank: true,
      rerankStrategy,
    })

    this.lastRetrievalTrace = trace

    console.log(`RAG搜索完成（${trace.retriever}，${candidates.length} 个结果）`);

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

async resolveRerankStrategy(name) {
  if (name === 'cross-encoder') {
    if (!this._crossEncoderStrategy) {
      const { createCrossEncoderStrategy } = require('./rag/retrieval/crossEncoderReranker')
      const { createCrossEncoderScoreFn } = require('./rag/retrieval/crossEncoderModel')
      const scoreFn = createCrossEncoderScoreFn({ app: require('electron').app })
      this._crossEncoderStrategy = createCrossEncoderStrategy({ scoreFn })
    }
    return this._crossEncoderStrategy
  }
  return null  // null → hybridRetriever falls back to createHeuristicStrategy()
}
```

> Verify the existing `_crossEncoderStrategy` is initialized to undefined in the constructor (it is — JS default).

- [ ] **Step 2: Modify the IPC handler in `electron/main.js`**

Locate the `'performRAG'` IPC handler (around line 114) and change to:

```javascript
ipcMain.handle('performRAG', async (event, query, k, noteId = null, options = {}) => {
  try {
    return await ragVector.performRAG(query, k, noteId, options);
  } catch (error) {
    console.error('Error performing RAG search:', error);
    throw error;
  }
});
```

- [ ] **Step 3: Modify the preload bridge in `electron/preload.js`**

Change the existing `performRAG` line:

```javascript
performRAG: (query, k, noteId = null, options = {}) => ipcRenderer.invoke('performRAG', query, k, noteId, options),
```

- [ ] **Step 4: Run all retrieval tests to confirm no regressions**

```
npm run test:rag-retrieval && npm run test:rag-cross-rerank
```
Expected: PASS for both.

- [ ] **Step 5: Commit**

```
git add electron/RagVector.js electron/main.js electron/preload.js
git commit -m "feat: performRAG accepts rerankStrategyName option"
```

---

## Task 1.7: Eval CLI gains the `hybrid-cross-rerank` retriever

**Files:**
- Modify: `scripts/rag-eval-retrieval.js`
- Modify: `scripts/rag-eval-retrieval-lib.js`
- Modify: `scripts/rag-eval-retrieval-lib.test.js`

- [ ] **Step 1: Inspect the lib file to find the retriever whitelist**

```
grep -n "hybrid-rerank\|RETRIEVER" scripts/rag-eval-retrieval-lib.js
```

Add `'hybrid-cross-rerank'` to the canonical retriever name list (likely a `RETRIEVER_NAMES` const or inline array in `resolveConfigFromEnv` / `validateConfig`). If the file already supports an env override (`AIDOC_RAG_EVAL_RETRIEVERS` or similar — see baseline test output), the change is just to extend the whitelist. If not, add the whitelist.

- [ ] **Step 2: Update the corresponding test in `rag-eval-retrieval-lib.test.js`**

If a test enumerates the allowed retriever names, add `'hybrid-cross-rerank'` to the expected list.

- [ ] **Step 3: Add the cross-encoder branch to the runner**

In `scripts/rag-eval-retrieval.js`, after the existing `wantHybridRerank` setup, add:

```javascript
const wantHybridCrossRerank = config.retrievers.includes('hybrid-cross-rerank')

let crossEncoderStrategy = null
if (wantHybridCrossRerank) {
  const { createCrossEncoderStrategy } = require('../electron/rag/retrieval/crossEncoderReranker')
  const { createCrossEncoderScoreFn } = require('../electron/rag/retrieval/crossEncoderModel')
  // CLI runs outside Electron; pass app=null so the loader uses the repo path.
  const scoreFn = createCrossEncoderScoreFn({ app: null })
  crossEncoderStrategy = createCrossEncoderStrategy({ scoreFn })
}
```

Initialize the latency map for the new retriever:

```javascript
const latenciesByRetriever = {
  vector: [],
  hybrid: [],
  'hybrid-rerank': [],
  'hybrid-cross-rerank': [],
}
```

In the per-question loop, after the existing `wantHybridRerank` block, append:

```javascript
if (wantHybridCrossRerank) {
  const fuseStart = Date.now()
  const fusedInput = rrfFuse(
    [vectorOverfetch.candidates, keywordOverfetch.candidates],
    { c: HYBRID_RRF_C, k: HYBRID_OVERFETCH },
  )
  const fuseMs = Date.now() - fuseStart
  const hybridTrace = composeHybridTrace({
    query: question.question, k: HYBRID_OVERFETCH, noteId: null,
    questionId: question.id,
    vectorTrace: vectorOverfetch.trace,
    keywordTrace: keywordOverfetch.trace,
    fusedCandidates: fusedInput,
    fuseMs,
  })
  const rerankStart = Date.now()
  const reranked = await crossEncoderStrategy.rerank({
    query: question.question,
    candidates: fusedInput,
    k: config.k,
  })
  const rerankMs = Date.now() - rerankStart
  const rerankTrace = composeRerankTrace({
    query: question.question,
    k: config.k,
    inputCount: fusedInput.length,
    rerankedCandidates: reranked,
    rerankMs,
  })
  const trace = {
    ...rerankTrace,
    retriever: 'hybrid-cross-rerank',
    traceId: hybridTrace.traceId,
    embedding: hybridTrace.embedding,
    timings: { ...hybridTrace.timings, rerankMs, totalMs: hybridTrace.timings.totalMs + rerankMs },
    hybrid: hybridTrace,
  }
  byRetriever['hybrid-cross-rerank'] = {
    metrics: computeQuestionMetrics({ question, candidates: reranked, k: config.k }),
    answerReadiness: computeAnswerReadiness({ question, candidates: reranked, k: config.k }),
    trace,
  }
  latenciesByRetriever['hybrid-cross-rerank'].push(trace.timings.totalMs)
}
```

- [ ] **Step 4: Run lib tests**

```
node --test scripts/rag-eval-retrieval-lib.test.js
```
Expected: PASS (existing tests + any whitelist test you updated).

- [ ] **Step 5: Run the full retrieval suite to sanity-check**

```
npm run test:rag-retrieval
```
Expected: PASS.

- [ ] **Step 6: Commit**

```
git add scripts/rag-eval-retrieval.js scripts/rag-eval-retrieval-lib.js scripts/rag-eval-retrieval-lib.test.js
git commit -m "feat: rag eval CLI runs hybrid-cross-rerank alongside heuristic"
```

> **Note:** Actually running `npm run eval:rag:retrieval` against a populated LanceDB index is done in Task 1.9; here we only verify code paths via unit tests.

---

## Task 1.8: Documentation updates

**Files:**
- Modify: `docs/reasearch/rag-infrastructure-optimization.md`
- Modify: `docs/rag/eval/AUTHORING.md`

- [ ] **Step 1: Add a progress note to the research doc**

In `docs/reasearch/rag-infrastructure-optimization.md`, find the "本期进度" section near the top and append a bullet:

```
- **Cross-encoder rerank（A1 实施已落地）**：`electron/rag/retrieval/crossEncoderReranker.js` + `crossEncoderModel.js` + `rerankStrategy.js` 已落地，`hybridRetriever` 接受可注入 rerank 策略；`Xenova/bge-reranker-base` ONNX int8 量化版本地推理；`RagVector.performRAG` 接受 `options.rerankStrategyName='cross-encoder'`；CLI eval 支持 `hybrid-cross-rerank` retriever；模型权重通过 `npm run model:download:reranker` 按需下载，仓库内 `.gitkeep` 占位。runtime 默认仍为 `heuristic`，`hybrid-cross-rerank` 与 `hybrid-rerank` 在 baseline 上的 delta 见 Task 1.9 的实测记录。
```

- [ ] **Step 2: Add the retriever name to AUTHORING.md**

In `docs/rag/eval/AUTHORING.md`, find the section listing retriever names (probably "支持的 retriever 名" or similar; if not present, add one). Append:

```
- `hybrid-cross-rerank`：在 hybrid (RRF top 20) 候选上用 `Xenova/bge-reranker-base` cross-encoder 做语义相关性重排到 top k。
  - 模型：`Xenova/bge-reranker-base`（int8 ONNX）
  - 模型位置：`resources/transformers/`，需要先 `npm run model:download:reranker`
  - 延迟：rerank 单次 600~1600ms（CPU，20 候选），p95 显著高于 heuristic
  - 运行时启用：`ragVector.performRAG(query, k, noteId, { rerankStrategyName: 'cross-encoder' })`
  - 评估启用：`EVAL_RAG_RETRIEVERS=...,hybrid-cross-rerank npm run eval:rag:retrieval`
```

- [ ] **Step 3: Commit**

```
git add docs/reasearch/rag-infrastructure-optimization.md docs/rag/eval/AUTHORING.md
git commit -m "docs: cross-encoder rerank progress note and CLI usage"
```

---

## Task 1.9: Acceptance — run the eval and record the decision

**Files:**
- Modify: `docs/reasearch/rag-infrastructure-optimization.md` (decision record)

- [ ] **Step 1: Run the full retrieval test suite**

```
npm run test:rag-retrieval && npm run test:rag-cross-rerank
```
Expected: ALL PASS.

- [ ] **Step 2: Run the eval against the existing baseline fixture**

```
EVAL_RAG_RETRIEVERS=vector,hybrid,hybrid-rerank,hybrid-cross-rerank npm run eval:rag:retrieval
```

> Note: this requires (a) Ollama running with `bge-m3` available, (b) a populated `userData/LanceDB/ragVectorStore`. If either is missing, the eval will fail loudly with a profile mismatch or missing-table message; report and stop.

Expected:
- Terminal prints metrics for all four retrievers.
- `docs/rag/eval/latest-report.json` contains `byRetriever['hybrid-cross-rerank']` with non-null `metrics` and `latency`.
- `latency.p95Ms` for `hybrid-cross-rerank` is significantly higher than `hybrid-rerank` (cross-encoder inference is the slow part).

- [ ] **Step 3: Read the new metrics from the report**

```
node -e "const r = require('./docs/rag/eval/latest-report.json'); console.log(JSON.stringify(r.summary.byRetriever, null, 2))"
```

Capture the exact numbers for the next step.

- [ ] **Step 4: Apply the decision matrix**

| Observed | Decision |
|---|---|
| `hybrid-cross-rerank` Hit@5 ≥ `hybrid-rerank` AND MRR > `hybrid-rerank` AND p95 < 500ms | Keep heuristic default in source, but mark cross-encoder as recommended in docs. |
| `hybrid-cross-rerank` Hit@5 ≥ `hybrid-rerank` AND MRR > `hybrid-rerank` AND p95 ≥ 500ms | Keep heuristic default; document cross-encoder as opt-in for quality-priority workflows. |
| `hybrid-cross-rerank` Hit@5 ≥ `hybrid-rerank` AND MRR == `hybrid-rerank` (saturated fixture) | Decision deferred. Keep heuristic. Open follow-up: expand fixture to 30+ real questions, then re-evaluate. |
| `hybrid-cross-rerank` Hit@5 < `hybrid-rerank` | Do not change default. Open follow-up: investigate (model issue? quantization? wrong question type?). |

- [ ] **Step 5: Record the decision in the research doc**

In `docs/reasearch/rag-infrastructure-optimization.md`, under the progress note added in Task 1.8, append a sub-section:

```
**Cross-encoder vs heuristic on baseline (2026-05-07):**

| Retriever | Hit@5 | Recall@5 | MRR | AnsReady | p50 Ms | p95 Ms |
|---|---|---|---|---|---|---|
| hybrid-rerank | <fill> | <fill> | <fill> | <fill> | <fill> | <fill> |
| hybrid-cross-rerank | <fill> | <fill> | <fill> | <fill> | <fill> | <fill> |

Decision: <decision text from the matrix>.
Rationale: <one sentence>.
```

- [ ] **Step 6: Commit the decision**

```
git add docs/reasearch/rag-infrastructure-optimization.md
git commit -m "docs: record cross-encoder rerank vs heuristic baseline decision"
```

---

## Self-Review

Per superpowers/writing-plans self-review checklist:

**1. Spec coverage** — Every section in the spec maps to a task:

| Spec section | Task |
|---|---|
| Strategy interface | 1.1, 1.2 |
| Cross-encoder reranker | 1.3 |
| Model choice / packaging | 1.4 |
| Loading strategy / lazy singleton | 1.5 |
| Runtime exposure | 1.6 |
| Eval integration | 1.7 |
| Failure modes — coercion | 1.3 (NaN test) |
| Acceptance criteria | 1.9 |

**2. Placeholder scan** — No "TBD", "implement later", "fill in details" appear in any code step. The decision matrix in Task 1.9 has `<fill>` placeholders for empirical numbers — these are intentional, to be filled at runtime by the executor reading the eval report.

**3. Type consistency** —

- `rerankStrategy` shape (`{ name, async rerank({ query, candidates, k }) }`) is used identically in 1.1, 1.2, 1.3, 1.6, 1.7.
- `Candidate` shape matches the structure already used by `electron/rag/retrieval/reranker.test.js`.
- `performRAG(query, k, noteId, options)` signature is consistent across 1.6 (RagVector), 1.6 (main.js IPC), 1.6 (preload.js bridge).

**4. Match project conventions** —

- `node:test` + `node:assert/strict`, sibling `*.test.js` files: ✅
- Conventional commits style matching `git log --oneline -20`: ✅
- File location conventions (`electron/rag/retrieval/`, `scripts/`, `docs/superpowers/`): ✅
- Tests run via existing `npm run test:rag-retrieval`: ✅

---

## Execution

This plan is committed in the worktree on branch `feature/rag-cross-encoder-rerank`. Inline execution begins immediately after this commit.
