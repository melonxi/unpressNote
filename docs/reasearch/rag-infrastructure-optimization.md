# AI Note RAG 基建优化研究

> 本文档面向当前项目（Electron + Vue 3 + 本地 AI 笔记应用，`unpressnote@0.2.0`）作为 RAG 能力展示项目的优化建议。本文已按 2026-05-07 合并后的代码状态修订：聊天/生成模型接入层已迁移到 Vercel AI SDK，RAG embedding 已迁移为 Ollama-only，结构化 chunking、chunk metadata 持久化、retrieval 评估基建均已落地。

---

## 零、本期进度（2026-05-07）

继上一版 v2.0 之后已完成：

- TipTap 结构化 chunker（`src/rag/chunking/tiptapChunker.js`）
- chunk metadata 持久化到 LanceDB（`chunkId`/`headingPath`/`blockType`/`tokenEstimate`/`contentHash` 11 列 schema）
- RAG index profile sidecar（`embeddingProvider`/`embeddingModel`/`embeddingDim`），不一致时 fail-fast
- vector table 列与维度校验
- **可评估的检索核心**：`electron/rag/retrieval/{vectorRetriever,retrievalMetrics}.js` 与 runtime 共享
- **CLI eval runner**：`scripts/rag-eval-retrieval.js` + `eval:rag:retrieval`，跑 Recall@k / MRR / latency / per-question trace，写 `docs/rag/eval/latest-report.json`
- 检索 trace（`traceId`/`embedding`/`timings`/`candidates+preview`）已在 `RagVector.lastRetrievalTrace` 在内存中保留一份
- profile gate：CLI 不接受 self-heal，`index-profile.json` 缺失或与 CLI embedding 配置不一致都会 fail-fast
- 共享黄金题集 schema（`scripts/rag-eval-retrieval-lib.js#validateQuestion`）
- **Hybrid retrieval + RRF**：`bigramTokenizer` + `keywordRetriever` + `hybridRetriever`，runtime 默认走 hybrid，CLI 单次跑出 vector vs hybrid 并排报告（含 deltas、wins、per-question winner）

当前最大缺口：**黄金题集仍只有 1 条占位题**。所有评估基建（vector / hybrid 对比、Recall@k / MRR、missing-IDs 诊断）已就绪，但没数据 → 报告 `summary` 全是 `null`，"hybrid 让 Recall@5 涨了"还只是假设。

下一阶段瓶颈从"评估能不能做"变成"**让评估有题可做**"，再到"用评估去推动 citation / rerank / 增量索引等改进"。

---

## 一、当前结论

当前项目已经完成两件关键的 AI 基建现代化工作：

1. **生成模型接入层**：已从 LangChain 迁移到 **Vercel AI SDK**，当前支持 `openaiCompatible` 与 `anthropic`。
2. **Embedding 接入层**：已从 LangChain / OpenAI / HuggingFace Transformers / Xenova 迁移到 **Ollama-only embedding**，默认推荐 `bge-m3`。

因此，本文档不再建议“升级 LangChain 1.x”或“把 embedding 切到 transformers v3”。对这个项目当前目标来说，更合理的路线是：

```text
Vercel AI SDK 负责生成模型接入
Ollama /api/embed 负责本地 embedding
自写 RAG pipeline 负责 chunking、retrieval、rerank、citation、evaluation
```

下一阶段的瓶颈已经不在“模型 SDK 是否先进”，而在 **RAG pipeline 是否完整、可评估、可解释、可演示**。

---

## 二、项目现状盘点

### 2.1 当前技术栈

- **桌面壳**：Electron 32 + electron-builder 25
- **前端**：Vue 3.5 + Vite 5.4 + Pinia + Vue Router + Element Plus
- **编辑器**：TipTap 2.7 系列
- **生成模型**：Vercel AI SDK `ai` + `@ai-sdk/openai-compatible` + `@ai-sdk/anthropic`
- **Embedding**：自写 `createOllamaEmbeddings()`，调用 Ollama `/api/embed`
- **向量库**：`@lancedb/lancedb`
- **全文 / 模糊检索**：`flexsearch` + `fuse.js`
- **内容处理**：`pdfjs-dist` + `tesseract.js` + `cheerio` + `jsdom` + `@mozilla/readability` + `turndown` + `markdown-it`
- **存储**：`dexie` + `idb` + `electron-store`

