# 统一推理运行时：@huggingface/transformers v4.x

> Status: Draft
> Date: 2026-05-26
> Scope: 把当前分裂的两套推理运行时（embedding 走 Ollama HTTP；reranker 走 `@xenova/transformers` v2 主线程单例）统一到 `@huggingface/transformers` v4.x，所有 ONNX 推理收敛到一个常驻 worker_thread，模型走首启下载 + 本地缓存，索引强制重建一次。目标是桌面应用产品化体验：零外部依赖、跨平台一致、可控的首启 UX。

## Goal

完成后，桌面应用的本地向量推理满足：

- **零外部进程**：用户安装后开箱可用，不需要装 Ollama、不需要起服务
- **单一运行时**：embed 和 rerank 都走 `@huggingface/transformers` v4.x + `onnxruntime-node`，一份模型加载策略、一套量化档、一条故障路径
- **统一调度**：一个 long-lived inference worker，三个 vector store（`RagVector` / `chatVector` / `noteVector`）和 reranker 共享，模型加载只发生一次
- **可控分发**：模型按需下载到 `userData/models/`，首次进入 RAG 时带进度展示；不内嵌进安装包（瘦身）
- **上游零改动**：`RagVector`、`chatVector`、`noteVector`、`hybridRetriever`、`crossEncoderReranker` 等消费方现有调用接口完全不变；它们的现有测试必须保持全绿

迁移完成的可观测指标在最后一节 "Performance Baseline" 给出。

## Current Context

当前 RAG 推理栈：

1. **Embedding**：`electron/embedding/ollamaEmbeddings.js` HTTP 调 `http://localhost:11434/api/embed`（模型 `bge-m3`，1024 维，fp16 输出）。被 `electron/workers/vectorWorker.js`、`electron/RagVector.js`、`electron/chatVector.js`、`electron/noteVector.js` 共用。
2. **Reranker**：`electron/rag/retrieval/crossEncoderModel.js` 在主进程用 `@xenova/transformers@2.17.2` 的 `AutoTokenizer` + `AutoModelForSequenceClassification` 加载 `Xenova/bge-reranker-base`（int8 量化），单例 `pipelinePromise` 缓存。
3. **模型分发**：`resources/transformers/` 内嵌 `BAAI/bge-reranker-base`、`BAAI/bge-small-zh-v1.5`、`Xenova/bge-reranker-base`（其中 `bge-small-zh-v1.5` 来自历史方案，已未使用）。electron-builder `extraResources` 复制到 `process.resourcesPath/transformers`。
4. **索引兜底**：`electron/embedding/indexProfile.js` 记录 `schemaVersion / embeddingProvider / embeddingModel / embeddingDim`；变更即抛错强制重建。LanceDB 表 schema 用 `FixedSizeList(dim)` 二次校验维度。
5. **测试**：`node --test`；`test:rag` / `test:rag-retrieval` / `test:rag-cross-rerank` / `test:embedding`；evaluation 脚本 `eval:rag:baseline` / `eval:rag:retrieval` / `eval:rag:agentic`。
6. **dependencies**：`@xenova/transformers@^2.17.2`、`onnxruntime-node@1.14.0`（通过 `@xenova/transformers` 间接引入）、`@lancedb/lancedb@^0.12.0`。`@huggingface/transformers` 当前**未**安装。

历史决策：早期 `Ollama-only embedding design`（2026-05-06）选择 Ollama 作为唯一 embedding 通路是为了"先验证 RAG 链路质量再考虑分发"，现在到了产品化分发的阶段，原决策不再适用。

## Non-Goals

本次工作**不**做：

- **不**保留 Ollama 路径作为可选后端。`createOllamaEmbeddings` 及相关配置一并删除（settings 里的 Ollama embedding 子项也删）。
- **不**实现"后台逐步重建"或"双索引并存"。索引迁移走一次性强制重建。
- **不**支持模型热切换。`modelManifest` 锁定 `revision`；切模型/换量化需要发版。
- **不**做 WebGPU / CUDA / CoreML EP 加速。第一版仅 CPU（`onnxruntime-node` 默认）。加速作为后续优化。
- **不**做模型热卸载 / LRU 驱逐。两个 pipeline 加载后常驻直到 app 退出。
- **不**改 `RagVector` / `chatVector` / `noteVector` / `hybridRetriever` / `crossEncoderReranker` 的对外接口。这些文件的修改仅限于把底层依赖从 `ollamaEmbeddings` / 直接 `@xenova/transformers` 换成 `transformersEmbeddings` / `inferenceClient`。
- **不**做 retrieval 算法层面的改动（不动 RRF / 关键字 / multi-query）。
- **不**做模型签名 / 完整性远端校验（PKI、HF model card 校验等）；本地 sha256 + revision 锁就够。
- **不**做远程 inference fallback（OpenAI embedding API、Cohere Rerank API 等）。

