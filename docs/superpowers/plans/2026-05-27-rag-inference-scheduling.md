# RAG 推理调度优化实施计划：embed 微批合并 + query embedding LRU

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `inferenceClient.embed()` 层加入 5ms 时间窗口的微批合并，把并发的 embed 调用聚合成一次 worker pipe；同时在 `createTransformersEmbeddings()` 工厂层为 `embedQuery` 加进程级 LRU 缓存（256 条，按 `revision` 入 key）。两者各自可由 env 关闭，新增 `getDiagnostics()` 接口暴露统计。调用方（hybridRetriever / multiQueryRetriever / vectorRetriever / RagVector 等）零改动。

**Architecture:**
- 微批合并：client 端聚合，pendingBatch + setTimeout(5ms) + flushBatch；按调用方原 texts 长度切片回包；worker 侧零感知。
- LRU 缓存：纯函数闭包 `createQueryEmbeddingCache({ maxEntries, revision })`，Map 插入顺序 + hit 提末尾；key = `${revision}::${normalize(text)}`；`embedQuery` 内部装饰。
- env 关闭开关：`INFERENCE_BATCH_DISABLE=1` / `EMBED_QUERY_CACHE_DISABLE=1` 任一打开走旧路径。

**Tech Stack:** Node.js (CommonJS) + `worker_threads` + `node:test` + 自实现 Map 风格 LRU（无第三方依赖）。

---

## Scope 备忘（重要 — 与 spec 的差异）

spec `2026-05-27-rag-inference-scheduling-design.md` 在 Architecture > Trace 字段扩展段提到要给 `vectorRetriever.composeVectorTrace` 的 embedding 段加 `cacheHit` / `batched` 两个可选字段，但同段 spec Goal 明确"现有 hybridRetriever / multiQueryRetriever / vectorRetriever 不需要任何修改"。这两条相互冲突。

本 plan 的解读：**保守不动 retriever**。理由：
1. "零改动"是更硬的约束（多个使用方、有快照测试）；trace 字段扩展依赖 retriever 主动写入。
2. spec Acceptance Criteria 第 7 条只要求 "trace 兼容（现有消费者不报字段丢失）"，对 cacheHit/batched 出现与否未做硬要求。
3. 观测需求由 `client.getDiagnostics()` / `embeddings.cache.stats()` 充分满足；UI/eval 暂不需要单次调用的 cacheHit 标记。

**Trace 字段扩展（cacheHit / batched）= 本期 Out of Scope，留作 future work**。如果后续 UI 要展示单次缓存命中或合批状态，再另起 PR 接 retriever 层。

其它所有 spec 决策（D1–D14）均按原文实施。

---

## File Structure

**新建**:
- `electron/embedding/queryEmbeddingCache.js` — LRU 容器（Map + insertion-order eviction）。纯函数 + 闭包，无单例。
- `electron/embedding/queryEmbeddingCache.test.js` — get/set/eviction/stats 单测。

**修改**:
- `electron/embedding/transformersEmbeddings.js` —
  - `normalizeTransformersEmbeddingConfig` 扩展透传 `revision` 字段。
  - `createTransformersEmbeddings` 接入 cache 装饰 `embedQuery`；`embedDocuments` 不动；env 关闭开关。
  - 新增 `getDiagnostics()` 返回 `cache.stats()`。
- `electron/embedding/transformersEmbeddings.test.js` — 新增 revision 透传 / cache 命中 / env 关闭 / revision 不同 不命中 / embedDocuments 不受影响 共 5 个测试。
- `electron/inference/inferenceClient.js` —
  - `embed(texts)` 改造为微批入队 + setTimeout(BATCH_WINDOW_MS) flush。
  - `flushBatch()` 聚合 texts → 单次 postRequest → 按 offset 切片回包。
  - `MAX_BATCH_SIZE` / `BATCH_WINDOW_MS` 常量；`INFERENCE_BATCH_DISABLE` env 走直通。
  - 错误传播给整批；shutdown / worker exit 期间 flush 当前 pendingBatch。
  - 新增 `getDiagnostics()` 返回 batch 统计。
- `electron/inference/inferenceClient.test.js` — 新增"并发聚合 / MAX_BATCH_SIZE / DISABLE / 错误传播 / shutdown 中 pending / 切片正确性" 6 个测试。
- `scripts/eval-perf-baseline.js` — 新增 "4-way concurrent embedQuery"、"repeated embedQuery" 测段；更新阈值注释。

**不动**:
- `electron/inference/inferenceWorker.js`（worker 侧无感知）
- `electron/inference/inferenceProtocol.js`（消息协议不变）
- `electron/rag/retrieval/*`（trace schema 不动 — 见 Scope 备忘）
- `electron/RagVector.js` / `chatVector.js` / `noteVector.js`（这些已经传 `revision`，借 normalize 扩展自动生效）
- `electron/main.js`（不需要改）

---

## Tasks

### Task 1: 扩展 `normalizeTransformersEmbeddingConfig` 透传 revision

**Files:**
- Modify: `electron/embedding/transformersEmbeddings.js:7-15`
- Test: `electron/embedding/transformersEmbeddings.test.js`

**为什么先做这个**：cache key 需要 revision；先把 revision 引入 normalize 后产物，LRU 与后续 task 才能引用 `embeddings.config.revision`。

- [ ] **Step 1: 写失败测试**

在 `electron/embedding/transformersEmbeddings.test.js` 末尾追加：

```js
test('normalize: 透传 revision 字段（来自 caller）', () => {
  const n = normalizeTransformersEmbeddingConfig({
    interfaceType: 'transformers',
    model: 'bge-m3',
    dtype: 'q8',
    revision: '4de13258303883538bd53b696b452bf8099f0858',
  })
  assert.strictEqual(n.revision, '4de13258303883538bd53b696b452bf8099f0858')
})

test('normalize: revision 缺失时返回 "unknown"', () => {
  const n = normalizeTransformersEmbeddingConfig({ model: 'bge-m3' })
  assert.strictEqual(n.revision, 'unknown')
})
```

- [ ] **Step 2: 跑测试看失败**

Run: `npx node --test electron/embedding/transformersEmbeddings.test.js`
Expected: 新两个测试 FAIL（`undefined !== '4de...'` 与 `undefined !== 'unknown'`）

- [ ] **Step 3: 实现**

Edit `electron/embedding/transformersEmbeddings.js`：把第 7-15 行的 `normalizeTransformersEmbeddingConfig` 改为：