仍然存在的冗余依赖：

- `chromadb`
- `@pinecone-database/pinecone`
- `quill` / `quilljs-markdown` / `vue-quilly`
- `fuse.js` 与 `flexsearch` 同时存在

仍然存在的迁移残留：

- `package.json` 的 `extraResources` 仍打包 `resources/transformers`
- `resources/transformers/BAAI/bge-small-zh-v1.5` 仍在仓库中
- 运行时已不再使用 `@xenova/transformers`，但打包资源还没清理

### 2.2 当前 RAG 能力边界

已经具备：

- LanceDB 向量存储
- Ollama embedding adapter
- embedding profile 设置入口、sidecar 持久化、维度/列 fail-fast
- TipTap 结构化 chunking + chunk metadata schema
- chunk metadata 完整持久化到 LanceDB（`chunkId`/`headingPath`/`blockType`/`tokenEstimate`/`contentHash`）
- 与 runtime 共享的检索核心 + retrieval trace
- CLI 检索评估（Recall@k / MRR / latency / per-question 失败诊断）+ 黄金题集 schema 与共享校验
- 生成模型通过 Vercel AI SDK 统一 OpenAI-compatible / Anthropic

仍然缺失：

- embedding cache
- 增量索引
- 混合检索融合层（hybrid + RRF）
- rerank
- 查询改写
- citation / source grounding
- 黄金题集只有 1 条占位，需要扩到 10-20 条
- 长链 tracing / observability（目前只有内存里的最近一条 trace）

核心判断：

> 当前项目的 AI 接入层已经够现代，下一阶段应该把重点转向 RAG pipeline 质量，而不是继续折腾 SDK。

---

## 三、当前 RAG 流程对照

```text
[原始数据] -> Ingestion -> Chunking -> Embedding -> Index
                                              |
[用户问题] -> Query Rewrite -> Retrieval -> Rerank -> Generation -> Citation
                                              |
                                          Evaluation
```

| 环节 | 当前状态 | 主要问题 |
|---|---|---|
| Ingestion | 有 pdfjs / tesseract / readability / turndown | 缺统一文档模型和解析质量分级 |
| Chunking | TipTap 结构化 chunker 已落地 | 未做语义合并 / 长块再切；overlap 策略待评估 |
| Embedding | Ollama-only + profile 持久化 + fail-fast | 缺 embedding cache、重建 UX |
| Index | LanceDB + 11 列 schema + sidecar profile | 缺增量更新、删除同步、重建 UI |
| Retrieval | 向量检索 + 关键词检索（chunk 级 bigram FlexSearch）+ RRF 融合 + trace | 缺 rerank；keyword 索引启动时全量 rebuild、运行时不增量 |
| Rerank | 无 | 缺 cross-encoder 或云端 rerank |
| Generation | Vercel AI SDK 已在用 | 缺 citation-aware prompt 和答案后处理 |
| Evaluation | CLI Recall@k / MRR / latency / trace + vector vs hybrid A/B / wins / deltas 已可跑 | **黄金题集仅 1 条占位**，缺 faithfulness 和 citation coverage |

---

## 四、已完成改造的意义

### 4.1 为什么不再建议升级 LangChain

当前项目已移除运行时 LangChain 依赖。继续把 RAG 流程迁回 LangChain 1.x 不划算：

- RAG 展示项目更需要“可解释 pipeline”，而不是更厚的抽象层。
- 当前生成模型接入已经由 Vercel AI SDK 承接。
- 当前 embedding 已经由直接 Ollama HTTP adapter 承接。
- Chunking / retrieval / rerank / citation 这些核心能力本来就需要项目自定义。

