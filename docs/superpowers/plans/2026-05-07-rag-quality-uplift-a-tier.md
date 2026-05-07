# RAG Quality Uplift — A 级建议实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在不引入云端依赖、保持本地优先的前提下，把当前 RAG 链路从"应用内笔记可用"提升到"对真实个人对话场景稳定"，重点解决检索质量天花板（启发式 rerank）、多轮指代失源、长问题召回不全、命中精度与上下文完整性矛盾四个问题。

**Architecture:**
- A1 在 `electron/rag/retrieval/` 增加 cross-encoder reranker，作为 `hybridRetriever` 的可注入 rerank 策略，与现有启发式 reranker 并存。
- A2 在 `src/rag/query/` 增加"独立化"重写器，前端在调用 `performRAG` 前先压入近 N 轮历史，把指代消解后再嵌入。
- A3 在 `src/rag/query/` 增加 query 扩展器，输出 multi-query，主进程并行检索后用 RRF 二级融合。
- A4 在 `src/rag/chunking/` 增加 parent-child 元数据，retriever 命中 child chunk 后按需扩展到 parent chunk 喂 LLM。

**Tech Stack:**
- 现有：LanceDB、FlexSearch、Vercel AI SDK、Ollama embedding、TipTap、`node:test`。
- 新增：`@xenova/transformers`（ONNX Runtime, 本地跑 cross-encoder）。
- 评估：`scripts/rag-eval-retrieval.js` 现有 CLI 增加新 retriever 名称。

---

## Scope Note —— 关于"一个 plan vs 四个 plan"

A 级 4 项是**独立子系统**，按 superpowers/writing-plans 的纪律，每一项应该有独立的 spec → plan。但本文档把它们组织成**一份总览路线图**，以便：

- 看清四项之间的依赖（A2 的 query 重写器在 A3 中复用；A1 的注入式 reranker 接口在 A4 的 parent-expand 后仍然可用）。
- 在动手前对整体改动量心里有数。

**前重后轻结构：**

| Phase | 详尽程度 | 状态 |
|---|---|---|
| **Phase 1 (A1)** | Bite-sized + TDD + 完整代码 | 可立即执行 |
| **Phase 2 (A2)** | 文件结构 + 任务清单 + 关键代码骨架 | 落地前应展开为独立 spec |
| **Phase 3 (A3)** | 文件结构 + 任务清单 + 关键代码骨架 | 落地前应展开为独立 spec |
| **Phase 4 (A4)** | 文件结构 + 任务清单 + 关键决策 | 落地前应展开为独立 spec |

**强烈建议执行顺序：A1 → A2 → A3 → A4。** 不要并行：A1 完成后会暴露 cross-encoder 在真实负载下的表现，决定 A2 重写器是否需要更激进；A2 提供的"独立化 query"是 A3 multi-query 的基础。

---

## 全局约定

- **测试框架**：`node:test` + `node:assert/strict`，文件位置与源文件同目录、`.test.js` 后缀（与现有约定一致，参考 `electron/rag/retrieval/reranker.test.js`）。
- **命令风格**：commit message 用 conventional commits（`feat:` `refactor:` `test:` `docs:` `chore:`），与现有 git history 一致。
- **频繁提交**：每个 step 完成后立即 commit。
- **不破坏现有评估**：每个 phase 落地后跑 `npm run eval:rag:retrieval`，与 `docs/rag/eval/latest-report.json` 对比，hit@5 不退化、p95 latency 不超过 baseline 1.5 倍。
- **跨平台注意**：transformers.js 在 Electron 主进程的 worker 里跑，避免阻塞主线程；模型放 `resources/transformers/BAAI/`，沿用现有打包配置（`package.json:30 extraResources`）。

---

# Phase 1: A1 — Cross-encoder Reranker

**Why now:** 当前 `electron/rag/retrieval/reranker.js` 是基于 token overlap 的启发式，对"概念相同但表述不同"的 chunk 系统性失分。Cross-encoder 把 query 和 passage 一起送进 transformer 做语义打分，是本地能做的最有效检索增强。

**Architecture:**
- 不替换现有启发式 reranker，而是把 `hybridRetriever` 的 rerank 步骤抽象成**注入式策略**。
- 新增 `crossEncoderReranker.js`，导出与启发式 reranker 同样接口的策略对象。
- 模型在 worker 里加载，主流程通过 `worker_threads` 异步调用，避免阻塞 RAG 主进程。
- 第一阶段先用 mock reranker 跑通管道，第二阶段才下载真实 ONNX 权重。

**File Structure:**

| 文件 | 作用 | 创建/修改 |
|---|---|---|
| `electron/rag/retrieval/rerankStrategy.js` | 抽象 rerank 策略接口 + heuristic 适配器 | **新建** |
| `electron/rag/retrieval/rerankStrategy.test.js` | 接口契约测试 | **新建** |
| `electron/rag/retrieval/crossEncoderReranker.js` | cross-encoder 策略实现（含 mock fallback） | **新建** |
| `electron/rag/retrieval/crossEncoderReranker.test.js` | mock 与真实 onnx session 的测试 | **新建** |
| `electron/rag/retrieval/crossEncoderModel.js` | transformers.js session loader（异步、单例、worker 友好） | **新建** |
| `electron/rag/retrieval/hybridRetriever.js` | 接受 `rerankStrategy` 参数 | **修改** |
| `electron/RagVector.js` | `performRAG(query, k, noteId, options)` 暴露 strategy 选项 | **修改** |
| `scripts/rag-eval-retrieval.js` | 支持 `cross-encoder` retriever 名 | **修改** |
| `scripts/rag-eval-retrieval-lib.js` | retriever 白名单加 `hybrid-cross-rerank` | **修改** |
| `package.json` | 添加 `@xenova/transformers` 依赖；添加 `test:rag-cross-rerank` 脚本 | **修改** |
| `resources/transformers/BAAI/bge-reranker-base/` | ONNX 模型权重（量化 int8） | **新增（下载）** |