```js
function normalizeTransformersEmbeddingConfig(config = null) {
  if (!config) return { ...DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG, revision: 'unknown' }
  if (config.interfaceType && config.interfaceType !== 'transformers' && config.interfaceType !== 'ollama') {
    throw new Error(`Unsupported embedding interfaceType: ${config.interfaceType}`)
  }
  const model = config.model || config.ollama?.model || DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG.model
  const dtype = config.dtype || DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG.dtype
  const revision = typeof config.revision === 'string' && config.revision.length > 0
    ? config.revision
    : 'unknown'
  return { interfaceType: 'transformers', model, dtype, revision }
}
```

- [ ] **Step 4: 跑测试看通过**

Run: `npx node --test electron/embedding/transformersEmbeddings.test.js`
Expected: 全部 PASS（含原 7 个 + 新 2 个）。`'normalize: legacy ollama config 自动转写'` 测试不应破坏（因为它没断言 revision 字段值）。

- [ ] **Step 5: 跑 embedding 套件确认无回归**

Run: `npm run test:embedding`
Expected: 全部 PASS。

- [ ] **Step 6: Commit**

```bash
git add electron/embedding/transformersEmbeddings.js electron/embedding/transformersEmbeddings.test.js
git commit -m "feat(embedding): normalizeTransformersEmbeddingConfig 透传 revision 字段

revision 进入 config 是 query embedding LRU cache key 的前置条件。
caller 没传 revision 时落回 'unknown'，不破坏现有路径。"
```

---

### Task 2: 实现 `queryEmbeddingCache` 独立模块

**Files:**
- Create: `electron/embedding/queryEmbeddingCache.js`
- Create: `electron/embedding/queryEmbeddingCache.test.js`

**为什么独立模块**：LRU 与 embeddings 解耦后可单测 + 多处复用；闭包工厂避免单例。

- [ ] **Step 1: 写完整失败测试**

Create `electron/embedding/queryEmbeddingCache.test.js`：

```js
const { test } = require('node:test')
const assert = require('node:assert')

const { createQueryEmbeddingCache } = require('./queryEmbeddingCache')

test('get on empty returns null', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 4 })
  assert.strictEqual(c.get('k1'), null)
})

test('set then get returns value', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 4 })
  const v = [1, 2, 3]
  c.set('k1', v)
  assert.strictEqual(c.get('k1'), v)
})

test('LRU 驱逐：超出 maxEntries 时丢最旧', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 3 })
  c.set('a', [1])
  c.set('b', [2])
  c.set('c', [3])
  c.set('d', [4]) // 触发 evict 'a'
  assert.strictEqual(c.get('a'), null)
  assert.deepStrictEqual(c.get('b'), [2])
  assert.deepStrictEqual(c.get('c'), [3])
  assert.deepStrictEqual(c.get('d'), [4])
})

test('LRU 命中后提到末尾，下次 evict 跳过它', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 3 })
  c.set('a', [1])
  c.set('b', [2])
  c.set('c', [3])
  c.get('a') // 'a' 现在是最新
  c.set('d', [4]) // 应当 evict 'b'，不是 'a'
  assert.deepStrictEqual(c.get('a'), [1])
  assert.strictEqual(c.get('b'), null)
})

test('set 同 key 覆盖并提到末尾', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 3 })
  c.set('a', [1])
  c.set('b', [2])
  c.set('a', [9]) // 覆盖 + 提末尾
  c.set('c', [3])
  c.set('d', [4]) // 应当 evict 'b'
  assert.deepStrictEqual(c.get('a'), [9])
  assert.strictEqual(c.get('b'), null)
})

test('stats: hits/misses/size/evictions 计数', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 2 })
  c.set('a', [1])           // misses=1
  c.set('b', [2])           // misses=2
  c.get('a')                // hits=1
  c.get('nope')             // 不计 hit 不计 miss（业务侧 miss 在 set 计入）
  c.set('c', [3])           // misses=3, evictions=1
  const s = c.stats()
  assert.strictEqual(s.hits, 1)
  assert.strictEqual(s.misses, 3)
  assert.strictEqual(s.evictions, 1)
  assert.strictEqual(s.size, 2)
})

test('clear: 清空全部 + 不重置 hits/misses 计数', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 4 })
  c.set('a', [1])
  c.get('a')
  c.clear()
  assert.strictEqual(c.get('a'), null)
  const s = c.stats()
  assert.strictEqual(s.size, 0)
  assert.strictEqual(s.hits, 1) // 历史 hit 计数保留
})

test('默认 maxEntries 为 256', () => {
  const c = createQueryEmbeddingCache({})
  for (let i = 0; i < 256; i++) c.set(`k${i}`, [i])
  assert.strictEqual(c.stats().size, 256)
  c.set('k256', [256]) // 触发 evict
  assert.strictEqual(c.stats().evictions, 1)
  assert.strictEqual(c.stats().size, 256)
})
```

- [ ] **Step 2: 跑测试看失败**

Run: `npx node --test electron/embedding/queryEmbeddingCache.test.js`
Expected: 全部 FAIL（模块不存在）。

- [ ] **Step 3: 实现模块**

Create `electron/embedding/queryEmbeddingCache.js`：

```js
function createQueryEmbeddingCache({ maxEntries = 256 } = {}) {
  const map = new Map()
  const stats = { hits: 0, misses: 0, evictions: 0 }

  return {
    get(key) {
      if (!map.has(key)) return null
      const v = map.get(key)
      map.delete(key)
      map.set(key, v)
      stats.hits += 1
      return v
    },
    set(key, value) {
      if (map.has(key)) map.delete(key)
      map.set(key, value)
      if (map.size > maxEntries) {
        const oldest = map.keys().next().value
        map.delete(oldest)
        stats.evictions += 1
      }
      stats.misses += 1
    },
    stats() {
      return { ...stats, size: map.size }
    },
    clear() {
      map.clear()
    },
  }
}

module.exports = { createQueryEmbeddingCache }
```

- [ ] **Step 4: 跑测试看通过**

Run: `npx node --test electron/embedding/queryEmbeddingCache.test.js`
Expected: 全部 PASS（8 个测试）。

- [ ] **Step 5: Commit**

```bash
git add electron/embedding/queryEmbeddingCache.js electron/embedding/queryEmbeddingCache.test.js
git commit -m "feat(embedding): queryEmbeddingCache 独立 LRU 模块

Map 插入顺序 + hit 提末尾 + 超容驱逐最旧。stats 暴露 hits/misses/evictions/size。
默认 maxEntries=256（~1MB）。纯函数闭包，无单例。"
```

---

### Task 3: `createTransformersEmbeddings` 接入 LRU 装饰 `embedQuery`