## Decisions

| # | 决策 | 选择 | 理由 |
|---|---|---|---|
| D1 | Embed 模型 | `Xenova/bge-m3` q8（1024 维） | 与现 Ollama 模型同型号同维度；质量优先、迁移成本最低 |
| D2 | 分发方式 | 首启下载到 `userData`，**不内嵌** | 安装包瘦身（reranker 资源也清掉）；产品化主流选择 |
| D3 | 旧索引迁移 | 强制重建（一次性） | q8 vs fp16 输出有差异，安全优先；现有 `indexProfile` 机制已能识别 |
| D4 | 推理进程 | 单一常驻 inference worker_thread | 模型只加载一次；三个 vector store + reranker 共享；统一批合并 |
| D5 | Ollama 兼容 | 完全移除 | 与"统一"目标一致；不维护双轨 |
| D6 | Reranker 分发 | 也走首启下载，清掉 `resources/transformers/` 全部内嵌 | 一致性 + 一个进度 UI |
| D7 | 镜像源 | 默认 `hf-mirror.com`，设置里可切回官方 / 自定义 | 中文产品主用户群在国内 |
| D8 | 模型版本锁 | `modelManifest` 硬锁 `revision` | 决定性；HF 上游变更不会静默影响用户索引 |
| D9 | Reranker 批量化 | 顺手优化：`scoreFn` 支持批量 passages | N 次 forward → 1 次；rerank 总耗时降 3-5× |
| D10 | 索引迁移 ".bak" 保留期 | 直到下次 app 启动且检索成功一次后删 | 给用户反悔窗口；占用双倍磁盘短时间内可接受 |
| D11 | "稍后迁移" UX | 禁用 RAG 入口，banner 常驻 | 不允许新旧向量混搭检索 |
| D12 | 运行时 feature flag | 不加 | "统一"意味着单一路径；回滚靠 git tag `pre-transformers-unified` |
| D13 | Retrieval 评测阈值 | 新方案 ≥ 基线 95% 才发版 | 同模型 fp16→q8 通常降 1-3%，5% 是安全垫 |

## Proposed Architecture

```text
┌────────────────────────────────────────────────────────────────────┐
│  Electron 主进程                                                    │
│                                                                    │
│  ┌─────────────────────┐    ┌─────────────────────────────────┐   │
│  │ RagVector           │    │  ModelManager                   │   │
│  │ chatVector          │    │  - status() / ensureReady()     │   │
│  │ noteVector          │    │  - 下载 + sha256 + 镜像源切换    │   │
│  │ crossEncoderReranker│    │  - 进度事件 → 渲染层 banner      │   │
│  └──────────┬──────────┘    └────────────┬────────────────────┘   │
│             │                             │                        │
│             ▼                             ▼                        │
│  ┌─────────────────────────────────────────────────────────────┐  │
│  │  inferenceClient (主进程单例)                                │  │
│  │   - getInferenceClient() 返回同一个实例                       │  │
│  │   - 启动 / 健康监控 / 重启 / shutdown                         │  │
│  │   - 请求队列：embed / rerank / warmup                         │  │
│  └────────────────────────────┬────────────────────────────────┘  │
│                               │ postMessage / IPC                  │
│                               ▼                                    │
│  ┌─────────────────────────────────────────────────────────────┐  │
│  │  inference worker_thread (long-lived)                       │  │
│  │   - @huggingface/transformers v4.x                          │  │
│  │   - env.localModelPath = userData/models/transformers/      │  │
│  │   - env.allowRemoteModels = false                           │  │
│  │   - embed pipeline (bge-m3 q8, lazy)                        │  │
│  │   - rerank pipeline (bge-reranker-base q8, lazy)            │  │
│  │   - 100ms 批合并窗口（最多 32 条/批）                          │  │
│  └─────────────────────────────────────────────────────────────┘  │
│                                                                    │
│  存储:                                                              │
│   userData/models/transformers/<repo>/<revision>/                  │
│     ├── tokenizer.json                                             │
│     ├── tokenizer_config.json                                      │
│     ├── config.json                                                │
│     └── onnx/model_quantized.onnx                                  │
│   userData/LanceDB/{ragVectorStore,chatVectorStore,noteVectorStore}│
│     ├── (new) ...                                                  │
│     └── (.bak/ 直到迁移成功后下次启动并检索一次)                       │
└────────────────────────────────────────────────────────────────────┘
```

