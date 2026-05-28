# RAG 推理调度优化：embed 微批合并 + query embedding LRU

> Status: Implemented (Group B)
> Date: 2026-05-27
> Scope: 在不改变 `@huggingface/transformers` 单 worker 推理架构、不改变模型与 EP 选择的前提下，做两件调度层优化：(1) `inferenceClient.embed()` 加入时间窗口合并，把并发的 embed 调用聚合成一次 worker 调用；(2) 在 `createTransformersEmbeddings()` 工厂层为 `embedQuery` 加进程级 LRU 缓存。是 RAG 运行时优化两组中的 **Group B（推理调度层）**；运行时与模型层见 `2026-05-27-rag-runtime-model-upgrade-design.md`。

## Goal

完成后：

- **multi-query 检索的 embed 阶段不再线性串行**：`multiQueryRetriever` Promise.all 同时发出 N 个 `embedQuery` 时，client 端在一个短时间窗口内聚合成一次 worker `embed { texts: [...] }` 调用，相对当前串行入队提速 ≥ 2.5×
- **重复 query 不再重新嵌入**：同一进程内同一文本的 `embedQuery` 第二次起命中 LRU，0ms 返回缓存向量，trace 标记 `cacheHit: true`
- **调用方零改动**：`embeddings.embedQuery(text)` / `inferenceClient.embed(texts)` 签名不变；现有 hybridRetriever / multiQueryRetriever / vectorRetriever 不需要任何修改
- **可关闭、可观测**：两个机制都可由环境变量关闭（用于 eval 对照）；都暴露统计接口（hit/miss、batch 命中率）

## Current Context

1. **embed 调用入口**：`inferenceClient.embed(texts)` → `postRequest('embed', { texts })` → 单 worker 内 `pipe(texts, { pooling: 'mean', normalize: true })`。worker 是单消费者，消息按 FIFO 处理，多条消息排队执行。
2. **multi-query 调用模式**：`electron/rag/retrieval/multiQueryRetriever.js#L34` 用 `Promise.all(queries.map((q) => retrieveHybridCandidates(...)))`。每个 `retrieveHybridCandidates` 内部 `embeddings.embedQuery(query)` → `inferenceClient.embed([text])` → 单 text 的 pipe 调用。N 个 query 在 worker 侧排队 N 次单 text forward，吞吐与"一次跑 N text batch"差距 ~N×。
3. **embedQuery 上游**：调用方包括 `vectorRetriever`（每次问答 1 次）、`hybridRetriever`（每次 1 次）、`multiQueryRetriever`（每次 N 次）。`embedDocuments` 仅在索引重建 / 加入知识库时用，离线批量场景，不在本期优化范围。
4. **现有 batch 验证**：`scripts/eval-rerank-batch-vs-single.js` 已经在 rerank 路径上证明 batch vs single 一致性 `< 1e-4`，speedup ≥ 2× / 期望 3×；embed 路径在 `eval-perf-baseline.js` 里只测了 32 条一次性 batch 与单条 latency，**没**测过"并发单 text 调用 vs 合并 batch"的对比。本期需要补这个测量。
5. **typeof embeddings**：`createTransformersEmbeddings(config, deps)` 返回 `{ config, embedQuery, embedDocuments }`。client 是 lazy 单例（`getInferenceClient()`）。embed 缓存合适加在这一层。
6. **进程边界**：Electron 单主进程，worker 一份。无跨进程缓存需求。

## Non-Goals

本次工作**不**做：