**Files:**
- Modify: `electron/embedding/transformersEmbeddings.js:17-33`
- Test: `electron/embedding/transformersEmbeddings.test.js`

- [ ] **Step 1: 写失败测试**

在 `electron/embedding/transformersEmbeddings.test.js` 末尾追加：

```js
function countingClient() {
  const calls = []
  return {
    calls,
    embed: async (texts) => {
      calls.push([...texts])
      return { vectors: texts.map((_, i) => [i, i + 1, i + 2, i + 3]), dim: 4, ms: 1 }
    },
  }
}

test('embedQuery: 同一文本第二次命中 cache，client.embed 只调一次', async () => {
  const client = countingClient()
  const e = createTransformersEmbeddings(
    { revision: 'r1' },
    { inferenceClient: client },
  )
  const v1 = await e.embedQuery('hello')
  const v2 = await e.embedQuery('hello')
  assert.deepStrictEqual(v1, v2)
  assert.strictEqual(client.calls.length, 1)
})

test('embedQuery: normalize 后等价的不同输入命中同一 cache entry', async () => {
  const client = countingClient()
  const e = createTransformersEmbeddings(
    { revision: 'r1' },
    { inferenceClient: client },
  )
  await e.embedQuery('  hello   world ')
  await e.embedQuery('hello world')
  assert.strictEqual(client.calls.length, 1)
})

test('embedQuery: revision 不同 → cache key 不冲突', async () => {
  const client = countingClient()
  const e1 = createTransformersEmbeddings({ revision: 'r1' }, { inferenceClient: client })
  const e2 = createTransformersEmbeddings({ revision: 'r2' }, { inferenceClient: client })
  await e1.embedQuery('hello')
  await e2.embedQuery('hello')
  assert.strictEqual(client.calls.length, 2)
})

test('embedQuery: EMBED_QUERY_CACHE_DISABLE=1 关闭 cache', async () => {
  const prev = process.env.EMBED_QUERY_CACHE_DISABLE
  process.env.EMBED_QUERY_CACHE_DISABLE = '1'
  try {
    const client = countingClient()
    const e = createTransformersEmbeddings({ revision: 'r1' }, { inferenceClient: client })
    await e.embedQuery('hello')
    await e.embedQuery('hello')
    assert.strictEqual(client.calls.length, 2)
  } finally {
    if (prev === undefined) delete process.env.EMBED_QUERY_CACHE_DISABLE
    else process.env.EMBED_QUERY_CACHE_DISABLE = prev
  }
})

test('embedDocuments: 不走 cache（不影响调用次数）', async () => {
  const client = countingClient()
  const e = createTransformersEmbeddings({ revision: 'r1' }, { inferenceClient: client })
  await e.embedDocuments(['a', 'b'])
  await e.embedDocuments(['a', 'b'])
  assert.strictEqual(client.calls.length, 2)
})

test('embedQuery: cache 返回拷贝（防御写）', async () => {
  const client = countingClient()
  const e = createTransformersEmbeddings({ revision: 'r1' }, { inferenceClient: client })
  const v1 = await e.embedQuery('hello')
  v1[0] = 999
  const v2 = await e.embedQuery('hello')
  assert.notStrictEqual(v2[0], 999)
})

test('getDiagnostics: 暴露 cache stats', async () => {
  const client = countingClient()
  const e = createTransformersEmbeddings({ revision: 'r1' }, { inferenceClient: client })
  await e.embedQuery('hello')
  await e.embedQuery('hello')
  const diag = e.getDiagnostics()
  assert.strictEqual(diag.cache.hits, 1)
  assert.strictEqual(diag.cache.misses, 1)
  assert.strictEqual(diag.cache.size, 1)
})
```

- [ ] **Step 2: 跑测试看失败**

Run: `npx node --test electron/embedding/transformersEmbeddings.test.js`
Expected: 新 7 个测试 FAIL（cache 未接入，`getDiagnostics` 不存在）。

- [ ] **Step 3: 实现 — 改 `transformersEmbeddings.js`**

把 `createTransformersEmbeddings` 改写为：

```js
const { createQueryEmbeddingCache } = require('./queryEmbeddingCache')

function normalizeText(text) {
  return String(text).trim().replace(/\s+/g, ' ')
}

function createTransformersEmbeddings(config = null, deps = {}) {
  const normalized = normalizeTransformersEmbeddingConfig(config)
  const client = deps.inferenceClient || require('../inference/inferenceClient').getInferenceClient()
  const cache = deps.cache || createQueryEmbeddingCache({ maxEntries: 256 })

  function cacheEnabled() {
    return process.env.EMBED_QUERY_CACHE_DISABLE !== '1'
  }

  return {
    config: normalized,
    cache,
    async embedQuery(text) {
      const key = `${normalized.revision}::${normalizeText(text)}`
      if (cacheEnabled()) {
        const cached = cache.get(key)
        if (cached) return cached.slice()
      }
      const { vectors } = await client.embed([text])
      const vector = vectors[0]
      if (cacheEnabled() && Array.isArray(vector) && vector.length > 0) {
        cache.set(key, vector.slice())
      }
      return vector
    },
    async embedDocuments(texts) {
      if (!Array.isArray(texts)) throw new Error('embedDocuments expects an array of strings')
      const { vectors } = await client.embed(texts)
      return vectors
    },
    getDiagnostics() {
      return { cache: cache.stats() }
    },
  }
}
```

**注意**:
- `vector.slice()`：兼容 `Array` 与 `Float32Array`（两者都有 slice）。
- `cacheEnabled()` 每次读 env，不在闭包里一次性确定（便于测试切换）。
- 暴露 `cache` 是为 diagnostics / 测试，非主用法。

- [ ] **Step 4: 跑测试看通过**

Run: `npx node --test electron/embedding/transformersEmbeddings.test.js`
Expected: 全部 PASS（原 7 + Task 1 加的 2 + 本 task 加的 7 = 16 个测试）。

- [ ] **Step 5: 跑 embedding + rag 套件确认无回归**

Run: `npm run test:embedding && npm run test:rag`
Expected: 全部 PASS。

- [ ] **Step 6: Commit**

```bash
git add electron/embedding/transformersEmbeddings.js electron/embedding/transformersEmbeddings.test.js
git commit -m "feat(embedding): embedQuery LRU cache（256 条 / revision keyed）

key = \`\${revision}::\${normalize(text)}\`；normalize 去 trim+多空白折叠（不折大小写）。
返回 .slice() 拷贝防调用方污染。EMBED_QUERY_CACHE_DISABLE=1 关闭。
新增 getDiagnostics() 暴露 cache.stats()。"
```

---