## File Layout Changes

**新增**：

```
electron/inference/
├── inferenceWorker.js       # worker_thread 入口
├── inferenceClient.js       # 主进程单例客户端
├── inferenceProtocol.js     # 消息 type 常量 + schema 校验
├── modelManager.js          # 下载 / 校验 / 缓存
├── modelManifest.js         # 模型清单（repo / revision / files / sha256）
├── inferenceClient.test.js
├── inferenceWorker.test.js
├── modelManager.test.js
└── inferenceProtocol.test.js

electron/embedding/
└── transformersEmbeddings.js  # 适配层：暴露 embedQuery/embedDocuments
└── transformersEmbeddings.test.js

electron/migration/
├── indexRebuild.js          # 强制重建编排：备份 / 重建 / 校验 / 清理
└── indexRebuild.test.js
```

**删除**：

```
electron/embedding/ollamaEmbeddings.js
electron/embedding/ollamaEmbeddings.test.js
scripts/download-reranker-model.js
resources/transformers/                # 整个目录连同 BAAI/* 和 Xenova/*
package.json#build.extraResources[1]   # "from": "resources/transformers" 那一项
```

**修改**：

```
package.json                          # 替换 deps、调整 scripts、清理 extraResources
electron/embedding/indexProfile.js    # REQUIRED_FIELDS 增 embeddingDtype, embeddingRevision
electron/embedding/ragVectorIndex.js  # createRagIndexProfile 写新字段
electron/workers/vectorWorker.js      # createEmbeddings → transformersEmbeddings + inferenceClient
electron/RagVector.js                 # createEmbeddings 改造
electron/chatVector.js                # 同上
electron/noteVector.js                # 同上
electron/rag/retrieval/crossEncoderModel.js     # 完全改写，调 inferenceClient.rerank
electron/rag/retrieval/crossEncoderReranker.js  # 配合批量 scoreFn
electron/main.js                      # app ready 后初始化 modelManager / inferenceClient；before-quit shutdown
src/services/settings/*               # 移除 ollama embedding 子项；新增镜像源 / 重建索引入口
```

## Component Designs

### 1. inferenceProtocol

集中消息 type 常量和 zod schema 校验。所有消息形如：

```js
// 请求
{ requestId: string, type: 'embed' | 'rerank' | 'warmup' | 'init' | 'shutdown', payload: any }
// 响应
{ requestId: string, type: 'result' | 'error' | 'progress', payload: any }
```

| Request type | payload | Response payload |
|---|---|---|
| `init` | `{ modelDir, embedManifest, rerankManifest, ortOpts? }` | `{ ready: true }` |
| `embed` | `{ texts: string[], pooling: 'mean', normalize: true }` | `{ vectors: number[][], dim: number, ms: number }` |
| `rerank` | `{ query: string, passages: string[] }` | `{ scores: number[], ms: number }` |
| `warmup` | `{ kind: 'embed' \| 'rerank' }` | `{ ms: number }` |
| `shutdown` | `{}` | exit |
| ← `progress` | `{ stage, processed?, total? }` | （单向） |

Unknown type 直接 reject，避免协议漂移。

### 2. inferenceWorker

- 启动后注册 `parentPort.on('message', handle)`，等 `init`
- `init` 时设置 `env.localModelPath = modelDir`、`env.allowRemoteModels = false`，但**不立刻加载模型**（lazy）
- 第一次 `embed` → import `@huggingface/transformers` → `pipeline('feature-extraction', repo, { dtype: 'q8', local_files_only: true })`，缓存到 `embedPipe`
- 第一次 `rerank` → `AutoTokenizer.from_pretrained` + `AutoModelForSequenceClassification.from_pretrained`（同 q8），缓存到 `rerankPipe`
- 批合并：维护一个 `embedQueue`，每条请求带 `(requestId, texts)`；100ms 定时器 flush，flush 时把多个 texts 拼成 ≤32 一批跑 forward，按原请求边界切回去回填
- 错误：单次推理失败 → 回传错误，**不退出 worker**；该 pipeline 标 unhealthy，下次同类请求触发 reload；连续 3 次 reload 失败 → 退出，触发客户端重启
- shutdown：清队列、关 pipeline、`process.exit(0)`