结论：

> 不建议升级 LangChain 1.x。建议保持 LangChain-free，继续自写 RAG pipeline。

### 4.2 为什么 embedding 切到 Ollama-only 是合理的

这个项目的目标不是做产品级笔记应用，而是展示 RAG 能力。Ollama-only embedding 的优势是：

- 本地运行，符合“AI note / local-first”叙事
- `bge-m3` 适合中英文和多语言检索展示
- 不需要云端 embedding API key
- 比浏览器/JS WASM embedding 更像真实工程部署
- 便于展示“模型切换导致向量重建”的工程意识

需要接受的代价：

- 用户必须安装并运行 Ollama
- 必须拉取 embedding 模型，例如 `ollama pull bge-m3`
- 不再提供 transformers 兜底时，首次体验要有清晰错误和引导
- 不同 embedding 模型维度不同，旧 LanceDB 表不能混用

当前代码已经采用 fail-fast 策略：没有有效 Ollama embedding profile 时不再静默 fallback。

---

## 五、Electron 架构影响

### 5.1 当前风险

RAG 中真正容易卡 UI 的不是 Vercel AI SDK，而是：

| 工作 | 阻塞特征 | 建议 |
|---|---|---|
| OCR：`tesseract.js` | 秒级 CPU 密集 | 迁到 UtilityProcess / worker |
| PDF 解析：`pdfjs-dist` | 大文件慢 | 迁到 worker，或替换为现代解析器 |
| LanceDB 大批量索引 | 构建和写入较重 | 后台队列 + 进度上报 |
| Embedding 批处理 | HTTP IO + 模型推理 | 后台队列 + batch + cache |
| Rerank | 交叉编码器较重 | 独立 worker 或云端 API |

### 5.2 推荐进程分配

```text
Main Process
  - 窗口、菜单、IPC 路由、文件系统入口

Renderer
  - Vue UI、设置页、进度展示

UtilityProcess: rag-worker
  - chunking
  - embedding queue
  - LanceDB indexing / search
  - hybrid retrieval
  - rerank

UtilityProcess: doc-worker
  - PDF
  - OCR
  - image preprocessing
```

流式结果和长任务进度建议使用 `MessagePort`，不要全部堆在 `ipcMain.handle` 上。

---

## 六、下一阶段应该补的 RAG 能力

### 6.1 结构化 chunking

坏 chunk 会让任何 embedding / rerank / LLM 都救不回来。笔记应用应优先按 TipTap 结构切，而不是按字符硬切。

建议：

- 按 heading 切分，保留 `headingPath`
- 段落、列表、代码块、表格作为不可随意腰斩的语义单元
- 每块控制在 300-800 tokens
- 相邻块保留 10-20% overlap
- 使用 token 估算而不是 `.length`

建议 metadata：

```js
{
  noteId,
  chunkId,
  content,
  headingPath: ['项目笔记', 'RAG', 'Embedding'],
  blockType: 'paragraph' | 'heading' | 'list' | 'code' | 'table',
  position: 12,
  source: 'note' | 'pdf' | 'web',
  tags: [],
  embeddingProvider: 'ollama',
  embeddingModel: 'bge-m3',
  embeddingDim: 1024,
  contentHash,
  indexedAt,
  updatedAt
}
```

### 6.2 Embedding cache 与重建机制

必须补：

- `hash(content + embeddingProvider + embeddingModel + embeddingDim) -> vector`
- 保存当前索引的 embedding profile
- 发现 profile / dim 不一致时提示用户重建
- 支持“删除旧索引并重建”的显式 UI
- 支持重建进度、取消、失败恢复

当前已经有 vector dimension fail-fast，这是正确方向；下一步需要把错误转成用户可操作的重建流程。

### 6.3 Hybrid retrieval + RRF

单纯向量检索容易漏掉精确术语、文件名、代码符号。建议保留：

- LanceDB：语义召回
- FlexSearch 或 SQLite FTS5：关键词召回
- RRF：融合排序