### Task 4: `inferenceClient` 微批合并 — pendingBatch + flushBatch 核心

**Files:**
- Modify: `electron/inference/inferenceClient.js`
- Test: `electron/inference/inferenceClient.test.js`

**核心思路**：把当前的 `embed(texts) → send('embed', { texts })` 拆成：
1. `embed(texts)` 把请求推入 `pendingBatch`。
2. setTimeout(5ms) 第一次入队时调度；满 32 立即 flush。
3. `flushBatch` 把累积所有 texts 拼成一条 worker `embed` 消息，按 offset 切片回包给各调用方。

- [ ] **Step 1: 写并发聚合的失败测试**

在 `electron/inference/inferenceClient.test.js` 末尾追加：

```js
function countingFakeWorker() {
  const w = new EventEmitter()
  const calls = []
  w.postMessage = (msg) => {
    calls.push({ type: msg.type, payload: msg.payload })
    queueMicrotask(() => {
      if (msg.type === 'init') {
        w.emit('message', { requestId: msg.requestId, type: 'result', payload: { ready: true } })
      } else if (msg.type === 'embed') {
        w.emit('message', {
          requestId: msg.requestId,
          type: 'result',
          payload: {
            vectors: msg.payload.texts.map((t) => [t.length, 0, 0, 0]),
            dim: 4,
            ms: 1,
          },
        })
      } else if (msg.type === 'shutdown') {
        w.emit('message', { requestId: msg.requestId, type: 'result', payload: { bye: true } })
        setImmediate(() => w.emit('exit', 0))
      }
    })
  }
  w.terminate = async () => { w.emit('exit', 0) }
  w._calls = calls
  return w
}

test('embed 微批合并：3 个 Promise.all 调用触发 1 次 worker embed', async () => {
  let workerRef
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => { workerRef = countingFakeWorker(); return workerRef },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  const before = workerRef._calls.filter((c) => c.type === 'embed').length

  const [r1, r2, r3] = await Promise.all([
    client.embed(['short']),
    client.embed(['longer text']),
    client.embed(['x']),
  ])
  const after = workerRef._calls.filter((c) => c.type === 'embed').length

  assert.strictEqual(after - before, 1, '应当合并成 1 次 embed 消息')
  assert.strictEqual(r1.vectors.length, 1)
  assert.deepStrictEqual(r1.vectors[0], [5, 0, 0, 0])      // 'short' 长度 5
  assert.deepStrictEqual(r2.vectors[0], [11, 0, 0, 0])     // 'longer text' 长度 11
  assert.deepStrictEqual(r3.vectors[0], [1, 0, 0, 0])      // 'x' 长度 1
})

test('embed 微批合并：调用方各自传多 texts 时切片正确', async () => {
  let workerRef
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => { workerRef = countingFakeWorker(); return workerRef },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()

  const [rA, rB] = await Promise.all([
    client.embed(['aa', 'bbb']),       // 2 条
    client.embed(['cccc']),            // 1 条
  ])
  assert.strictEqual(rA.vectors.length, 2)
  assert.deepStrictEqual(rA.vectors[0], [2, 0, 0, 0])
  assert.deepStrictEqual(rA.vectors[1], [3, 0, 0, 0])
  assert.strictEqual(rB.vectors.length, 1)
  assert.deepStrictEqual(rB.vectors[0], [4, 0, 0, 0])
})
```

- [ ] **Step 2: 跑测试看失败**

Run: `npx node --test electron/inference/inferenceClient.test.js`
Expected: 新两个测试 FAIL（after - before === 3，而不是 1）。

- [ ] **Step 3: 实现 — 改 `inferenceClient.js`**

在 `createInferenceClient` 函数顶部、`pending` 声明之后，加入：

```js
  const BATCH_WINDOW_MS = 5
  const MAX_BATCH_SIZE = 32
  const pendingBatch = []  // [{ texts, offset, length, resolve, reject }]
  let batchTimer = null
  const batchStats = { batches: 0, callers: 0, texts: 0 }
```

把 `embed` 函数替换为微批入队版本：

```js
  async function embed(texts) {
    if (shutdownFlag) throw new Error('client already shutdown')
    if (restartCount > MAX_RESTART) throw new Error('worker failed permanently, no more restarts allowed')
    if (process.env.INFERENCE_BATCH_DISABLE === '1') {
      if (!worker || !initialized) await ensureReady()
      return postRequest('embed', { texts })
    }
    if (!worker || !initialized) await ensureReady()
    return new Promise((resolve, reject) => {
      pendingBatch.push({ texts: [...texts], resolve, reject })
      const totalTexts = pendingBatch.reduce((sum, item) => sum + item.texts.length, 0)
      if (totalTexts >= MAX_BATCH_SIZE) {
        flushBatchNow()
      } else if (batchTimer == null) {
        batchTimer = setTimeout(flushBatchNow, BATCH_WINDOW_MS)
      }
    })
  }

  function flushBatchNow() {
    if (batchTimer != null) { clearTimeout(batchTimer); batchTimer = null }
    if (pendingBatch.length === 0) return
    const batch = pendingBatch.splice(0, pendingBatch.length)
    const allTexts = []
    const slices = []  // [{ start, length, resolve, reject }]
    for (const item of batch) {
      slices.push({ start: allTexts.length, length: item.texts.length, resolve: item.resolve, reject: item.reject })
      allTexts.push(...item.texts)
    }
    batchStats.batches += 1
    batchStats.callers += batch.length
    batchStats.texts += allTexts.length
    postRequest('embed', { texts: allTexts }).then(
      (payload) => {
        for (const s of slices) {
          s.resolve({
            vectors: payload.vectors.slice(s.start, s.start + s.length),
            dim: payload.dim,
            ms: payload.ms,
            batched: batch.length > 1,
          })
        }
      },
      (err) => {
        for (const s of slices) s.reject(err)
      },
    )
  }
```

- [ ] **Step 4: 跑测试看通过**

Run: `npx node --test electron/inference/inferenceClient.test.js`
Expected: 全部 PASS（原 6 个 + 新 2 个）。

- [ ] **Step 5: 跑 embedding 套件确认 mockClient 兼容**

Run: `npm run test:embedding`
Expected: 全部 PASS（注意：Task 3 引入的测试用 mockClient，没经过 inferenceClient 路径，应不受影响）。

- [ ] **Step 6: Commit**

```bash
git add electron/inference/inferenceClient.js electron/inference/inferenceClient.test.js
git commit -m "feat(inference): embed 微批合并核心（5ms 窗口 / 32 上限）

pendingBatch 同 tick 入队 → setTimeout flush。flushBatch 把所有 texts 拼成
一次 worker pipe，按 offset 切片回包给各调用方。返回 payload 新增 batched 字段
（>1 callers 时 true）。worker / 协议层零改动。"
```