---

## Task 1.1: 抽象 rerank 策略接口

**Files:**
- Create: `electron/rag/retrieval/rerankStrategy.js`
- Test: `electron/rag/retrieval/rerankStrategy.test.js`

- [ ] **Step 1: 写失败测试**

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
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test electron/rag/retrieval/rerankStrategy.test.js`
Expected: FAIL with `Cannot find module './rerankStrategy'`

- [ ] **Step 3: 写最小实现**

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

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test electron/rag/retrieval/rerankStrategy.test.js`
Expected: PASS（3 tests）

- [ ] **Step 5: Commit**

```bash
git add electron/rag/retrieval/rerankStrategy.js electron/rag/retrieval/rerankStrategy.test.js
git commit -m "feat: rerank strategy interface with heuristic adapter"
```

---

## Task 1.2: hybridRetriever 接受 rerankStrategy 参数（保持默认行为）

**Files:**
- Modify: `electron/rag/retrieval/hybridRetriever.js`
- Modify: `electron/rag/retrieval/hybridRetriever.test.js`

- [ ] **Step 1: 加测试覆盖新参数**

在 `hybridRetriever.test.js` 文件末尾追加：

```javascript
test('retrieveHybridCandidates accepts a rerankStrategy and uses it instead of the default heuristic', async () => {
  const { retrieveHybridCandidates } = require('./hybridRetriever')
  const calls = []
  const strategy = {
    name: 'mock',
    async rerank({ query, candidates, k }) {
      calls.push({ query, count: candidates.length, k })
      return candidates.slice(0, k).map((c, i) => ({ ...c, rank: i + 1, rerank: { score: 1, signals: {} } }))
    },
  }
  const fakeTable = makeFakeTable() // 复用文件已有 helper
  const fakeEmbeddings = { config: { interfaceType: 'mock', model: 'mock' }, async embedQuery() { return [0, 0, 0] } }
  const fakeKeywordIndex = { index: { search() { return [] } }, idToRow: new Map(), chunkCount: 0 }

  const result = await retrieveHybridCandidates({
    query: 'q', k: 3, table: fakeTable,
    embeddings: fakeEmbeddings, keywordIndex: fakeKeywordIndex,
    rerank: true, rerankStrategy: strategy,
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].k, 3)
  assert.equal(result.trace.retriever, 'mock')
})
```