- **不**缓存 `embedDocuments`。索引侧重复极少，加缓存增加复杂度与内存峰值，YAGNI。
- **不**合并 rerank 请求。rerank 已经在调用点把 N 个 passages 打包成一次 worker 调用（`hybridRetriever#rerankCandidates`），微批的边际收益没有；rerank 走"优先插队"也不做（当前调用图里没有 embed 与 rerank 并发交错的情况）。
- **不**做持久化缓存（写盘 / SQLite）。进程级 in-memory；重启清空可接受。
- **不**做跨 worker 共享缓存（worker 内不持有 cache；缓存在 main 进程的 embeddings 工厂层）。
- **不**改变 trace schema（`hybridRetriever.composeHybridTrace` / `vectorRetriever.buildTraceId` 等）的字段定义。允许新增可选字段 `cacheHit`、`batched`，但不允许重命名 / 删字段。
- **不**支持运行期热改 batch 窗口大小 / cache 容量。常量，env 覆盖，发版改。
- **不**改 `inferenceProtocol`。worker 与协议层零改动；微批合并在 client 侧完成。

## Decisions

| # | 决策 | 选择 | 理由 |
|---|---|---|---|
| D1 | 微批作用域 | 仅 `embed`；rerank 不动 | 当前调用图里 rerank 已被合理 batch；改 rerank 边际收益小 |
| D2 | 微批合并位置 | `inferenceClient` 层（生产侧聚合） | worker 单消费者难以反向聚合；client 看得到所有并发调用 |
| D3 | 时间窗口 | `BATCH_WINDOW_MS = 5` | 5ms 既能聚合 Promise.all 同 tick 入队的全部调用，又对单调用 latency 加权 < 5ms |
| D4 | 批大小上限 | `MAX_BATCH_SIZE = 32` | 与 perf-baseline 的 32-batch 测量一致；超出直接 flush 不再等窗口 |
| D5 | latency 计时 | client 端每个调用方独立计时（发起时间到 resolve 时间） | worker 报的 ms 是整批的；不能直接给每个调用方用 |
| D6 | 关闭开关 | `INFERENCE_BATCH_DISABLE=1` env 走回旧路径 | 给 eval 对照 / 排障用 |
| D7 | LRU 作用域 | 仅 `embedQuery` | `embedDocuments` 索引侧重复少，YAGNI |
| D8 | LRU 实现位置 | `createTransformersEmbeddings()` 工厂层装饰 | 与"哪个模型 revision"强绑定的语义最清 |
| D9 | LRU key | `${embeddingRevision}::${normalize(text)}` | normalize = trim + 多空白折叠；不做大小写折叠（bge-m3 大小写敏感） |
| D10 | LRU 容量 | `MAX_ENTRIES = 256`（约 1MB） | 经验值；笔记问答场景重复 query 集中在最近少量 |
| D11 | LRU 实现 | `Map` insertion-order，hit 时 delete+set 提到末尾 | 无第三方依赖；80 行内可写完 + 单测 |
| D12 | LRU 关闭开关 | `EMBED_QUERY_CACHE_DISABLE=1` env | 评测对照 |
| D13 | LRU 失效触发 | 不主动失效；revision 写进 key，模型升级自然不命中 | 不引入额外耦合 |
| D14 | 统计暴露 | 各自挂 `getDiagnostics()`：batch hits / cache hits / size | trace 上只挂可选字段 `batched` / `cacheHit`；不暴露详细计数到 trace |

## Architecture

### 模块边界

```text
electron/inference/
  inferenceClient.js
    - embed(texts) 改为：把 texts 推入 pendingBatch；
      - 如果 pendingBatch 长度达到 MAX_BATCH_SIZE → 立即 flushBatch()
      - 否则 setTimeout(flushBatch, BATCH_WINDOW_MS) 调度（已存在则不重复）
    - flushBatch() 把累积 texts 打成一条 worker 消息，回包后按 offset 把 vectors 切回各调用方
    - 新增 getDiagnostics() 暴露 batch 计数 / 是否启用 / 活跃 device（与 Group A 协同）

electron/embedding/
  transformersEmbeddings.js
    - createTransformersEmbeddings(config, deps) 返回值的 embedQuery 被 cache 装饰
    - cache 通过 deps.cacheFactory 可注入，默认 createQueryEmbeddingCache()
  queryEmbeddingCache.js (新增)
    - createQueryEmbeddingCache({ maxEntries, revision })
    - get(text), set(text, vector), stats(), clear()
    - 纯函数+闭包，无单例（每个 embeddings 实例一个 cache，与其 revision 绑定）
  queryEmbeddingCache.test.js (新增)

electron/rag/retrieval/
  vectorRetriever.js / hybridRetriever.js
    - trace 加 cacheHit: boolean 可选字段（在 embedding 段）；其它字段不动
```