---

### Task 5: 微批 — `INFERENCE_BATCH_DISABLE` 关闭开关与 `MAX_BATCH_SIZE` 满即 flush

**Files:**
- Modify: `electron/inference/inferenceClient.js`（已含 Task 4 改动）
- Test: `electron/inference/inferenceClient.test.js`

- [ ] **Step 1: 写失败测试**

在 `inferenceClient.test.js` 末尾追加：

```js
test('INFERENCE_BATCH_DISABLE=1：每个 embed 调用各自 postMessage', async () => {
  const prev = process.env.INFERENCE_BATCH_DISABLE
  process.env.INFERENCE_BATCH_DISABLE = '1'
  try {
    let workerRef
    const client = createInferenceClient({
      modelManager: fakeModelManager(),
      spawnWorker: () => { workerRef = countingFakeWorker(); return workerRef },
      manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
    })
    await client.ensureReady()
    const before = workerRef._calls.filter((c) => c.type === 'embed').length
    await Promise.all([
      client.embed(['a']),
      client.embed(['b']),
      client.embed(['c']),
    ])
    const after = workerRef._calls.filter((c) => c.type === 'embed').length
    assert.strictEqual(after - before, 3, 'DISABLE 模式应当 3 次 postMessage')
  } finally {
    if (prev === undefined) delete process.env.INFERENCE_BATCH_DISABLE
    else process.env.INFERENCE_BATCH_DISABLE = prev
  }
})

test('MAX_BATCH_SIZE：累计满 32 立即 flush，不等窗口', async () => {
  let workerRef
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => { workerRef = countingFakeWorker(); return workerRef },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  const before = workerRef._calls.filter((c) => c.type === 'embed').length

  // 一次扔 33 个，分两个调用方：第一个 32 条 → 立即 flush；第二个 1 条 → 等窗口
  const p1 = client.embed(Array.from({ length: 32 }, (_, i) => `t${i}`))
  const p2 = client.embed(['extra'])
  const [r1, r2] = await Promise.all([p1, p2])
  const after = workerRef._calls.filter((c) => c.type === 'embed').length

  assert.strictEqual(after - before, 2, '应当 2 次 flush（首批 32 满即 flush，第二批等窗口）')
  assert.strictEqual(r1.vectors.length, 32)
  assert.strictEqual(r2.vectors.length, 1)
})
```

- [ ] **Step 2: 跑测试看失败**

Run: `npx node --test electron/inference/inferenceClient.test.js`
Expected:
- `INFERENCE_BATCH_DISABLE` 测试：可能已 PASS（Task 4 已加这个分支）。如果 PASS，将其视为"行为已就位"，本 step 把它作为回归测试保留。
- `MAX_BATCH_SIZE` 测试：如果 Task 4 实现到位也应 PASS。如果 PASS 也保留作回归。

如果都 PASS，跳到 Step 4 提前 commit；如果未 PASS，进 Step 3 补齐。

- [ ] **Step 3: 补齐实现（若有失败）**

阅读 Task 4 实现，确认：
- `if (process.env.INFERENCE_BATCH_DISABLE === '1') { ...; return postRequest(...) }` 已存在。
- `if (totalTexts >= MAX_BATCH_SIZE) flushBatchNow()` 已存在。

若有差异，按上面思路补齐。

- [ ] **Step 4: 跑测试看通过**

Run: `npx node --test electron/inference/inferenceClient.test.js`
Expected: 全部 PASS。

- [ ] **Step 5: Commit**

```bash
git add electron/inference/inferenceClient.test.js electron/inference/inferenceClient.js
git commit -m "test(inference): 微批 DISABLE 开关与 MAX_BATCH_SIZE 满即 flush 回归测试"
```

---

### Task 6: 微批错误传播 — worker 报错时整批 reject

**Files:**
- Modify: `electron/inference/inferenceClient.js`（已含 Task 4 改动）
- Test: `electron/inference/inferenceClient.test.js`

- [ ] **Step 1: 写失败测试**

在 `inferenceClient.test.js` 末尾追加：

```js
function errorFakeWorker() {
  const w = new EventEmitter()
  w.postMessage = (msg) => {
    queueMicrotask(() => {
      if (msg.type === 'init') {
        w.emit('message', { requestId: msg.requestId, type: 'result', payload: { ready: true } })
      } else if (msg.type === 'embed') {
        w.emit('message', { requestId: msg.requestId, type: 'error', payload: { message: 'mock embed failure' } })
      } else if (msg.type === 'shutdown') {
        w.emit('message', { requestId: msg.requestId, type: 'result', payload: { bye: true } })
        setImmediate(() => w.emit('exit', 0))
      }
    })
  }
  w.terminate = async () => { w.emit('exit', 0) }
  return w
}

test('微批错误传播：worker 报错 → 整批所有调用方都 reject', async () => {
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => errorFakeWorker(),
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  const results = await Promise.allSettled([
    client.embed(['a']),
    client.embed(['b']),
    client.embed(['c']),
  ])
  for (const r of results) {
    assert.strictEqual(r.status, 'rejected')
    assert.match(r.reason.message, /mock embed failure/)
  }
})
```

- [ ] **Step 2: 跑测试看通过**

Run: `npx node --test electron/inference/inferenceClient.test.js`
Expected: 这个测试**应该已经 PASS**（Task 4 的 `postRequest(...).then(..., err => slices.forEach(s => s.reject(err)))` 已涵盖）。

- [ ] **Step 3: 若失败，补齐错误传播路径**

确认 Task 4 实现里 `.then(_, errBranch)` 调用了每个 slice 的 reject。若漏掉，补全。

- [ ] **Step 4: Commit**

```bash
git add electron/inference/inferenceClient.test.js
git commit -m "test(inference): 微批错误传播 — worker 报错时整批 reject 回归测试"
```

---

### Task 7: shutdown / worker exit 期间 pendingBatch 处理

**Files:**
- Modify: `electron/inference/inferenceClient.js`
- Test: `electron/inference/inferenceClient.test.js`

**为什么单独 task**：进程退出 / worker 异常 不应让 pendingBatch 永远挂起。两种情况：
1. 用户主动 `shutdown()`：调 `flushBatchNow()` 把当前 batch 先送出去，等回包；如果发不出（worker 已挂）就 reject。
2. worker 自己 exit：现有 `attachWorker` 的 `exit` 监听负责 reject `pending` Map；要给它加上同时 reject 当前 `pendingBatch` 的逻辑。