RRF 示例：

```js
function rrf(rankings, k = 60) {
  const scores = new Map()
  for (const ranking of rankings) {
    ranking.forEach((doc, i) => {
      scores.set(doc.id, (scores.get(doc.id) || 0) + 1 / (k + i))
    })
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1])
}
```

### 6.4 Rerank

Rerank 是 RAG 质量最明显的放大器。建议路线：

- 本地优先：Ollama 如果可用 rerank 模型/接口，再评估接入
- 工程展示优先：先抽象 `rerank(query, candidates)` 接口
- 云端可选：Cohere Rerank / Jina Reranker API
- 本地 cross-encoder 作为后续增强，不建议为了 rerank 重新引入 transformers 作为主线依赖

### 6.5 Citation / Source grounding

没有 citation 的 RAG 展示说服力很弱。建议：

- Prompt 要求输出引用标记，例如 `[citation: chunk_id]`
- 后处理把 `chunk_id` 映射到 note、heading、block position
- UI 支持点击引用跳转并高亮原文块
- 答案区展示“引用来源”和“未引用内容”警告

### 6.6 查询改写

建议先做低成本版本：

- 从 query 抽关键词，走关键词检索
- 用当前生成模型做 Multi-query
- HyDE 放到后续，因为它会额外消耗一次生成调用

注意：项目已移除 Ollama generation，当前查询改写应走 Vercel AI SDK 的 openaiCompatible / anthropic profile，而不是偷偷调用 Ollama chat 模型。

### 6.7 评估体系

最少建立 20-50 条黄金问答：

- 用户问题
- 期望命中的 noteId / chunkId
- 期望答案要点
- 是否必须引用

指标：

- Recall@5
- MRR
- citation coverage
- answer faithfulness
- latency p50 / p95

工具可选：

- `promptfoo`
- 自写 Node 脚本
- 后续再考虑 Langfuse tracing

---

## 七、建议删除 / 保留 / 新增

### 7.1 建议删除

| 项 | 当前判断 |
|---|---|
| `chromadb` | 已有 LanceDB，本地笔记场景不需要同时保留 |
| `@pinecone-database/pinecone` | 本地 RAG 展示项目不应默认依赖云向量库 |
| `quill` / `quilljs-markdown` / `vue-quilly` | TipTap 已是主编辑器，应清理旧编辑器残留 |
| `resources/transformers` / `extraResources` 配置 | embedding 已 Ollama-only，旧本地模型资源不再使用 |
| `fuse.js` 或 `flexsearch` 二选一 | 当前 Fuse 仍用于 slash command，可先保留；RAG 检索建议统一到 FlexSearch 或 SQLite FTS |

### 7.2 建议保留

| 项 | 理由 |
|---|---|
| Vercel AI SDK | 已承接生成模型接入，适合 streaming 和 provider abstraction |
| Ollama embedding adapter | 当前 RAG embedding 主线 |
| LanceDB | 本地嵌入式向量库合适 |
| FlexSearch | 可作为短期关键词检索 |
| TipTap JSON | 是结构化 chunking 的最好输入 |
| readability + turndown | 网页 ingestion 仍有价值 |

### 7.3 建议新增

| 能力 | 推荐 |
|---|---|
| Tokenizer | `tiktoken` / `@dqbd/tiktoken`，用于 chunk size 控制 |
| 中文分词 | `@node-rs/jieba`，用于关键词检索或 SQLite FTS 辅助 |
| Eval runner | `promptfoo` 或自写脚本 |
| Tracing | Langfuse，等 pipeline 稳定后接入 |
| Index job queue | 自写轻量队列即可，支持进度、取消、重试 |

---

## 八、修订后的路线图

### 8.1 短期：把 RAG 展示做扎实