### 3. inferenceClient

主进程单例，对外暴露：

```js
const client = getInferenceClient()  // 全局单例
await client.ensureReady()           // 内部 → modelManager.ensureReady() + spawn worker + init
await client.embed(texts)            // → { vectors, dim, ms }
await client.rerank({ query, passages })
client.on('progress', fn)            // 转发 worker 的 progress 事件
await client.shutdown()
```

- spawn 时机：lazy，第一次 `ensureReady()` 才启
- 模型未就绪：`ensureReady()` 内先 `await modelManager.ensureReady()`，下载完才发 `init`
- worker 崩溃：自动 spawn 一次重试；第二次崩溃抛错到调用方
- 重试期间到达的请求暂存到内部 queue，重启完成后 replay

### 4. modelManager

```js
const mgr = createModelManager({
  userDataDir,              // app.getPath('userData')
  manifest,                 // require('./modelManifest')
  mirror,                   // 默认从 settings 读，fallback 'hf-mirror.com'
  fetch,                    // 注入便于测试
})

await mgr.status()           // { embed: 'ready'|'missing'|'partial', rerank: ... }
await mgr.ensureReady()      // 缺啥下啥；已就绪即 resolve
mgr.on('progress', fn)       // { stage, model, file, downloadedBytes, totalBytes, eta }
await mgr.purge(kind)        // 手动清理 → 下次 ensureReady 会重下
```

URL 构造规则：`${mirror}/${repo}/resolve/${revision}/${file.name}`。例如 `https://hf-mirror.com/Xenova/bge-m3/resolve/main/onnx/model_quantized.onnx`。镜像切换只换 host，path 部分严格保持 HF 协议。

下载流程（单文件）：

1. 目标路径 `userData/models/transformers/<repo>/<revision>/<file>`
2. 已存在且 sha256 匹配 → skip
3. 否则下载到 `<file>.partial`，支持 Range 续传
4. 完成后 sha256 校验，失败 → 删 partial、重试（最多 3 次）
5. 通过后 atomic rename 到 `<file>`

错误传播：

- 单文件 3 次失败 → 抛 `MirrorUnreachableError`，建议切换镜像源
- 整体失败 → 不删已下完的部分文件（下次可续）

### 5. modelManifest

```js
module.exports = {
  embed: {
    repo: 'Xenova/bge-m3',
    revision: '<commit sha or tag>',  // 决策前查实际 sha
    dtype: 'q8',
    files: [
      { name: 'tokenizer.json', sha256: '<...>', bytes: 17_000_000 },
      { name: 'tokenizer_config.json', sha256: '<...>', bytes: 900 },
      { name: 'config.json', sha256: '<...>', bytes: 500 },
      { name: 'onnx/model_quantized.onnx', sha256: '<...>', bytes: 590_000_000 },
    ],
    totalBytes: 607_500_000,
  },
  rerank: {
    repo: 'Xenova/bge-reranker-base',
    revision: '<commit sha or tag>',
    dtype: 'q8',
    files: [
      { name: 'tokenizer.json', sha256: '<...>', bytes: 17_000_000 },
      { name: 'tokenizer_config.json', sha256: '<...>', bytes: 900 },
      { name: 'config.json', sha256: '<...>', bytes: 500 },
      { name: 'onnx/model_quantized.onnx', sha256: '<...>', bytes: 50_000_000 },
    ],
    totalBytes: 67_500_000,
  },
}
```

> 实施阶段第一件事：实际拉取一次模型，记录 sha256 和真实文件大小，填进 manifest。

### 6. transformersEmbeddings（适配层）