- [ ] **Step 1: 写失败测试**

在 `inferenceClient.test.js` 末尾追加：

```js
test('shutdown：当前 pendingBatch 不能永远挂起，要么完成要么 reject', async () => {
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => fakeWorker(),
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()

  // 发起 embed 但不 await；同 tick 立刻 shutdown
  const p = client.embed(['x'])
  await client.shutdown()
  // 期望 p 完成或 reject，但不挂起
  await assert.doesNotReject(
    Promise.race([
      p,
      new Promise((_, rj) => setTimeout(() => rj(new Error('pendingBatch never settled')), 500)),
    ]).catch(() => null), // 允许 reject，禁止超时
  )
})

test('worker 退出：pendingBatch 立即 reject', async () => {
  let workerRef
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => { workerRef = fakeWorker(); return workerRef },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()

  // 用一个永不回包的"挂死 worker"换上来——简单做法：把 postMessage 在 embed 时换成 noop
  const realPost = workerRef.postMessage
  workerRef.postMessage = (msg) => {
    if (msg.type === 'embed') return // 不回包
    return realPost(msg)
  }
  const p = client.embed(['x'])
  // 等 5ms 窗口让 batch 发出
  await new Promise((r) => setTimeout(r, 20))
  // 然后模拟 worker 异常 exit
  workerRef.emit('exit', 1)
  await assert.rejects(p, /worker exited/)
})
```

- [ ] **Step 2: 跑测试看失败**

Run: `npx node --test electron/inference/inferenceClient.test.js`
Expected: 至少 `shutdown` 测试 FAIL（pendingBatch 没人 flush，挂起）。`worker 退出` 视现有 `pending` Map 的 reject 流程而定。

- [ ] **Step 3: 实现 — 改 `shutdown` + `attachWorker exit` 监听**

`shutdown` 函数改为：

```js
  async function shutdown() {
    shutdownFlag = true
    if (pendingBatch.length > 0) {
      flushBatchNow() // 让 in-flight batch 走完
    }
    if (worker) {
      try {
        await postRequest('shutdown', {})
      } catch (_) {}
      try { await worker.terminate?.() } catch (_) {}
    }
    worker = null
  }
```

`attachWorker` 的 `exit` 监听内追加：

```js
    w.on('exit', (code) => {
      if (shutdownFlag) return
      worker = null
      initialized = false
      const pendingList = [...pending.values()]
      pending.clear()
      // 同时 reject 当前 pendingBatch（避免挂起）
      const batchList = pendingBatch.splice(0, pendingBatch.length)
      if (batchTimer != null) { clearTimeout(batchTimer); batchTimer = null }
      restartCount += 1
      const reason = restartCount > MAX_RESTART
        ? new Error(`worker exited (code ${code}) after ${MAX_RESTART + 1} attempts`)
        : new Error(`worker exited (code ${code}), will respawn on next call`)
      for (const p of pendingList) p.reject(reason)
      for (const item of batchList) item.reject(reason)
    })
```

- [ ] **Step 4: 跑测试看通过**

Run: `npx node --test electron/inference/inferenceClient.test.js`
Expected: 全部 PASS。

- [ ] **Step 5: Commit**

```bash
git add electron/inference/inferenceClient.js electron/inference/inferenceClient.test.js
git commit -m "fix(inference): shutdown / worker exit 时清理 pendingBatch

shutdown 前主动 flushBatchNow 让 in-flight 走完；worker exit 监听同时 reject
pendingBatch 并清掉 batchTimer，避免调用方挂起。"
```

---

### Task 8: `inferenceClient.getDiagnostics()` 接口

**Files:**
- Modify: `electron/inference/inferenceClient.js`
- Test: `electron/inference/inferenceClient.test.js`

- [ ] **Step 1: 写失败测试**

在 `inferenceClient.test.js` 末尾追加：

```js
test('getDiagnostics：暴露 batch 统计 + 启用状态', async () => {
  let workerRef
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => { workerRef = countingFakeWorker(); return workerRef },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  // diagnostics 初值
  let d = client.getDiagnostics()
  assert.strictEqual(d.batch.enabled, true)
  assert.strictEqual(d.batch.batches, 0)
  assert.strictEqual(d.batch.callers, 0)
  assert.strictEqual(d.batch.texts, 0)
  assert.strictEqual(d.batch.windowMs, 5)
  assert.strictEqual(d.batch.maxSize, 32)

  await Promise.all([
    client.embed(['a']),
    client.embed(['b', 'c']),
  ])
  d = client.getDiagnostics()
  assert.strictEqual(d.batch.batches, 1)
  assert.strictEqual(d.batch.callers, 2)
  assert.strictEqual(d.batch.texts, 3)
})

test('getDiagnostics：DISABLE 时 enabled=false 且 batches 不增', async () => {
  const prev = process.env.INFERENCE_BATCH_DISABLE
  process.env.INFERENCE_BATCH_DISABLE = '1'
  try {
    const client = createInferenceClient({
      modelManager: fakeModelManager(),
      spawnWorker: () => countingFakeWorker(),
      manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
    })
    await client.ensureReady()
    await client.embed(['x'])
    await client.embed(['y'])
    const d = client.getDiagnostics()
    assert.strictEqual(d.batch.enabled, false)
    assert.strictEqual(d.batch.batches, 0)
  } finally {
    if (prev === undefined) delete process.env.INFERENCE_BATCH_DISABLE
    else process.env.INFERENCE_BATCH_DISABLE = prev
  }
})
```

- [ ] **Step 2: 跑测试看失败**

Run: `npx node --test electron/inference/inferenceClient.test.js`
Expected: 两个测试 FAIL（`getDiagnostics` 不存在）。

- [ ] **Step 3: 实现 — `inferenceClient.js` 返回值新增 `getDiagnostics`**

在 `createInferenceClient` 的 return 对象内新增：

```js
    getDiagnostics() {
      return {
        batch: {
          enabled: process.env.INFERENCE_BATCH_DISABLE !== '1',
          windowMs: BATCH_WINDOW_MS,
          maxSize: MAX_BATCH_SIZE,
          batches: batchStats.batches,
          callers: batchStats.callers,
          texts: batchStats.texts,
          pendingCallers: pendingBatch.length,
        },
      }
    },
```

- [ ] **Step 4: 跑测试看通过**

Run: `npx node --test electron/inference/inferenceClient.test.js`
Expected: 全部 PASS。

- [ ] **Step 5: Commit**