| 顺序 | 任务 | 状态 |
|---|---|---|
| 1 | 清理 `resources/transformers` 打包残留 | 待办（小活，可任意时机做）|
| 2 | 设计 chunk metadata schema | ✅ 已完成 |
| 3 | 实现 TipTap 结构化 chunker | ✅ 已完成 |
| 4 | 加 embedding cache | 待办（推后；改善索引性能而非 RAG 质量）|
| 5 | 做索引重建 UI：检测 dim/model 不一致后引导用户重建 | 待办（产品稳健性，非主线）|
| 6 | **写 10-20 条黄金问答集，先跑 baseline** | **🔴 当前主线**：评估基建 + Hybrid 都就绪，但题集仍 1 条占位 |
| 7 | LanceDB vector + FlexSearch keyword 的 RRF 融合 | ✅ 已完成 |
| 8 | 做 citation-aware prompt 与引用回填 | 第 6 项数字落地后接续 |

**当前主线是第 6 项**。前面投入的三轮工作（eval 基建 / hybrid / 报告 schema）就为了"用数字讲故事"，现在唯一缺的是数据。authoring guide 见 `docs/rag/eval/AUTHORING.md`。

数字落地后可以走两条线之一：
- **第 8 项 citation-aware generation**：把 retrieval trace 的 chunkId 接进 prompt + 后处理 + UI（产品说服力最强）
- **第 4/5 项 embedding cache + 重建 UI**：稳健性与索引生命周期（产品级体验）

如果第 6 项跑出来发现 hybrid 没显著优势 / 某些题反而退步 → 暂缓 8，回头按 missing-IDs 诊断决定升级 chunker、tokenizer 还是 RRF 参数。

### 8.2 中期：把 RAG 做成可解释 pipeline

| 顺序 | 任务 |
|---|---|
| 1 | 抽象 `retrieve(query) -> candidates` |
| 2 | 抽象 `rerank(query, candidates) -> ranked` |
| 3 | 接一个 reranker provider |
| 4 | 增量索引：保存 diff chunk，只重算变更块 |
| 5 | 将 RAG 重任务迁到 UtilityProcess，并加进度事件 |
| 6 | 接入 tracing，记录 query、召回 chunk、rerank score、最终引用 |

### 8.3 长期：存储和检索统一

| 顺序 | 任务 |
|---|---|
| 1 | 评估主存储迁到 SQLite（better-sqlite3 + Drizzle） |
| 2 | 用 SQLite FTS5 替换或补强 FlexSearch |
| 3 | 保留 LanceDB 存向量 |
| 4 | 评估 Orama 是否能替代手写 hybrid |
| 5 | OCR 改造成 macOS Vision / PaddleOCR / 云端 OCR 可选 |

---

## 九、最重要的判断

1. **不要再回到 LangChain。** 当前项目已经完成 Vercel AI SDK + Ollama embedding 的拆分，继续自写 RAG pipeline 更利于展示能力。
2. **不要再引入 transformers v3 作为 embedding 主线。** 如果目标是展示 RAG 工程能力，Ollama-only 更清晰；transformers 只会重新带来模型资源、打包和性能复杂度。
3. **下一步最该做 chunking + evaluation。** 没有 chunking 和评估，RAG 质量无法证明。
4. **必须把 embedding 模型版本写进索引生命周期。** bge-m3、维度、baseUrl、profile id 都会影响索引可用性。
5. **citation 是展示项目的说服力核心。** 能跳回原笔记，比“回答看起来不错”更重要。

---

## 十、RAG 变更自检清单

每次改 RAG 前后检查：

1. 这次改动影响 ingestion、chunking、embedding、retrieval、rerank、generation 哪一层？
2. 是否改变 embedding model 或 vector dim？
3. 旧索引是否需要重建？
4. 是否跑过黄金问答集？
5. Recall@5 是否提升？
6. citation coverage 是否下降？
7. 是否能解释每个答案来自哪些 chunk？
8. 长任务是否会阻塞 Main / Renderer？
9. 打包后是否仍能运行？
10. 是否引入了和当前 Ollama-only / Vercel AI SDK 方向冲突的新依赖？

---

*文档版本：v2.2 ｜ 修订日期：2026-05-07*