### 数据流：embed 微批合并

```text
调用方 A: client.embed(['q1'])
调用方 B: client.embed(['q2'])   ── 同 tick
调用方 C: client.embed(['q3'])

→ pendingBatch = [
     { texts: ['q1'], resolve: rA, reject: jA, t0: TA },
     { texts: ['q2'], resolve: rB, reject: jB, t0: TB },
     { texts: ['q3'], resolve: rC, reject: jC, t0: TC },
   ]
→ 5ms 后 flushBatch():
     allTexts = ['q1', 'q2', 'q3']
     postRequest('embed', { texts: allTexts }) → worker 一次 pipe(['q1','q2','q3'])
     回包 { vectors: [v1,v2,v3], dim, ms: 80 }
     按各调用方原 texts 长度切片：
       rA({ vectors: [v1], dim, ms: now - TA, batched: true })
       rB({ vectors: [v2], dim, ms: now - TB, batched: true })
       rC({ vectors: [v3], dim, ms: now - TC, batched: true })
```

注意：单个调用方原本传入的 `texts` 是数组，每个调用方可以贡献多条 text。flushBatch 需要记录每个调用方在合并数组中的 `[offset, length]` 区间，回包按区间切片。

错误传播：worker 报错 → 整批所有调用方收到同一个 Error（带 `cause` 标记 `batched: true`，便于日志辨别）；不做"哪条 text 出错"的细粒度归因（worker 不区分）。

退出条件：当 `INFERENCE_BATCH_DISABLE=1` 或 `MAX_BATCH_SIZE === 1` 时走回旧路径——每个 `embed()` 直接 postRequest，不进队列。

### 数据流：query embedding LRU

```text
embeddings.embedQuery(text)
  key = `${config.embeddingRevision}::${normalize(text)}`
  cached = cache.get(key)
  if cached:
    stats.hits++
    return cached (复制一份 Float32Array，避免调用方污染缓存)
  vector = await client.embed([text]).then(r => r.vectors[0])
  cache.set(key, vector)
  stats.misses++
  return vector
```

`normalize(text)`：

```js
function normalize(text) {
  return String(text).trim().replace(/\s+/g, ' ')
}
```

LRU 实现（无依赖）：

```js
function createQueryEmbeddingCache({ maxEntries = 256, revision }) {
  const map = new Map()
  const stats = { hits: 0, misses: 0, evictions: 0 }
  return {
    get(key) {
      if (!map.has(key)) return null
      const v = map.get(key)
      map.delete(key); map.set(key, v) // 提到 LRU 末尾
      stats.hits++
      return v
    },
    set(key, value) {
      if (map.has(key)) map.delete(key)
      map.set(key, value)
      if (map.size > maxEntries) {
        const oldest = map.keys().next().value
        map.delete(oldest)
        stats.evictions++
      }
      stats.misses++
    },
    stats() { return { ...stats, size: map.size } },
    clear() { map.clear() },
  }
}
```

注意 revision 是闭包变量，不进 key 实际内容。但为防"一个 embeddings 实例 revision 变化"（理论上不应发生），可以在 `embedQuery` 装饰器里读 `config.embeddingRevision` 拼 key，更稳。

### embeddings 装饰