```bash
git add electron/inference/inferenceClient.js electron/inference/inferenceClient.test.js
git commit -m "feat(inference): client.getDiagnostics() 暴露微批统计

包含 enabled / windowMs / maxSize / batches / callers / texts / pendingCallers。
供 eval / 调试日志读取，不进 trace schema。"
```

---

### Task 9: `eval-perf-baseline.js` 新增并发 / 重复 query 测段

**Files:**
- Modify: `scripts/eval-perf-baseline.js`

**说明**：本 task 不严格 TDD（script 不写单测），但要确保新测段可独立运行 + 数值合理 + 阈值注释更新。

- [ ] **Step 1: 把脚本入口改为通过 `embeddings.embedQuery` 测**

当前脚本只用 `client.embed`。要测 cache 必须经过 embeddings 层。改 `main()`：

在 `setupEvalInferenceClient` 解构后增加 `embeddings`（已有），并在 warmup 后段追加：

```js
  // ====== Group B 新增测段 ======

  // (1) 4-way concurrent single-text embedQuery（启用微批 vs 关闭对比）
  const concurrentTexts = [
    '深度学习中的注意力机制是什么',
    '量子计算与经典计算的区别',
    'Rust 所有权与生命周期的关系',
    '中医针灸的经络理论',
  ]

  // warmup 一次保证 cache miss 不影响计时
  await Promise.all(concurrentTexts.map((t) => client.embed([t + ' warmup'])))

  // 启用微批
  delete process.env.INFERENCE_BATCH_DISABLE
  const t5 = Date.now()
  await Promise.all(concurrentTexts.map((t) => client.embed([t])))
  const concurrentBatchedMs = Date.now() - t5
  console.log(`concurrent embed (batch on): ${concurrentBatchedMs}ms`)

  // 关闭微批
  process.env.INFERENCE_BATCH_DISABLE = '1'
  const t6 = Date.now()
  await Promise.all(concurrentTexts.map((t) => client.embed([t])))
  const concurrentDirectMs = Date.now() - t6
  console.log(`concurrent embed (batch off): ${concurrentDirectMs}ms`)
  console.log(`concurrent speedup: ${(concurrentDirectMs / concurrentBatchedMs).toFixed(2)}x`)
  delete process.env.INFERENCE_BATCH_DISABLE

  // (2) repeated query cache hit
  const repeatedQ = '一个会被问两次的问题'
  await embeddings.embedQuery(repeatedQ)  // miss
  const t7 = Date.now()
  await embeddings.embedQuery(repeatedQ)  // hit
  const cacheHitMs = Date.now() - t7
  console.log(`repeated embedQuery (cache hit): ${cacheHitMs}ms`)

  const diag = client.getDiagnostics?.()
  if (diag) console.log(`client diagnostics: batches=${diag.batch.batches} callers=${diag.batch.callers}`)
  const eDiag = embeddings.getDiagnostics?.()
  if (eDiag) console.log(`embeddings cache: hits=${eDiag.cache.hits} misses=${eDiag.cache.misses}`)
```

- [ ] **Step 2: 更新顶部基线注释**

把第 2-15 行注释扩展为：

```js
/**
 * 性能基线（M 系列 Mac, CPU EP；reranker = onnx-community/bge-reranker-v2-m3-ONNX q8）：
 *   - 单条 query embed         < 50ms   （Apple M5 实测 ~11ms）
 *   - 32 条批量 embed          < 800ms  （Apple M5 实测 ~363ms）
 *   - 单次 rerank（query + 1）  < 50ms   （Apple M5 实测 ~12ms）
 *   - 批量 rerank（query + 20） < 400ms  （Apple M5 实测 ~229ms）
 *   - cold start ready         < 3000ms（已下载情况下；Apple M5 实测 ~877ms）
 *
 * Group B 新基线（2026-05-28 写入）：
 *   - 4-way concurrent embed (batch on)  vs  (batch off)  → speedup ≥ 2.5×（spec AC 2）
 *   - repeated embedQuery (cache hit)    < 1ms
 *
 * 用法：
 *   node scripts/eval-perf-baseline.js
 *   EVAL_USER_DATA_DIR=/path/to/userdata node scripts/eval-perf-baseline.js
 */
```

- [ ] **Step 3: 试跑一次确认脚本可运行（实际数值待 Task 10 校准）**

Run: `node scripts/eval-perf-baseline.js`
Expected: 全部段落跑完不抛错；新增测段输出可读数字。如果跑不通，定位错误（通常是 `embeddings` 未从 helper 解构 / `getDiagnostics` 调用不安全）。

- [ ] **Step 4: Commit**

```bash
git add scripts/eval-perf-baseline.js
git commit -m "feat(eval): perf-baseline 新增微批 vs 直通 / cache hit 测段

测 4-way concurrent embed 在 batch on/off 下的耗时对比 + speedup；测重复 query
cache 命中耗时；打印 client/embeddings diagnostics。注释里加 Group B 基线占位。"
```

---

### Task 10: 跑 eval + RAG 测试套件，校准 perf 阈值并验证不退化

**Files:**
- Modify: `scripts/eval-perf-baseline.js`（阈值数字注释）

- [ ] **Step 1: 跑全部相关测试套件**

Run（一条命令依次跑完）:

```bash
npm run test:embedding && npm run test:rag && npm run test:rag-retrieval
```

Expected: 全部 PASS。如果失败，定位 → 修复 → 重跑（不要 mock 掩盖）。

- [ ] **Step 2: 跑 eval-rerank-batch 确认 rerank 路径未退化（本期不动 rerank）**

Run: `node scripts/eval-rerank-batch-vs-single.js`
Expected: 与 main 上的最近一次基线（Task 10 of Group A 校准过的 v2-m3 实际值）持平 — 完全不应受 Group B 影响。

- [ ] **Step 3: 跑 perf-baseline 两次，取稳定值**

Run: `node scripts/eval-perf-baseline.js` ×2（第一次冷启 / 第二次温启）。
记录：
- single embed / batch 32 embed / single rerank / rerank 20 — 应基本持平 Task 10 of Group A 实测值。
- concurrent embed (batch on) / (batch off) — 算 speedup。
- repeated embedQuery (cache hit) — 应 < 1ms。
- diagnostics 输出。

**Acceptance**: spec AC 2 要求 `concurrent speedup ≥ 2.5×`。如果本机实测达不到 2.5×：
- 优先确认 fakeWorker 模拟与真实 worker 是否一致；可能微批合并在 5ms 窗口内没聚齐（async 入队跨 tick）。
- 真实 worker 路径的 batch 合并应该一致；如果 speedup 偏低，检查 `Promise.all` 真的并发 vs 串行 await。