```js
function createTransformersEmbeddings(config = null, deps = {}) {
  const client = deps.inferenceClient || getInferenceClient()
  const normalized = normalizeTransformersEmbeddingConfig(config)
  // 形态: { interfaceType: 'transformers', model: 'bge-m3', dim: 1024, dtype: 'q8' }
  return {
    config: normalized,
    async embedQuery(text) {
      const { vectors } = await client.embed([text])
      return vectors[0]
    },
    async embedDocuments(texts) {
      if (!Array.isArray(texts)) throw new Error('embedDocuments expects an array of strings')
      const { vectors } = await client.embed(texts)
      return vectors
    },
  }
}
```

`normalizeTransformersEmbeddingConfig` 兼容 legacy 配置：见到 `interfaceType: 'ollama'` 即转写为新形态并落盘（一次性 migration）。

### 7. crossEncoderModel（改写）

```js
function createCrossEncoderScoreFn({ inferenceClient = getInferenceClient() } = {}) {
  return async function scoreFn({ query, passage, passages }) {
    const list = passages ?? [passage]
    const { scores } = await inferenceClient.rerank({ query, passages: list })
    return passages ? scores : scores[0] ?? 0
  }
}

module.exports = { createCrossEncoderScoreFn }
```

旧的 `DEFAULT_MODEL_ID` / `resolveModelDir` / `defaultLoadPipeline` / `extractScore` 全删（模型相关的逻辑全部下沉到 inference worker）。`crossEncoderReranker.js` 配合：当一个 query 要 score N 个候选时，一次性传 `passages: [...]` 而不是 loop。

### 8. indexRebuild（迁移编排）

入口 `runIndexRebuild({ stores, embedClient, onProgress, onComplete, onError })`：

```
for each store in [rag, chat, note]:
  1. read current profile → compare → 标记是否需迁移
  2. 需迁移 → lock store dir
  3. rename storeDir/ → storeDir.bak/，重新 connect 到 storeDir 创建新表
  4. createEmptyTable(new schema)
  5. 从 .bak/ 旧表逐 chunk/row 读出已持久化的文本：
       - rag_vectors: text + 全部元数据 (chunkid / headingpath / blocktype / ...)
       - chat_vectors: content + chatid
       - notes: content + noteid
  6. for each batch of rows:
       - 调 inferenceClient.embed(texts)
       - 拼回 records（元数据保持原值）
       - newTable.add(records)
       - onProgress({ store, processed, total })
  7. sanity check：newCount ≥ oldCount × 0.95、随机抽 3 条 vector 范数 ∈ [0.9, 1.1]
  8. 通过 → 写新 profile（含 migrationVerifiedOnce: false）；失败 → 删 storeDir 当前内容，rename .bak/ 回原名
```

> **不重新走 chunker**：旧表里 `text/content` 已经是 chunk 后的文本，重新 chunk 反而可能改变边界（chunker 升级或排序不同），让重建结果不可比。直接复用旧文本 + 新 embed 是最稳的迁移路径。

清理 `.bak/`：next app launch 时检查 profile 的 `migrationVerifiedOnce` 字段，如果当前 session 内有过一次成功检索就翻成 true 并删 `.bak/`。

迁移期间 RAG 入口禁用，banner 显示进度。

### 9. Settings UI 变更

- **移除**：`embedding.interfaceType` 选 Ollama 的下拉项、`embedding.baseUrl` 输入框
- **新增**：
  - "模型存储位置" 只读路径展示 + "在 Finder 打开" 按钮
  - "模型下载源"下拉：`hf-mirror.com`（默认）/ `huggingface.co` / 自定义
  - "重新下载模型"按钮（调 `modelManager.purge` 再 `ensureReady`）
  - "重建本地索引"按钮（手动触发 `runIndexRebuild`）
- **保留**：聊天用的远端 LLM 配置（与本设计无关）

## Migration UX

**首次启动**：

1. app ready → `modelManager.status()` 立即检查
2. 状态 = missing/partial → 顶部 banner："首次使用本地向量需下载模型（约 670MB），[开始下载] [稍后]"
3. 用户点开始 → modal 展示进度条（合并 embed + rerank 两个文件，按总 bytes 算百分比）
4. 下载完成 → banner 转检查索引状态
5. 索引 profile 不匹配 → 全屏 dialog："已升级到内置向量引擎，需要重建索引。涉及 X 篇笔记 + Y 条聊天历史，预估耗时约 Z 分钟，期间 RAG 检索不可用。[立即重建] [稍后]"
6. 立即重建 → 走 `indexRebuild` 流程，进度条
7. 完成 → banner 绿色 "✓ 索引重建完成"，可正常 RAG