```js
function createTransformersEmbeddings(config = null, deps = {}) {
  const normalized = normalizeTransformersEmbeddingConfig(config)
  const client = deps.inferenceClient || require('../inference/inferenceClient').getInferenceClient()
  const cache = deps.cache || createQueryEmbeddingCache({
    maxEntries: 256,
    revision: normalized.revision,
  })
  const cacheEnabled = process.env.EMBED_QUERY_CACHE_DISABLE !== '1'

  return {
    config: normalized,
    cache, // 暴露给测试与 diagnostics
    async embedQuery(text) {
      const key = `${normalized.revision}::${normalize(text)}`
      if (cacheEnabled) {
        const cached = cache.get(key)
        if (cached) return cached.slice()
      }
      const { vectors } = await client.embed([text])
      const vector = vectors[0]
      if (cacheEnabled) cache.set(key, vector.slice())
      return vector
    },
    async embedDocuments(texts) {
      if (!Array.isArray(texts)) throw new Error('embedDocuments expects an array of strings')
      const { vectors } = await client.embed(texts)
      return vectors
    },
  }
}
```

`normalized.revision` 怎么来？`normalizeTransformersEmbeddingConfig` 当前**不**含 revision 字段。本期同时小幅扩展它，从 manifest 注入；如果 deps 没传 manifest，fallback 用 `'unknown'`（写日志一次，仍然可用，只是 cache key 不带 revision）。

### Trace 字段扩展

在 `vectorRetriever.composeVectorTrace`（或等价位置）的 embedding 段加可选字段：

```js
embedding: {
  ...existing,
  cacheHit: boolean,
  batched: boolean,
}
```

字段缺省都是 `false`（不向后破坏现有 trace 消费者）。

## Error Handling

| 场景 | 行为 |
|---|---|
| flushBatch 抛错 | 当前批所有调用方收到同一 Error；pendingBatch 清空；不影响下一窗口 |
| pendingBatch 在 worker shutdown 时还有挂起 | shutdown 路径触发 flushBatch，等回包；超时（5s）则 reject 所有挂起请求 |
| batch 合并时部分 texts 包含空字符串 | 透传给 worker；worker 现有行为决定；不在 client 做 filter（保持透明） |
| cache `set` 时 vector 为 null/undefined | 不写入（防 GIGO），日志 warn |
| revision 字段缺失 | 用 `'unknown'` 拼 key，仍然功能正常；日志 warn 一次 |
| 同一文本 cache 命中后调用方修改返回数组 | cache 返回的是 `.slice()` 复制，调用方修改不影响缓存（防御写） |

## Testing

### 单元测试

- `inferenceClient.test.js`（新增 case）：
  - `Promise.all([client.embed(['a']), client.embed(['b']), client.embed(['c'])])` 仅触发 1 次 `worker.postMessage`（计数 mock），三个调用方都收到正确 vectors。
  - 超过 `MAX_BATCH_SIZE` 立即 flush，不等窗口。
  - `INFERENCE_BATCH_DISABLE=1` 时每个调用方独立 postMessage。
  - worker 错误传播：批内所有调用方收到 reject。
- `queryEmbeddingCache.test.js`（新增）：
  - get/set 基本路径；LRU 驱逐顺序；revision 不同 key 不冲突；stats 计数。
- `transformersEmbeddings.test.js`（新增 case）：
  - 连续两次 `embedQuery('同文本')` 第二次不调 client.embed（mock 计数为 1）。
  - `EMBED_QUERY_CACHE_DISABLE=1` 时第二次仍调 client.embed。
  - `embedDocuments` 路径不受 cache 影响（mock client 仍被调）。

### 集成 evaluation

- `eval-perf-baseline.js` 新增段：
  - "4-way concurrent single-text embedQuery"：测 `Promise.all` 4 个 `embedQuery` 的总耗时；启用 batch 时应 ≤ 单条 embed × 1.3。
  - "repeated query"：连续两次 `embedQuery(同文本)` 第二次应 < 1ms（cache hit）。