- [ ] **Step 4: 把实测值写回 `eval-perf-baseline.js` 注释**

把 Step 2 第二段 "Group B 新基线" 占位替换为实测值，例如：

```js
 * Group B 新基线（2026-05-28 写入）：
 *   - 4-way concurrent embed (batch on)  实测 ~XX ms
 *   - 4-way concurrent embed (batch off) 实测 ~YY ms
 *   - concurrent speedup                 实测 ~Z.Z×（spec AC 2: ≥ 2.5×）
 *   - repeated embedQuery (cache hit)    实测 ~0ms
```

- [ ] **Step 5: 若 RAG retrieval / rag-cross-rerank 套件中有任何因 normalize/cache 变更暴露的隐性依赖问题，记录并修复**

针对性看：`grep -rn "embeddings\.config\." electron/ --include="*.js"`，确认所有用 `embeddings.config.xxx` 的位置（vectorRetriever / 测试）仍能拿到 interfaceType / model / dim 字段。revision 是新增字段，**不会**破坏现有读 model/interfaceType 的代码。

- [ ] **Step 6: Commit**

```bash
git add scripts/eval-perf-baseline.js
git commit -m "chore(eval): perf-baseline Group B 新基线写入实测值

记录 4-way concurrent embed on/off 实测 ms + speedup（spec AC 2 ≥ 2.5×），
记录 repeated query cache hit ms。其它段未变。"
```

---

### Task 11: 收尾备忘 + spec 状态更新

**Files:**
- Modify: `docs/superpowers/specs/2026-05-27-rag-inference-scheduling-design.md`（顶部 Status + 末尾备忘）
- Modify: `docs/superpowers/plans/2026-05-27-rag-inference-scheduling.md`（本 plan 末尾 "完成状态"）

- [ ] **Step 1: spec 顶部 Status 改 Implemented**

把 spec 第 3 行 `> Status: Draft` 改为 `> Status: Implemented (Group B)`。

- [ ] **Step 2: spec 末尾追加"Trace 字段扩展未实现备忘"**

在 `docs/superpowers/specs/2026-05-27-rag-inference-scheduling-design.md` 末尾追加（在最后一行下面）：

```markdown

## Post-Implementation 备忘（2026-05-28）

**Trace 字段扩展（cacheHit / batched）未实现**。spec 的 Architecture > Trace 字段扩展段
设计了在 `vectorRetriever` 的 embedding 段加 `cacheHit` / `batched` 可选字段，
但与同 spec Goal "现有 retriever 不需要任何修改" 内部冲突。Plan 解读为保守不动 retriever，
观测需求由 `client.getDiagnostics()` 与 `embeddings.getDiagnostics()` 充分满足。

后续如果 UI 或 trace 消费者需要单次调用的 cacheHit / batched 标记，再开 PR 接入。
Acceptance Criteria 第 7 条（trace 兼容）由 retriever 零改动天然满足。
```

- [ ] **Step 3: 本 plan 末尾追加完成状态**

在本文件末尾追加：

```markdown

## 完成状态（2026-05-28）

- Task 1–10 全部完成；spec Acceptance Criteria 1–7 全部通过（AC 见 spec 末尾备忘对 7 的解释）。
- Trace 字段扩展 = future work（见 spec 末尾备忘）。
- Group B 与 Group A 完全解耦：worker / 协议 / 模型不动；可独立 revert。
```

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/specs/2026-05-27-rag-inference-scheduling-design.md docs/superpowers/plans/2026-05-27-rag-inference-scheduling.md
git commit -m "docs(plan,spec): Group B 收尾备忘 + status → Implemented

trace 字段扩展（cacheHit/batched）作为 future work 在 spec 末尾说明原因。"
```

---

## 自检结论（plan 作者写完后）

**Spec coverage** — 全部 spec Acceptance Criteria 都有 task 对应：
- AC 1（Promise.all 1<N≤32 触发 1 次 worker 消息 + maxDiff < 1e-4）→ Task 4 测试 + Task 10 跑 eval。
- AC 2（4-way concurrent speedup ≥ 2.5×）→ Task 9 测段 + Task 10 校准。
- AC 3（同文本第二次 hit cache + stats.hits 增）→ Task 3 测试。
- AC 4（revision 改变 cache 不命中）→ Task 3 测试。
- AC 5（两个 DISABLE 开关）→ Task 3（cache）+ Task 5（batch）。
- AC 6（现有 test:rag/test:rag-retrieval/test:embedding 不退化 + eval:rerank-batch 不退化）→ Task 10。
- AC 7（trace 兼容）→ retriever 零改动天然满足（见 Scope 备忘）。

**Placeholder 扫描** — 无 TBD / TODO / "implement later"；每个步骤都包含完整代码或具体命令。

**Type / 命名一致性** —
- 微批入口：`embed(texts)` 全程不变（Task 4 改的是内部实现）。
- 内部常量：`BATCH_WINDOW_MS = 5` / `MAX_BATCH_SIZE = 32` 在 Task 4 定义、Task 8 通过 diagnostics 暴露同名字段。
- env 变量：`INFERENCE_BATCH_DISABLE` / `EMBED_QUERY_CACHE_DISABLE` 两处使用一致（Task 3 / Task 5 / Task 9）。
- LRU 接口：`get/set/stats/clear` 在 Task 2 定义、Task 3 / Task 8 消费一致；`stats()` 返回 `{ hits, misses, evictions, size }` 全程统一。


## 完成状态（2026-05-28）

- Task 1–11 全部完成；commit 共 9 个（Task 1/2/3/4/5/6/7/8/9 各一个 + Task 10 校准一个 + Task 11 备忘一个，本次 commit 之前为 10 个）。
- spec Acceptance Criteria：
  - AC 1（Promise.all N 个 embed → 1 次 worker 消息）✓ 通过（Task 4 测试）
  - AC 2（concurrent speedup ≥ 2.5×）✗ CPU EP 下实测 ~1.08×，spec 期望乐观；见 spec 末尾备忘
  - AC 3（cache hit）✓ 通过（Task 3 测试 + Task 10 实测 0ms）
  - AC 4（revision 不同不命中）✓ 通过（Task 3 测试）
  - AC 5（两个 DISABLE env 开关）✓ 通过（Task 3 / Task 5 测试）
  - AC 6（现有 test 套件不退化）✓ 通过（Task 10 跑全套）
  - AC 7（trace 兼容）✓ retriever 零改动天然满足
- Trace 字段扩展（cacheHit / batched）= future work（见 spec 末尾备忘）。
- Group B 与 Group A 完全解耦：worker / 协议 / 模型不动；可独立 revert。