**用户选"稍后"**：

- 模型未下载 → RAG 入口（聊天面板/搜索面板）显示 disabled 状态 + 提示"模型未就绪"+ 引导按钮
- 模型就绪但索引未迁移 → 同上，提示"索引需重建"+ 引导按钮
- **不允许**在旧索引上做新查询的检索（query vector 来自新 runtime，doc vector 来自旧 runtime，相似度漂移未知）

## Testing Strategy

### 单元测试（mocked，跑得快）

| 文件 | 关注点 |
|---|---|
| `inferenceProtocol.test.js` | message schema 校验、未知 type 拒绝、requestId 唯一性 |
| `inferenceWorker.test.js` | mock `@huggingface/transformers`：init / embed 单条 / embed 批合并 / rerank / 错误恢复 / shutdown |
| `inferenceClient.test.js` | spawn / init 顺序、模型未就绪时阻塞、worker 崩溃重启、shutdown 顺序 |
| `modelManager.test.js` | status 判定、断点续传、sha256 失败重试、镜像源切换、progress 事件序列 |
| `transformersEmbeddings.test.js` | 接口对齐：与旧 `ollamaEmbeddings` 同等输入输出（注入 mock client） |
| `crossEncoderModel.test.js` | 单条/批量分支、错误传播 |
| `indexProfile.test.js` | 新字段必填 + 旧 profile 触发重建 |
| `indexRebuild.test.js` | 备份 / 重建 / sanity / 回滚 / 进度（mock LanceDB） |

### 既有测试（必须全绿）

- `test:rag-retrieval`、`test:rag-cross-rerank`、`test:rag`、`test:embedding`、`test:ai-generation`
- 这些测试的存在本身是"上游零改动"的硬指标

### Evaluation（发版门槛）

```
基线：当前 main，Ollama bge-m3 + @xenova/transformers rerank
新版：本设计实施后
```

| 脚本 | 验收 |
|---|---|
| `eval:rag:retrieval` | Hit@k / Recall@k / MRR / AnsReady，新版 ≥ 基线 95%（D13） |
| `eval:rag:agentic` | tool-call recall / 答案质量，新版 ≥ 基线 95% |
| 新增 `scripts/eval-rerank-batch-vs-single.js` | 批量 rerank 结果与单条结果分数差 < 1e-4；端到端速度 ≥ 3× |

任一指标不达标 → 不发版；先排查 q8 vs fp16 差异（可能要试 fp16 ONNX）。

## Performance Baseline

测试硬件：M 系列 Mac，16GB+ RAM。

| 指标 | 目标 |
|---|---|
| 单条 query embed | < 200ms |
| 32 条批量 embed | < 1.5s |
| 1000 chunks 索引耗时（端到端，含写库） | < 60s |
| 单次 rerank（query + 1 passage） | < 50ms |
| 批量 rerank（query + 20 passages） | < 200ms |
| Cold start：app launch → inference ready（已下载） | < 3s |
| Cold start：app launch → inference ready（首次下载，hf-mirror 良好） | 进度可见即合格 |
| inference worker 常驻内存（双 pipeline 都加载后） | < 1.5GB |

inference worker 把每次推理的 `{ kind, batchSize, ms, queueDepth }` 写结构化日志（仅本地，不上报）。

## Rollback Plan

1. **代码回滚**：迁移开始前打 git tag `pre-transformers-unified`。最坏情况 `git reset --hard pre-transformers-unified`。
2. **数据回滚**：`.bak/` 目录保留到下次启动并检索成功后才删；中途异常自动回滚。
3. **运行时 flag**：不加。"统一"意味着单一路径，加 flag 等于维护两套代码（D12）。

## Open Questions

- `Xenova/bge-m3` 仓库的 q8 ONNX 文件是否真的存在？需要实施阶段第一步实际拉取一次确认（如果只有 fp16 / q4，要相应调整 D1 / `modelManifest`）
- hf-mirror 对 `Xenova/bge-m3` 这种大文件的 Range 支持是否完整？需要实测续传场景
- macOS Notarization：worker_thread 的 `onnxruntime-node` 原生 .node 文件签名是否需要额外处理（与现 `@xenova/transformers` 同链，预期无新增问题）

这三项不在本 spec 决策范围，将在实施第一阶段（探测 + manifest 落定）验证。