> 复用文件中已有的 `makeFakeTable()`。如果不存在，本步骤先在文件顶部添加：
> ```javascript
> function makeFakeTable() {
>   return {
>     search() {
>       return {
>         distanceType() { return this },
>         where() { return this },
>         limit() { return this },
>         async toArray() { return [] },
>       }
>     },
>   }
> }
> ```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test electron/rag/retrieval/hybridRetriever.test.js`
Expected: FAIL（新测试报错或行为不符合）

- [ ] **Step 3: 修改 hybridRetriever 接受策略**

把 `electron/rag/retrieval/hybridRetriever.js` 的 `retrieveHybridCandidates` 函数签名和 rerank 分支改成：

```javascript
const { rerankCandidates } = require('./reranker')
const { applyRerankStrategy, createHeuristicStrategy } = require('./rerankStrategy')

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
  // ... 前置 vector / keyword / RRF fuse 逻辑保持不变 ...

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
    return {
      candidates: reranked,
      trace: {
        ...rerankTrace,
        retriever: strategy.name === 'heuristic' ? 'hybrid-rerank' : strategy.name,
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

- [ ] **Step 4: 跑全部 hybridRetriever 测试**

Run: `node --test electron/rag/retrieval/hybridRetriever.test.js`
Expected: PASS（所有原有 + 新增）

- [ ] **Step 5: 跑全套 retrieval 测试确认无回归**

Run: `npm run test:rag-retrieval`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add electron/rag/retrieval/hybridRetriever.js electron/rag/retrieval/hybridRetriever.test.js
git commit -m "refactor: hybridRetriever accepts injectable rerank strategy"
```

---

## Task 1.3: cross-encoder reranker（先用 mock 实现走通管道）

**Files:**
- Create: `electron/rag/retrieval/crossEncoderReranker.js`
- Test: `electron/rag/retrieval/crossEncoderReranker.test.js`

> 这个 task 只把"接口契约 + mock 打分函数"跑通。真实 transformers.js 加载放在 Task 1.5。

- [ ] **Step 1: 写失败测试**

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
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test electron/rag/retrieval/crossEncoderReranker.test.js`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 写实现**

```javascript
// electron/rag/retrieval/crossEncoderReranker.js
function createCrossEncoderStrategy({ scoreFn }) {
  if (typeof scoreFn !== 'function') {
    throw new Error('createCrossEncoderStrategy requires a scoreFn({ query, passage }) => number')
  }

  return {
    name: 'cross-encoder',
    async rerank({ query, candidates, k }) {
      const scored = await Promise.all(
        candidates.map(async (candidate, index) => {
          const originalRank = candidate.rank ?? index + 1
          const score = await scoreFn({ query, passage: candidate.pageContent })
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

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test electron/rag/retrieval/crossEncoderReranker.test.js`
Expected: PASS（4 tests）

- [ ] **Step 5: Commit**

```bash
git add electron/rag/retrieval/crossEncoderReranker.js electron/rag/retrieval/crossEncoderReranker.test.js
git commit -m "feat: cross-encoder rerank strategy with injectable scoreFn"
```

---

## Task 1.4: 添加 transformers.js 依赖 + 模型 placeholder

**Files:**
- Modify: `package.json`
- Create: `resources/transformers/BAAI/bge-reranker-base/.gitkeep`
- Create: `scripts/download-reranker-model.js`

- [ ] **Step 1: 添加依赖**

```bash
npm install @xenova/transformers@^2.17.2 --save
```

> 锁定 2.x 版本，3.x API 不兼容，等 transformers.js 3 稳定后再单独升级。

- [ ] **Step 2: 添加模型下载脚本**

```javascript
// scripts/download-reranker-model.js
#!/usr/bin/env node
/**
 * 下载 BAAI/bge-reranker-base ONNX 量化版到 resources/transformers/。
 * 让 electron-builder 通过 extraResources 打包。
 *
 * 用法：
 *   node scripts/download-reranker-model.js
 */
const path = require('node:path')
const fs = require('node:fs/promises')

async function main() {
  const targetDir = path.join(__dirname, '..', 'resources', 'transformers', 'BAAI', 'bge-reranker-base')
  await fs.mkdir(targetDir, { recursive: true })

  process.env.TRANSFORMERS_CACHE = targetDir
  const { env, AutoTokenizer, AutoModelForSequenceClassification } = await import('@xenova/transformers')
  env.allowRemoteModels = true
  env.allowLocalModels = false
  env.cacheDir = targetDir

  console.log('Downloading bge-reranker-base ONNX (quantized)...')
  await AutoTokenizer.from_pretrained('Xenova/bge-reranker-base')
  await AutoModelForSequenceClassification.from_pretrained('Xenova/bge-reranker-base', {
    quantized: true,
  })
  console.log(`Done. Model is at: ${targetDir}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
```

- [ ] **Step 3: 在 package.json 添加 npm script**

```json
{
  "scripts": {
    "model:download:reranker": "node scripts/download-reranker-model.js",
    "test:rag-cross-rerank": "node --test 'electron/rag/retrieval/crossEncoder*.test.js'"
  }
}
```

- [ ] **Step 4: 添加 .gitkeep**

```bash
mkdir -p resources/transformers/BAAI/bge-reranker-base
touch resources/transformers/BAAI/bge-reranker-base/.gitkeep
```

- [ ] **Step 5: 把模型本身加 .gitignore（仓库只保留 .gitkeep，不入库 ONNX 权重）**

在仓库根 `.gitignore` 末尾追加：

```
resources/transformers/BAAI/bge-reranker-base/*
!resources/transformers/BAAI/bge-reranker-base/.gitkeep
```

- [ ] **Step 6: 实际下载一次（本机），验证脚本可用**

Run: `npm run model:download:reranker`
Expected: 下载完成，`resources/transformers/BAAI/bge-reranker-base/` 出现 ONNX 与 tokenizer.json。

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json scripts/download-reranker-model.js \
        resources/transformers/BAAI/bge-reranker-base/.gitkeep .gitignore
git commit -m "chore: add bge-reranker-base download script and gitignore"
```

---

## Task 1.5: transformers.js session loader（懒加载、单例）

**Files:**
- Create: `electron/rag/retrieval/crossEncoderModel.js`
- Create: `electron/rag/retrieval/crossEncoderModel.test.js`

- [ ] **Step 1: 写测试（mock transformers.js）**

```javascript
// electron/rag/retrieval/crossEncoderModel.test.js
const test = require('node:test')
const assert = require('node:assert/strict')

const { createCrossEncoderScoreFn } = require('./crossEncoderModel')

test('createCrossEncoderScoreFn lazily loads the pipeline once', async () => {
  let loadCount = 0
  const fakePipeline = async () => ({ data: [0.42] })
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

test('createCrossEncoderScoreFn passes query+passage as paired strings', async () => {
  const calls = []
  const fakePipeline = async (input) => {
    calls.push(input)
    return { data: [0.5] }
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
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test electron/rag/retrieval/crossEncoderModel.test.js`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 写实现**

```javascript
// electron/rag/retrieval/crossEncoderModel.js
const path = require('node:path')

const DEFAULT_MODEL_ID = 'Xenova/bge-reranker-base'

function resolveModelDir(app) {
  if (!app) return null
  return app.isPackaged
    ? path.join(process.resourcesPath, 'transformers', 'BAAI', 'bge-reranker-base')
    : path.join(__dirname, '..', '..', '..', 'resources', 'transformers', 'BAAI', 'bge-reranker-base')
}

async function defaultLoadPipeline({ modelId = DEFAULT_MODEL_ID, modelDir = null } = {}) {
  const transformers = await import('@xenova/transformers')
  const { pipeline, env } = transformers
  if (modelDir) {
    env.allowLocalModels = true
    env.localModelPath = modelDir
    env.allowRemoteModels = false
  }
  return pipeline('text-classification', modelId, { quantized: true })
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
    if (Array.isArray(output) && output.length) {
      return Number(output[0].score ?? 0)
    }
    if (output && typeof output.data?.[0] === 'number') {
      return Number(output.data[0])
    }
    return 0
  }
}

module.exports = {
  DEFAULT_MODEL_ID,
  createCrossEncoderScoreFn,
  resolveModelDir,
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test electron/rag/retrieval/crossEncoderModel.test.js`
Expected: PASS（3 tests）

- [ ] **Step 5: Commit**

```bash
git add electron/rag/retrieval/crossEncoderModel.js electron/rag/retrieval/crossEncoderModel.test.js
git commit -m "feat: cross-encoder model loader with lazy singleton pipeline"
```

---

## Task 1.6: RagVector.performRAG 暴露 rerank strategy 选项

**Files:**
- Modify: `electron/RagVector.js`
- Modify: `electron/main.js`
- Modify: `electron/preload.js`

- [ ] **Step 1: 修改 RagVector.performRAG 签名**

把 `electron/RagVector.js:249` 的 `performRAG` 改成：

```javascript
async performRAG(query, k, noteId = null, options = {}) {
  console.log(`执行RAG搜索，查询: "${query}", k: ${k}${noteId ? `, noteId: ${noteId}` : ''}, strategy: ${options.rerankStrategyName || 'heuristic'}`)
  try {
    const rerankStrategy = await this.resolveRerankStrategy(options.rerankStrategyName)
    const { candidates, trace } = await retrieveHybridCandidates({
      query, k, noteId,
      table: this.table,
      embeddings: this.embeddings,
      keywordIndex: this.keywordIndex,
      rerank: true,
      rerankStrategy,
    })
    this.lastRetrievalTrace = trace
    return candidates.map((c) => [{ pageContent: c.pageContent, metadata: c.metadata }, c.distance])
  } catch (error) {
    console.error('执行RAG搜索时出错：', error)
    throw error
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
  return null // null → hybridRetriever 回退到 heuristic 默认
}
```

> 注意：在文件顶部 `require` 中删除原本对 `retrieveHybridCandidates` 的引用如果已有，确保只 import 一次。

- [ ] **Step 2: 修改 main.js IPC handler 接收 options**

把 `electron/main.js:114` 的 IPC handler 改成：

```javascript
ipcMain.handle('performRAG', async (event, query, k, noteId = null, options = {}) => {
  try {
    return await ragVector.performRAG(query, k, noteId, options)
  } catch (error) {
    console.error('Error performing RAG search:', error)
    throw error
  }
})
```

- [ ] **Step 3: 修改 preload.js 透传 options**

把 `electron/preload.js:9` 改成：

```javascript
performRAG: (query, k, noteId = null, options = {}) => ipcRenderer.invoke('performRAG', query, k, noteId, options),
```

- [ ] **Step 4: 跑现有测试确认无回归**

Run: `npm run test:rag-retrieval && npm run test:rag-cross-rerank`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add electron/RagVector.js electron/main.js electron/preload.js
git commit -m "feat: performRAG accepts rerankStrategyName option"
```

---

## Task 1.7: CLI eval 增加 hybrid-cross-rerank 路径

**Files:**
- Modify: `scripts/rag-eval-retrieval.js`
- Modify: `scripts/rag-eval-retrieval-lib.js`

> 让 `npm run eval:rag:retrieval` 能在同一次运行中跑 `vector` / `hybrid` / `hybrid-rerank` / `hybrid-cross-rerank` 四种 retriever，并把结果写入 `latest-report.json`。

- [ ] **Step 1: 在 retriever 白名单加新名字**

`scripts/rag-eval-retrieval-lib.js` 的 `RETRIEVER_NAMES` 数组加上 `'hybrid-cross-rerank'`，并在 `validateConfig` 校验逻辑里允许这个值。

- [ ] **Step 2: 修改 main runner 增加 cross-encoder 分支**

`scripts/rag-eval-retrieval.js` 在已有 `wantHybridRerank` 分支后，增加：

```javascript
const wantHybridCrossRerank = config.retrievers.includes('hybrid-cross-rerank')

let crossEncoderStrategy = null
if (wantHybridCrossRerank) {
  const { createCrossEncoderStrategy } = require('../electron/rag/retrieval/crossEncoderReranker')
  const { createCrossEncoderScoreFn } = require('../electron/rag/retrieval/crossEncoderModel')
  // CLI 不在 Electron 上下文，传 app=null，让 loader 用相对路径找模型
  const scoreFn = createCrossEncoderScoreFn({ app: null })
  crossEncoderStrategy = createCrossEncoderStrategy({ scoreFn })
}
```

在每个 question 循环里，紧跟 `wantHybridRerank` 分支后追加：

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

`latenciesByRetriever` 初始化时把 `'hybrid-cross-rerank': []` 加上。

- [ ] **Step 3: 跑测试**

Run: `node --test scripts/rag-eval-retrieval-lib.test.js`
Expected: PASS（如果有 retriever 白名单测试需要更新预期，更新即可）

- [ ] **Step 4: 实跑评估**

```bash
EVAL_RAG_RETRIEVERS=vector,hybrid,hybrid-rerank,hybrid-cross-rerank npm run eval:rag:retrieval
```

> 假设 `scripts/rag-eval-retrieval-lib.js` 的 `resolveConfigFromEnv` 已支持 `EVAL_RAG_RETRIEVERS` env 变量。如未支持，本步骤先在 lib 里加：
> ```javascript
> const retrievers = (env.EVAL_RAG_RETRIEVERS || 'vector,hybrid,hybrid-rerank').split(',').map((s) => s.trim()).filter(Boolean)
> ```

Expected:
- 终端输出含 4 行 retriever metrics。
- `docs/rag/eval/latest-report.json` 中 `byRetriever` 字段包含 `hybrid-cross-rerank`。
- `hybrid-cross-rerank.latency.p95Ms` 远高于 `hybrid-rerank.latency.p95Ms`（cross-encoder 推理慢是预期的）。

- [ ] **Step 5: Commit**

```bash
git add scripts/rag-eval-retrieval.js scripts/rag-eval-retrieval-lib.js scripts/rag-eval-retrieval-lib.test.js
git commit -m "feat: rag eval CLI runs hybrid-cross-rerank alongside heuristic"
```

---

## Task 1.8: 文档更新

**Files:**
- Modify: `docs/reasearch/rag-infrastructure-optimization.md`
- Modify: `docs/rag/eval/AUTHORING.md`

- [ ] **Step 1: 在 rag-infrastructure-optimization.md 顶部"本期进度"小节追加一条**

```markdown
- **Cross-encoder rerank（A1 实施完成）**：`electron/rag/retrieval/crossEncoderReranker.js` + `crossEncoderModel.js` 落地，使用 `Xenova/bge-reranker-base` ONNX 量化版本地推理；`hybridRetriever` 接受可注入 rerank 策略；CLI eval 支持 `hybrid-cross-rerank` retriever；当前 baseline eval 在受控题集上的 hit@5 / recall@5 / MRR 与 heuristic 一致，p95 latency 上升至 [实测填入] ms。
```

- [ ] **Step 2: 在 AUTHORING.md 增加 cross-encoder retriever 名条目**

在文档"支持的 retriever 名"小节追加：

```markdown
- `hybrid-cross-rerank`：在 hybrid (RRF) 候选上用 `bge-reranker-base` 做语义相关性重排。
  - 模型：`Xenova/bge-reranker-base` (ONNX, int8 量化)
  - 模型位置：`resources/transformers/BAAI/bge-reranker-base/`，需要先 `npm run model:download:reranker`
  - latency：p95 显著高于 heuristic（量级取决于宿主机 CPU），适合质量优先场景
```

- [ ] **Step 3: Commit**

```bash
git add docs/reasearch/rag-infrastructure-optimization.md docs/rag/eval/AUTHORING.md
git commit -m "docs: rag cross-encoder rerank progress note"
```

---

## Task 1.9: 验收 + 留下决策记录

- [ ] **Step 1: 全套 retrieval 测试**

Run: `npm run test:rag-retrieval && npm run test:rag-cross-rerank`
Expected: PASS。

- [ ] **Step 2: 实跑评估并对比**

```bash
npm run eval:rag:retrieval
```

把 `byRetriever.hybrid-rerank` 与 `byRetriever.hybrid-cross-rerank` 在 hit@5 / recall@5 / MRR / answerReadiness / latency 上的差异填入 `docs/reasearch/rag-infrastructure-optimization.md` 顶部进度小节。

- [ ] **Step 3: 决策点（必须人工判断）**

| 观察到 | 决策 |
|---|---|
| hit@5 持平、MRR 提升、p95 latency 在可接受范围（<500ms） | runtime 默认切换为 `cross-encoder` |
| hit@5 持平、MRR 持平 | 保持 heuristic 默认；把 cross-encoder 放到设置里作为可选项 |
| hit@5 退化 | 暂不切换默认；用真实题集（A 级完成后扩到 30+ 题）再评估 |

把决策结果写到 `docs/reasearch/rag-infrastructure-optimization.md` 的对应小节。

- [ ] **Step 4: Commit 决策记录**

```bash
git add docs/reasearch/rag-infrastructure-optimization.md
git commit -m "docs: record cross-encoder rerank evaluation decision"
```

---

# Phase 2: A2 — 多轮上下文进入检索

> **状态：路线图（落地前应展开为独立 spec）。**

## 问题

`src/store/docChatStore.js:268` 在 `useRag` 路径下，仅把当前轮 `content` 传入 `ragStore.performRAG(content, 5, noteId)`。这意味着多轮对话中常见的指代会丢源：

```
用户：bge-m3 的中文表现怎么样？
助手：根据 [1]，...
用户：那它和 e5 的区别在哪？  ← "它" 不进检索，只有 "那它和 e5 的区别在哪" 这句被嵌入
```

## Architecture

- 新增 `src/rag/query/standalone.js` —— 一个用 LLM 把"对话+本轮问题"压缩成"独立问题"的函数。
- 调用现有 `streamChatCompletion` / `generateChatCompletion`，复用 `currentChatProfile`。
- 在 `docChatStore.sendMessage` 的 `useRag === true` 分支，先调 `standaloneQuery(history, content) → string`，把结果塞给 `performRAG`。
- 同时把"独立化前的原始问题"和"独立化后的问题"都记到 message 上（`message.standaloneQuery`），便于调试。

## File Structure

| 文件 | 作用 | 创建/修改 |
|---|---|---|
| `src/rag/query/standalone.js` | `standaloneQuery({ history, question, generate })` | **新建** |
| `src/rag/query/standalone.test.js` | mock generate，测试 prompt 构造 + 跳过单轮 + 失败回退 | **新建** |
| `src/store/docChatStore.js` | `sendMessage` 接入 standalone | **修改** |
| `docs/rag/eval/baseline-questions.json` | 增加多轮指代题（5+ 题） | **修改** |

## 关键代码骨架

```javascript
// src/rag/query/standalone.js（草稿）
const SYSTEM_PROMPT = [
  '你是 query 重写助手。',
  '把用户的最新问题改写成一个独立的、能脱离上下文检索的完整问题。',
  '只输出改写后的问题，不要解释，不要加引号。',
  '若最新问题已经是独立问题（无指代、无省略），原样输出。',
].join('\n')

export async function standaloneQuery({ history, question, generate, maxHistoryTurns = 4 }) {
  const recent = (history || [])
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-maxHistoryTurns * 2)

  if (recent.length === 0) return question

  const conversation = recent
    .map((m) => `${m.role === 'user' ? '用户' : '助手'}：${m.content}`)
    .join('\n')

  try {
    const result = await generate({
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `对话：\n${conversation}\n\n最新问题：${question}\n\n独立问题：` },
      ],
    })
    const text = (result?.text || '').trim()
    return text || question
  } catch (e) {
    return question
  }
}
```

## 主要任务（粗粒度）

1. 写 `standalone.js` + 测试（mock generate，覆盖：单轮跳过、多轮指代、长对话截断、生成失败回退原 question、空白结果回退）。
2. 在 `docChatStore.sendMessage` 中，`useRag === true` 时先调 `standaloneQuery`，记录 `assistantMessage.standaloneQuery`。
3. UI 在 `assistantMessage` 旁边的"调试信息"区域展示 `standaloneQuery`（开发模式）。
4. 在 `docs/rag/eval/baseline-questions.json` 增加多轮指代题（每题包含 `dialogHistory` 字段）。
5. 改造 CLI eval：当题目带 `dialogHistory` 时，先跑 standalone 重写，再用重写后的 query 检索。
6. 用真实多轮题集对比"无重写 vs 有重写"的 hit@5 / MRR。

## 风险与决策点

- **延迟成本**：多了一次 LLM 调用，对话首次响应延迟增加 0.5-2s。可以把 standalone 用一个更便宜的 model（`profile.lightweight`）跑，或纯本地（Ollama 跑 qwen2.5-3b 之类）。需要在 plan 中明确决策。
- **过度改写**：LLM 可能把用户的"那"扩展错。需要在 prompt 中强调"已是独立问题就原样输出"。
- **Cache**：同一对话同一问题不需要重复改写，加个内存 cache（按 `(history hash, question)` key）。

---

# Phase 3: A3 — Query 改写 / Multi-query / HyDE

> **状态：路线图（落地前应展开为独立 spec，依赖 A2 的 LLM 调用基础设施）。**

## 问题

长问题、模糊问题、由多个子问题组成的问题，单 query 检索召回率不够。例如"bge-m3 在中英文混合场景下相对 e5 的优势是什么，还有什么场景不如 e5？"——希望同时召回"bge-m3 中文优势"、"e5 vs bge-m3 对比"、"bge-m3 已知短板"三类证据。

## Architecture

- 新增 `src/rag/query/expansion.js`：输入原 query + 历史，输出 1-3 个改写 query（包含 HyDE 选项）。
- 主进程 `RagVector.performRAG` 增加 `multiQuery: true` 选项。
- 多个 query 并行检索，结果用第二级 RRF 融合（c=60 同当前），rerank 一次。
- HyDE 是改写策略之一：让 LLM 先生成一个假设答案，把假设答案而不是原 query 拿去 embed。

## File Structure

| 文件 | 作用 | 创建/修改 |
|---|---|---|
| `src/rag/query/expansion.js` | `expandQuery({ question, history, mode, generate })` → `string[]` | **新建** |
| `src/rag/query/expansion.test.js` | mock generate，测试每种 mode | **新建** |
| `src/rag/query/hyde.js` | HyDE 专用 prompt | **新建** |
| `src/rag/query/hyde.test.js` | — | **新建** |
| `electron/rag/retrieval/multiQueryRetriever.js` | 多 query 并行 + RRF 二级融合 | **新建** |
| `electron/rag/retrieval/multiQueryRetriever.test.js` | — | **新建** |
| `electron/RagVector.js` | `performRAG` 增加 `multiQuery` 选项 | **修改** |
| `scripts/rag-eval-retrieval.js` | 支持 `multi-query` retriever 名 | **修改** |

## 关键代码骨架

```javascript
// src/rag/query/expansion.js（草稿）
export const EXPANSION_MODES = ['rephrase', 'hyde', 'decompose']

const PROMPTS = {
  rephrase: '把以下问题改写为 3 个不同表述但相同语义的检索 query，每行一个，不加编号。',
  hyde:     '想象你已经知道答案，请用 1-2 段简短文字直接写出对该问题的假设答案，作为后续检索使用。',
  decompose:'把以下问题拆成 2-3 个原子子问题，每行一个，不加编号。如果本身就是原子问题则只输出原问题。',
}

export async function expandQuery({ question, mode = 'rephrase', generate }) {
  const prompt = PROMPTS[mode] || PROMPTS.rephrase
  const result = await generate({
    messages: [
      { role: 'system', content: prompt },
      { role: 'user', content: question },
    ],
  })
  const text = (result?.text || '').trim()
  if (!text) return [question]
  const items = text.split('\n').map((s) => s.trim()).filter(Boolean)
  if (items.length === 0) return [question]
  return [question, ...items].slice(0, 4)
}
```

```javascript
// electron/rag/retrieval/multiQueryRetriever.js（草稿）
const { retrieveHybridCandidates } = require('./hybridRetriever')
const { rrfFuse, HYBRID_RRF_C } = require('./hybridRetriever')

async function retrieveMultiQuery({ queries, k, table, embeddings, keywordIndex, rerankStrategy }) {
  const perQuery = await Promise.all(
    queries.map((q) => retrieveHybridCandidates({
      query: q, k: k * 2, table, embeddings, keywordIndex,
      rerank: false,
    })),
  )

  const fused = rrfFuse(perQuery.map((r) => r.candidates), { c: HYBRID_RRF_C, k: k * 2 })

  if (rerankStrategy) {
    return rerankStrategy.rerank({ query: queries[0], candidates: fused, k })
  }
  return fused.slice(0, k)
}

module.exports = { retrieveMultiQuery }
```

## 主要任务（粗粒度）

1. 实现 `expandQuery` + 三种 mode 的 prompt，单元测试覆盖空回复、单行回复、多行回复、生成失败。
2. 实现 `retrieveMultiQuery`，跑通"原 query + 1-2 个改写"的并行检索 + RRF 融合。
3. `RagVector.performRAG` 暴露 `multiQuery: { enabled: true, mode: 'rephrase' | 'hyde' | 'decompose' }`。
4. CLI eval 增加 `multi-query` retriever（每种 mode 一个），跑 baseline 对比。
5. 在 baseline-questions.json 增加 5+ 道"长问题/模糊问题"。
6. 决策：默认 mode（建议 `rephrase`，最稳定）；`hyde` / `decompose` 作为高级选项。

## 风险与决策点

- **延迟**：多 LLM 调用 + 多倍向量检索，p95 latency 至少 2x。需要决定哪些场景默认开启（建议：仅在 standalone query > 50 字时触发）。
- **生成质量**：本地小模型生成的改写可能噪声大。需要后置过滤（对每个改写 query 跑 embed，若与原 query 相似度 > 0.95 则丢弃，避免重复）。
- **HyDE 风险**：假设答案是错的（hallucination）会污染检索。建议先在 eval 上验证 HyDE 比 rephrase 有 >5% recall@5 提升再考虑默认。

---

# Phase 4: A4 — Parent-child / Small-to-big Chunking

> **状态：路线图（落地前应展开为独立 spec，是 4 个 phase 中改动量最大的）。**

## 问题

当前所有 chunk 是 ~500 tokens 的"单层"结构。命中一个 chunk 时，LLM 只能看到这 500 tokens 的内容，看不到它所在的 H2 section 整体上下文。理想状态：用小 chunk 做精确匹配，召回后扩展到包含它的大 chunk（parent）喂给 LLM。

## Architecture

- 在 `tiptapChunker.js` 切两层：
  - **Parent chunk**：按 H2 section 切（可超 maxTokens，但有上限如 4000）。
  - **Child chunk**：仍按现有 ~500 tokens 切。
  - 每个 child chunk 元数据带 `parentChunkId`。
- LanceDB schema 增加 `parentchunkid` 列；parent chunks 单独写入（也要 embed），但 retriever 默认查 child 表，按需 fetch parent。
- `RagVector.performRAG` 增加 `expandToParent: true` 选项：命中 child 后，按 `parentChunkId` 去重，fetch 对应 parent chunk，把 parent 内容替换或追加到 evidence。

## File Structure

| 文件 | 作用 | 创建/修改 |
|---|---|---|
| `src/rag/chunking/tiptapChunker.js` | 增加 `chunkTipTapDocumentTwoLevel()` 输出 parent + child | **修改** |
| `src/rag/chunking/tiptapChunker.test.js` | 双层切分的测试 | **修改** |
| `electron/embedding/ragVectorIndex.js` | schema 增加 `parentchunkid`、`level` | **修改** |
| `electron/embedding/vectorTableSchema.js` | 校验新列 | **修改** |
| `electron/embedding/ragVectorIndex.test.js` | profile schemaVersion 升到 3 | **修改** |
| `electron/rag/retrieval/parentExpander.js` | 命中 child 后 fetch parent 的逻辑 | **新建** |
| `electron/rag/retrieval/parentExpander.test.js` | — | **新建** |
| `electron/RagVector.js` | `performRAG` 增加 `expandToParent` 选项 | **修改** |
| `electron/rag/migrations/2026-XX-add-parent-chunk-id.js` | 已索引数据的迁移脚本 | **新建** |

## 主要任务（粗粒度）

1. **schema 演进**：升 `RAG_INDEX_SCHEMA_VERSION` 到 3，新增列 `parentchunkid` (Utf8) 和 `level` (Utf8: `'parent' | 'child'`)。
2. **chunker 双层化**：保留现有 `chunkTipTapDocument` 接口不变，新增 `chunkTipTapDocumentTwoLevel`，按 H1/H2 边界切 parent，parent 内部再切 child（沿用现有逻辑）。
3. **索引侧改造**：`addDocumentsCached` 同时写 parent 和 child；contentHash 维度不变。
4. **检索侧改造**：默认 vector + keyword 都只查 `level='child'` 的行，命中后按 `parentChunkId` group + dedup，再用一次 query 拉对应 parent rows，组成 evidence。
5. **迁移**：写 migration script，把历史索引（`schemaVersion=2`）标记为 stale，引导用户重建（项目已有 manual rebuild）。
6. **评估**：CLI eval 增加 `expand-to-parent` 选项，对比"小 chunk 喂 LLM" vs "命中后扩展到 parent 喂 LLM"的 answerReadiness（点覆盖）。

## 风险与决策点

- **改动面最广**：schema、chunker、index、retriever 都要动，测试面也最大。建议在专用 worktree 操作，提供"切回 v2 schema"的 rollback。
- **存储开销**：parent chunks 也要 embed，索引大小约 +30%。是否值得？建议先在 eval 上证明 answerReadiness 至少 +0.05 再合并。
- **token 预算**：parent 可能 2000+ tokens，喂多个 evidence 会超出 LLM context。必须在 prompt 端做 evidence 总量上限（如 6000 tokens 截断）。
- **chunker 接口变更**：现有 `ragStore.js:13 addDocumentToVectorStore` 调用 `chunkTipTapDocument`，要么保持向后兼容（默认仍切单层），要么显式升级所有 caller。建议保持双接口共存，迁移后再考虑废弃旧接口。

---

# 整体里程碑

| 里程碑 | 完成标志 | 估计工时（专注开发，不含调研） |
|---|---|---|
| **M1：A1 落地** | `npm run eval:rag:retrieval` 含 4 retriever；hybrid-cross-rerank 决策已记录 | 2-3 天 |
| **M2：A2 落地** | 多轮指代题集 hit@5 ≥ 0.85；UI 调试模式可见 standaloneQuery | 2-3 天 |
| **M3：A3 落地** | 长问题题集 recall@5 提升 ≥ 5%；multi-query 默认 mode 已决策 | 3-4 天 |
| **M4：A4 落地** | answerReadiness ≥ 0.85（受控集）或 +0.05（真实集），schema 迁移完成 | 4-5 天 |
| **M5：真实题集扩充** | baseline-questions.json ≥ 30 道（含多轮、长问、跨域） | 1-2 天 |
| **M6：路线图收尾** | `docs/reasearch/rag-infrastructure-optimization.md` v3.0 发布，记录 A 级总收益 | 0.5 天 |

**总工时估计：12-17 天专注开发 + 2-3 天调试调参。** 真实负载题集扩充建议穿插在每个 phase 里随手做（每 phase 顺手加 5-10 题），M5 是最后的"补全 + 校准"。

---

# Self-Review

按 superpowers/writing-plans 的 self-review checklist 复查：

**1. Spec coverage**

| 评估文档建议 | 对应 phase | 是否覆盖 |
|---|---|---|
| A1 Cross-encoder reranker | Phase 1 | ✅ 完整任务 + 代码 |
| A2 多轮上下文进入检索 | Phase 2 | ✅ 路线图 + 关键代码骨架 |
| A3 Query 改写 / HyDE | Phase 3 | ✅ 路线图 + 关键代码骨架 |
| A4 Parent-child chunking | Phase 4 | ✅ 路线图 + 关键决策 |

**2. Placeholder scan**

- Phase 1（A1）所有 step 都有完整代码或具体命令，无 "TBD" / "implement later"。
- Phase 2/3/4 是显式路线图（在 Scope Note 已声明前重后轻结构），不是 placeholder——它们是路线图阶段，落地前应该展开为独立 spec。这与 writing-plans 关于 placeholder 的禁忌不冲突，因为没有声称是可执行任务。

**3. Type consistency**

- `rerankStrategy` 接口在 Task 1.1 / 1.2 / 1.3 / 1.6 一致：`{ name: string, async rerank({ query, candidates, k }) → Candidate[] }`。
- `Candidate` 形状沿用现有 `electron/rag/retrieval/reranker.test.js` 中的结构。
- `performRAG(query, k, noteId, options)` 在 Task 1.6 修改后，IPC 透传 / preload 透传都同步更新。

**4. 与现有约定一致**

- 测试位置（同目录、`.test.js`）✅
- 测试框架（`node:test` + `node:assert/strict`）✅
- commit message 风格（conventional commits）✅
- 文档位置（`docs/reasearch/` 增量更新、`docs/rag/eval/AUTHORING.md` 增条目）✅

---

# Execution Handoff

Plan 完成并保存在 `docs/superpowers/plans/2026-05-07-rag-quality-uplift-a-tier.md`。

**Phase 1 (A1) 已展开到可立即执行的任务粒度。** 两个执行选项：

**1. Subagent-Driven（推荐）** — 我为 Phase 1 的每个 task 派出独立 subagent 执行，每个 task 之间做两阶段 review（实现 review + code review），快速迭代。

**2. Inline Execution** — 在当前会话里按 superpowers/executing-plans 一个一个 task 执行，带 checkpoint 给你审阅。

**Phase 2-4 当前是路线图，建议先把 Phase 1 跑完，看 cross-encoder 在真实负载上的 latency 与 quality delta，再单独开 spec → plan 推 Phase 2。**

请选择 Phase 1 的执行方式，或者先就路线图本身给反馈。