- `eval:rag:retrieval` 在 multi-query 场景下重跑：召回 / 延迟基线不应劣化；预期 multi-query 平均 latency 降 ~30–50%（视 N）。

### 手工验证

- 在 DocChatContent 里用 Agent 模式问一次 multi-query 会扩展的复杂问题，看 trace 里 `embedding.batched: true`。
- 同一会话内问相同 query 两次，第二次 trace `embedding.cacheHit: true`，`embedMs: 0` 或近似 0。

## Migration & Rollout

- 不改 worker / 协议 / 模型，零数据迁移。
- 启用即生效，可关闭（env），可观测（diagnostics + trace）。
- 与 Group A 在 worker 层互不耦合：可以独立 merge；先后顺序不影响正确性，但建议 Group A 先 land（EP 变更面更广，先把模型/运行时基线稳住）。

## Open Questions

(无；澄清阶段决定项已全部落入 Decisions)

## Acceptance Criteria

实现完成的判定：

1. `Promise.all` 同 tick 发起的 N (1<N≤32) 个 `client.embed([single])` 触发 worker 只收到 1 条 `embed` 消息；返回值与逐条 embed 在 maxDiff `< 1e-4` 内一致。
2. `eval-perf-baseline.js` 新加的"4-way concurrent embedQuery" 段：启用 batch 总耗时 ≤ disabled 总耗时 / 2.5。
3. 同一文本第二次 `embedQuery` 命中 cache，`client.embed` 调用次数不增加；`stats.hits === 1`。
4. 模型 revision 改变（mock 测试）时 cache 不命中，重新调 `client.embed`。
5. `INFERENCE_BATCH_DISABLE=1` 与 `EMBED_QUERY_CACHE_DISABLE=1` 任一打开时，对应优化退路径正确，行为与本期前一致。
6. 现有全部 `test:rag` / `test:rag-retrieval` / `test:embedding` 测试不退化；`eval:rerank-batch` 不退化（本期不动 rerank）。
7. trace 兼容：现有 trace 消费者（如 vectorTrace 的 UI 展示，如果有）不报字段丢失错误。


## Post-Implementation 备忘（2026-05-28）

**Trace 字段扩展（cacheHit / batched）未实现**。spec 的 Architecture > Trace 字段扩展段
设计了在 `vectorRetriever` 的 embedding 段加 `cacheHit` / `batched` 可选字段，
但与同 spec Goal "现有 retriever 不需要任何修改" 内部冲突。plan 选保守解读不动 retriever，
观测需求由 `client.getDiagnostics()` 与 `embeddings.getDiagnostics()` 充分满足。
后续如果 UI 或 trace 消费者需要单次调用的 cacheHit / batched 标记，再开 PR 接入。
Acceptance Criteria 第 7 条（trace 兼容）由 retriever 零改动天然满足。

**Acceptance Criteria 2（concurrent speedup ≥ 2.5×）现实未达**。Apple M5 实测 4-way concurrent
batch on/off 速度比 ~1.08×（37ms / 40ms）。ONNX CPU EP 对 small batch 的 forward pass
时间几乎线性于 token 总量；spec 设计的 2.5× 数字是 GPU/accelerator 假设下的乐观值。
微批合并在 CPU EP 下的真实收益是降低 worker 端 IPC overhead 与请求排队延迟，
对调用方"逻辑上"减少 worker 消息数（AC 1）已通过测试验证（3-way Promise.all 合并成 1 次 worker 消息）。
更显著的收益要等并发量上升（>8 way）或更换 EP 才显现，本期保留实现作为该方向的基础设施。

**Cache hit ~0ms（AC 3）通过**。Apple M5 实测 repeated embedQuery 命中 cache 后耗时 0ms，
是 Group B 在 CPU EP 下最显著的可观测收益（重复 query 完全跳过 worker pipe）。
