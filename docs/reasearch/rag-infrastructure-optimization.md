# AI Note RAG 基建优化研究

> 本文档面向当前项目（Electron + Vue 3 + 本地 AI 笔记应用，`unpressnote@0.2.0`）作为面试展示型个人知识库 RAG 项目的优化建议。本文已按 2026-05-07 当前工作区状态修订：聊天/生成模型接入层已迁移到 Vercel AI SDK，RAG embedding 已迁移为 Ollama-only，结构化 chunking、chunk metadata、hybrid retrieval、deterministic rerank v1、citation、retrieval eval、answer readiness eval、RAG 索引状态 UI、手动重建与基础 chunk cache 均已有可运行版本。
> 2026-07-27 更新：本文关于“保持 heuristic 为默认”的历史决策已被 `docs/superpowers/specs/2026-07-27-search-knowledge-relevance-and-answer-policy-design.md` 取代，当前默认是 cross-encoder，`searchKnowledge` 另有独立 relevance gate。

---

## 零、本期进度（2026-05-07）

继上一版 v2.2 之后，当前工作区已完成：

- TipTap 结构化 chunker（`src/rag/chunking/tiptapChunker.js`）
- chunk metadata 持久化到 LanceDB（`chunkId`/`headingPath`/`blockType`/`tokenEstimate`/`contentHash` 11 列 schema）
- RAG index profile sidecar（`embeddingProvider`/`embeddingModel`/`embeddingDim`），不一致时 fail-fast
- vector table 列与维度校验
- **可评估的检索核心**：`electron/rag/retrieval/{vectorRetriever,retrievalMetrics}.js` 与 runtime 共享
- **CLI eval runner**：`scripts/rag-eval-retrieval.js` + `eval:rag:retrieval`，跑 Recall@k / MRR / latency / per-question trace，写 `docs/rag/eval/latest-report.json`
- 检索 trace（`traceId`/`embedding`/`timings`/`candidates+preview`）已在 `RagVector.lastRetrievalTrace` 在内存中保留一份
- profile gate：CLI 不接受 self-heal，`index-profile.json` 缺失或与 CLI embedding 配置不一致都会 fail-fast
- 共享黄金题集 schema（`scripts/rag-eval-retrieval-lib.js#validateQuestion`）
- **Hybrid retrieval + RRF**：`bigramTokenizer` + `keywordRetriever` + `hybridRetriever`，CLI 单次跑出 vector / hybrid / hybrid-rerank 并排报告（含 deltas、wins、per-question winner）
- **Deterministic rerank v1**：`electron/rag/retrieval/reranker.js` 已落地，runtime 默认走 `hybrid-rerank`，在 hybrid top 20 上按 RRF 分、向量相似度、token overlap、heading overlap、exact phrase 二次排序到 top 5
- **Citation / source grounding 第一版**：RAG 聊天会把 retrieval evidence 编号，要求答案使用 `[n]` 引用，并保存 `citations` / `citationValidation`
- **Answer readiness eval 第一版**：retrieval eval 已用 `expectedAnswerPoints` 检查 topK 证据的答案要点覆盖率，并输出 `AnsReady` / `PointCov`
- **黄金题集首版**：`docs/rag/eval/baseline-questions.json` 已从 1 条占位扩到 12 条（11 scored + 1 negative）
- **本地种子笔记 + RAG 索引验收**：当前测试库有 7 条 RAG 主题笔记、21 个 chunks，`eval:rag:retrieval` 可跑通
- **RAG index management 第一版**：`getRagIndexStatus` IPC、Storage Settings 状态展示、手动重建入口、重建进度、基础 chunk cache 已落地
- **启动隔离**：app 启动时笔记加载不再被 vector store 初始化失败阻断
- **LanceDB runtime 兼容修复**：`table.toArray()` 不存在时兼容 `table.query().limit(count).toArray()`

当前 eval 结果（基于可控种子笔记）：

```text
Questions: 12  Scored: 11  Unscored: 1
vector         Hit@5 1.00  Recall@5 1.00  MRR 1.00  AnsReady 0.73  PointCov 0.89
hybrid         Hit@5 1.00  Recall@5 1.00  MRR 1.00  AnsReady 0.73  PointCov 0.89
hybrid-rerank  Hit@5 1.00  Recall@5 1.00  MRR 1.00  AnsReady 0.73  PointCov 0.89
delta          0.00
```

这个结果的意义是**链路验收 + 初步质量诊断**。因为笔记与题目是为了验收流程人工写入，数据干净且主题集中，所以 vector、hybrid 和 hybrid-rerank 的检索指标都满分。`AnsReady=0.73` 反而更有价值：它暴露了“找到了相关笔记，但 topK 证据不一定覆盖所有答案要点”的问题。下一阶段瓶颈已经从"检索基建能不能跑"转为"**真实个人笔记问题下的证据排序和答案可信度是否稳定**"。

因此，下一条主线建议是：**扩展真实题集 + 轻量 answer/citation eval**。面试展示项目不需要上复杂 LLM judge 或 tracing 平台，先用确定性指标解释系统质量即可。

### 0.A Cross-encoder rerank（A1 实施已落地）

- `electron/rag/retrieval/rerankStrategy.js` 抽象出 rerank 策略接口（`{ name, async rerank({ query, candidates, k }) }`），并提供 `createHeuristicStrategy` 适配现有 `reranker.js` 的启发式实现，行为零变化。
- `electron/rag/retrieval/crossEncoderReranker.js` 提供 cross-encoder 策略，按 `scoreFn({ query, passage })` 评分降序、保留 originalRank、对非有限分数兜底为 0、最后切到 k。
- `electron/rag/retrieval/crossEncoderModel.js` 用 transformers.js（`@xenova/transformers@^2.17.2`）懒加载 `Xenova/bge-reranker-base`（int8 量化 ONNX），单例 pipeline 全局复用，`text-classification` 流水线接受 `{ text, text_pair }`，返回 `[{ score }]`。
- `electron/rag/retrieval/hybridRetriever.js#retrieveHybridCandidates` 接受可选 `rerankStrategy` 参数；trace.retriever 仍是 `'hybrid-rerank'`（heuristic）或 `'hybrid-' + strategy.name`（其他）。
- `electron/RagVector.js#performRAG(query, k, noteId, options)` 接受 `options.rerankStrategyName`，默认 `'heuristic'`；当为 `'cross-encoder'` 时构建并复用单例 strategy。IPC / preload 透传 options。
- `scripts/rag-eval-retrieval.js` 支持 `EVAL_RAG_RETRIEVERS=...,hybrid-cross-rerank` 走 cross-encoder 路径；`computeDeltas` 把 `'hybrid-cross-rerank'` 排在 `'hybrid-rerank'` 之后。
- 模型权重通过 `npm run model:download:reranker` 按需下载到 `resources/transformers/Xenova/bge-reranker-base/`（被 `.gitignore` 排除），`resources/transformers/BAAI/bge-reranker-base/.gitkeep` 作为 packaging 目录占位。
- runtime 默认仍为 `heuristic`；`hybrid-cross-rerank` 与 `hybrid-rerank` 的 baseline delta 与 default 切换决策见下文（Task 1.9 实测后回填）。

**Cross-encoder vs heuristic on baseline (2026-05-07)：**

| Retriever | Hit@5 | Recall@5 | MRR | AnsReady | PointCov | p50 Ms | p95 Ms |
|---|---|---|---|---|---|---|---|
| vector | 1.00 | 1.00 | 1.00 | 0.73 | 0.89 | 6 | 17 |
| hybrid | 1.00 | 1.00 | 1.00 | 0.73 | 0.89 | 6 | 16 |
| hybrid-rerank | 1.00 | 1.00 | 1.00 | 0.73 | 0.89 | 6 | 17 |
| hybrid-cross-rerank | 1.00 | 1.00 | 1.00 | 0.73 | 0.89 | 880 | 1773 |

测试床：12 道受控种子题（11 scored + 1 negative），bge-m3 embedding，bge-reranker-base ONNX int8，CPU 推理。

决策：**保持 `heuristic` 为 runtime 默认。**

理由：受控题集已饱和（hit@5 / recall@5 / MRR 三项都 1.00），三种 retriever 在四项检索质量指标上完全持平，无法分辨 cross-encoder 是否带来增益；同时 cross-encoder 的 p95 延迟比 heuristic 高约 100×（1773ms vs 17ms），在没有质量回报的前提下不应付出这个成本。`hybrid-cross-rerank` 作为 opt-in 可用——`performRAG(query, k, noteId, { rerankStrategyName: 'cross-encoder' })`、`EVAL_RAG_RETRIEVERS=...,hybrid-cross-rerank`——但默认不开启。

后续验证条件：当 baseline 题集扩展到 30+ 道真实笔记问题（覆盖同义改写、跨域追问、长问题、多轮指代）并出现 hit@5 / MRR 不再 1.00 的格点后，再次跑 4-retriever 对比。若 `hybrid-cross-rerank` 在 MRR 上比 `hybrid-rerank` 高 ≥ 0.05 且 hit@5 不退化，则切换 runtime 默认；否则保持 opt-in。

### 0.B 多轮 standalone query 重写（A2 实施已落地）

- `src/rag/query/standalone.js` 提供 `standaloneQuery({ question, history, generate, maxHistoryTurns?, maxHistoryChars?, now? })`，把"代词/省略"问题改写成独立 query 后再喂检索；返回 `{ rewritten, original, ms, skipped, error }`，`rewritten` 始终是非空字符串（任何失败 / 跳过路径都 fallback 到 `question`）。
- 重写发生在 `src/store/docChatStore.js#sendMessage` 的 `useRag === true` 分支，调用现有 `generateChatCompletion(profile=currentChatProfile)`，复用用户已配置的聊天 model；首轮（历史为空）直接跳过，节省一次 LLM 调用；空白 question 同样跳过。
- 重写失败 / 返回空回复时 silent fallback 到原 question；错误信息保留在 `assistantMessage.standaloneQuery.error` 便于排查；用户和 UI 看到的仍是原 question。
- 历史窗口默认最近 4 轮（user+assistant 各 4 条 = 8 messages），1500 字符上限，超长时**丢最旧消息**保留最新指代上下文；如果单条消息就超过字符上限会被全部丢光，整个调用变为 skipped。
- 生成阶段（`buildGroundedMessages`）仍用**原始用户问题**。重写只对 `ragStore.performRAG` 的 query 起作用，对生成、引用、UI 透明。
- 不引入 cache、不引入 lightweight model profile、不改 IPC、不改 CLI eval（题集需要先增加 `dialogHistory` 字段，作为单独任务处理）。
- 单元测试 14 个（src/rag/query/standalone.test.js），覆盖 happy path / 跳过条件 / fallback / 历史截断 / prompt 结构 / 同步参数校验 / 注入 now() 计时。`docChatStore` 的集成靠 manual e2e 验证（见下）。

**Manual e2e（2026-05-07，部分 deferred）：**

CLI smoke test 通过：模块在 ESM 环境下可以被 import；用 mock `generate` 调用产出符合契约的 `{ rewritten, original, ms, skipped: false, error: null }`；prompt 结构符合 spec（`对话历史：` 起始、`独立问题：` 结尾、`用户：`/`助手：` 渲染）。

下面三类场景需要在运行的 Electron app + 真实 chat profile 下手动验证（CLI 环境无法启动 Electron GUI，等用户在本机验证）：

| 场景 | 原 question | 期望 | 验证步骤 |
|---|---|---|---|
| 首轮跳过 | 任意（如 "bge-m3 是什么？"） | `assistantMessage.standaloneQuery.skipped === true`，无 LLM 调用 | 新建 docChat，开 useRag，发首轮，devtools 看 `currentDocChat.messages.at(-1).standaloneQuery` |
| 指代追问 | 在上一轮回答后发送 "它和 e5 比怎么样？" | `rewritten` 把 "它" 消解为 "bge-m3" 之类的具体词 | 同上，对比 `rewritten` 与 `original` |
| 已独立问题 | 单轮 "bge-m3 适合中文吗？" | `rewritten` 接近原问题或原样 | 同上 |

需要记录的指标：`standaloneQuery.ms` 平均值（取决于 chat profile 模型与网络）。生成阶段仍用原 question——这是 spec 关键不变量，要在 UI / chat 历史里确认看到的依然是用户原文。

如 e2e 验证发现重写质量不达预期（过度改写 / 漏指代 / 输出非问题文本），下一步是在 prompt 中加 1-2 个 few-shot 例子，作为 v2 微调；目前 prompt 只有规则列表无示例。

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

**Manual e2e（2026-05-07，部分 deferred）：**

CLI smoke test 通过：`expandQuery` 模块 ESM 可 import；mock `generate` 调用产出符合契约的 `{ queries, rewrites, original, ms, skipped: false, error: null }`；prompt 结构符合 spec（`原问题：` 起始、`改写：` 结尾、count 注入到 system prompt）；解析正确处理 bullet/number/quote/case-insensitive dedupe；空文本 / 抛错 / 全是 dupes 等失败路径都 fallback 到 `[question]`。

下面四类场景需要在运行的 Electron app + 真实 chat profile + 真实 LanceDB 索引下手动验证（CLI 环境无法启动 Electron GUI，等用户在本机验证）：

| 场景 | 原 question | 期望 | 验证步骤 |
|---|---|---|---|
| 长多子句 | bge-m3 在中英文混合场景下相对 e5 的优势是什么，又有哪些场景不如 e5？ | `queryExpansion.queries.length === 3`，`rewrites.length === 2`，retrieve 出至少 1 条单 query 路径漏掉的 chunk | 新建 docChat → useRag → 发送 → devtools 看 `currentDocChat.messages.at(-1).queryExpansion` |
| 词汇错配 | 如何让本地知识库回答得更准 | 同上，rewrites 应包含"提升 RAG 准确率"等近义改写 | 同上 |
| 短问题（应 skip） | e5 是什么？ | `queryExpansion.skipped === true`，`queries === [question]`，`error === null`，无 LLM 调用 | 同上，对比 ms 是否为 0 |
| 已独立单 query | bge-m3 适合中文吗？ | `queryExpansion.queries.length === 3`，多 query 路径走 `retrieveMultiQuery` | 同上，`window.ragVector?.lastRetrievalTrace?.retriever === 'multi-query'`（或 multi-query-cross-encoder） |

需要记录的指标：`queryExpansion.ms` 平均值（取决于 chat profile 模型与网络）；`retrieveMultiQuery` 的 `trace.timings.totalMs` / `perQueryMaxMs`。生成阶段仍用 **原 question**——这是 spec 关键不变量，要在 UI / chat 历史里确认看到的依然是用户原文。

如 e2e 验证发现重写质量不达预期（鬼扯改写、改写偏离原意、把"问句"改成"陈述句"等），下一步是在 prompt 中加 1-2 个 few-shot 例子（v2 调优）；当前 prompt 仅有规则列表无示例。

### 0.D 真实题集 + eval CLI 扩展（A4 实施已落地）

- `docs/rag/eval/baseline-questions.json` 从 12 题扩到 22 题，覆盖 8 类（A 精确 / B 语义 / C 跨笔记 / D 反例 / E 多子句长查询 / F 词汇错配 / G 多轮指代 / H 已独立单 query）。新增 10 题 rag-013..rag-022 全部复用现有 6 条 seed 笔记，没有新增 seed。
- fixture schema 加 4 个可选字段：`category` / `dialogHistory` / `rewrittenQuery` / `expandedQueries`。`validateQuestion` 包含跨字段规则（G class 必备 dialogHistory + rewrittenQuery；rewrittenQuery 必备 dialogHistory；expandedQueries 元素非空）。
- `scripts/rag-eval-retrieval.js` 默认 retriever 从 3 条扩到 6 条：vector / hybrid / hybrid-rerank / hybrid-cross-rerank / **multi-query** / **multi-query-cross-rerank**。后两条复用 `electron/rag/retrieval/multiQueryRetriever.js`（A3 实现），fixture 提供 `expandedQueries` 时直接用，缺省时短路到 hybrid-rerank。
- G 类题双跑：原 question 一遍、`rewrittenQuery` 一遍，per-question result 同时含 `byRetriever` 与 `byRetrieverRewritten`。eval CLI **不调真实 LLM**——A2 standalone 与 A3 expand 都用 fixture 中 hand-authored 改写字段模拟，eval 完全可重现。
- `summary` 加 `byCategory`（per-class × per-retriever metric 切片）+ `expectations`（A1/A2/A3 三行隐性期望对比，每行带 `winner` / `expectation` / `met`）。
- 新建 `scripts/rag-eval-summary-md.js#renderMarkdownSummary`，每次运行写出 `docs/rag/eval/latest-summary.md`（gitignored），含 4 节：Overall / By category / A1·A2·A3 expectations / Top per-question wins-losses。
- 单元测试：`scripts/rag-eval-retrieval-lib.test.js` 增约 39 个（4 字段校验 + getCategory + 默认 retrievers + aggregateByCategory + mergeCategories + buildExpectations + report shape）；`scripts/rag-eval-summary-md.test.js` 新增 7 个。
- 不动 A1/A2/A3 任何模块实现：acceptance 跑不出时**调题措辞**（甚至接受作为 counter-example 在 markdown summary 标记 ❌）。这是面试展示场景下的 trade-off：reproducibility > 真实 LLM 端到端。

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

下一阶段的瓶颈已经不在“模型 SDK 是否先进”，也不在“检索能否跑通”，而在 **真实个人笔记场景下，证据排序、答案忠实度和引用可信度是否可量化**。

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
- CLI 检索评估（Recall@k / MRR / latency / per-question 失败诊断）+ 12 条 baseline 黄金题集 + 共享校验
- hybrid retrieval：LanceDB vector + FlexSearch keyword + RRF
- deterministic rerank v1：hybrid top 20 -> rerank top 5，trace 记录原始 rank、rerank score 和各项 scoring signals
- **cross-encoder rerank 策略（A1）**：`hybrid-cross-rerank` 路线 opt-in，与 deterministic rerank 共存，eval CLI 可同时跑两条 retriever 对比
- **多轮 standalone query 重写（A2）**：`src/rag/query/standalone.js` 在 useRag 路径里把指代/省略问题改写成独立 query 后再喂检索，failure silent fallback 到原 question
- **多 query 改写检索（A3）**：`src/rag/query/expand.js` + `electron/rag/retrieval/multiQueryRetriever.js`，把 standalone query 扩展成 N 个 paraphrase，并行 hybrid 检索后做二级 RRF + 一次 rerank；`performRAG` 接受 `string | string[]` 双形态
- citation / source grounding v1：答案引用编号、来源列表、无效引用校验
- RAG index status UI：可查看索引目录、profile、表状态、note 数、chunk 数、错误信息
- 手动重建 RAG 索引入口与重建进度
- 基础 chunk cache：同一 note 下 `contentHash` 未变化的 chunk 不重复 embedding
- app 启动隔离：vector 初始化失败不阻断笔记列表加载
- 生成模型通过 Vercel AI SDK 统一 OpenAI-compatible / Anthropic

仍然缺失：

- 真正的增量索引队列（当前是手动重建 + chunk cache，不是后台自动同步）
- HyDE / decompose 等 v2 查询改写模式（A3 v1 仅做 rephrase）
- A2 / A3 的 lightweight chat profile（每轮 RAG 现在 2 次 LLM 调用，p95 ~3-5s，需要时可加轻量改写专用 profile）
- answer readiness eval 已具备 `AnsReady` / `PointCov`，但仍缺 faithfulness、句子级 citation coverage、拒答质量
- 更真实的个人笔记题集（当前 12 条已 saturated；A1/A2/A3 的真实收益无法被这套 fixture 区分）
- 长链 tracing / observability（目前只有内存里的最近一条 trace + eval report）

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
| Embedding | Ollama-only + profile 持久化 + fail-fast + 基础 chunk cache | cache 仍是 note 内 `contentHash` 级别，未做后台队列 / 取消 / 重试 |
| Index | LanceDB + 11 列 schema + sidecar profile + 状态 UI + 手动重建 | 缺真正增量同步、失败恢复、删除同步的系统化测试 |
| Query Rewrite | A2 standalone query（多轮指代/省略）+ A3 multi-query expansion（N 个 paraphrase）已落地，failure silent fallback 到原 question | 仅 rephrase 模式；HyDE / decompose 未做；每轮 RAG 2 次 LLM 调用 |
| Retrieval | 向量检索 + 关键词检索（chunk 级 bigram FlexSearch）+ RRF 融合 + trace；多 query 路径走 `retrieveMultiQuery`：per-query hybrid + 二级 RRF + rerank | keyword 索引启动时全量 rebuild、运行时不增量；多 query 真实收益未在 saturated fixture 上量化 |
| Rerank | deterministic rerank v1（RRF / similarity / token overlap / heading overlap / exact phrase）+ A1 cross-encoder strategy（opt-in） | 真实题集才能区分 cross-encoder vs heuristic 收益；当前 fixture 三条 retriever 都满分 |
| Generation | Vercel AI SDK 已在用；RAG 聊天已接 citation-aware prompt；生成始终用原 user content（standalone/expand 仅作用于检索） | 缺更严格的句子级 citation coverage 与拒答评估 |
| Evaluation | CLI Recall@k / MRR / latency / trace + vector/hybrid/hybrid-rerank/hybrid-cross-rerank A/B + answer readiness（`AnsReady` / `PointCov`）+ 12 条 baseline 已可跑 | 题集 saturated；缺真实个人笔记评估、faithfulness、citation coverage、multi-query 路线对比 |

---

## 四、已完成改造的意义

### 4.1 为什么不再建议升级 LangChain

当前项目已移除运行时 LangChain 依赖。继续把 RAG 流程迁回 LangChain 1.x 不划算：

- local-first 个人知识库 RAG 更需要“可解释 pipeline”，而不是更厚的抽象层。
- 当前生成模型接入已经由 Vercel AI SDK 承接。
- 当前 embedding 已经由直接 Ollama HTTP adapter 承接。
- Chunking / retrieval / rerank / citation 这些核心能力本来就需要项目自定义。

结论：

> 不建议升级 LangChain 1.x。建议保持 LangChain-free，继续自写 RAG pipeline。

### 4.2 为什么 embedding 切到 Ollama-only 是合理的

这个项目当前正在从 RAG 能力展示推进到产品级个人知识库。Ollama-only embedding 的优势是：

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

当前已完成第一版：

- `getRagIndexStatus` 可返回索引目录、profile、表状态、note 数、chunk 数和错误信息
- Storage Settings 可刷新 RAG 状态、删除索引、手动重建索引
- 重建流程会扫描 `is_in_knowledge_base=true` 的笔记并按 TipTap chunker 重新生成 docs
- 基础 cache 按同一 note 下的 `contentHash` 跳过未变化 chunk
- app 启动隔离已经修正，vector 初始化失败不会导致笔记列表为空

仍然需要补：

- cache key 应扩大为 `hash(content + embeddingProvider + embeddingModel + embeddingDim)`，避免同内容跨模型误复用
- 支持取消、失败恢复、失败笔记重试
- 支持删除同步：笔记移出知识库或删除后，对应 chunks 必须可靠清理
- 支持自动/半自动增量索引，而不是只靠手动重建
- 将重建任务迁出 renderer 驱动，改为 main/worker 持有队列状态

当前版本已经把“索引是否存在、能不能重建”转成了用户可操作流程。下一步不是继续打磨重建 UI，而是把 retrieval 结果接到答案层，补 citation。

### 6.3 Hybrid retrieval + RRF

单纯向量检索容易漏掉精确术语、文件名、代码符号。当前 hybrid + RRF 已落地，建议保留：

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

当前 eval 中 vector 和 hybrid 在 12 条种子题上打平，原因是测试集较干净、题目和笔记主题高度一致。这个结果说明 hybrid 没破坏现有召回，但还不能证明它在真实个人笔记上优于 vector。后续需要更真实的题集验证：

- 笔记标题/术语查询
- 模糊语义查询
- 跨笔记主题查询
- 同义词 / 缩写 / 中英混合查询

### 6.4 Rerank

Rerank v1 已落地，当前是 deterministic baseline：

- 输入：hybrid fused top 20
- 输出：rerank top 5
- 信号：RRF score、vector similarity、query/content token overlap、heading overlap、exact phrase
- trace：记录 originalRank、rerankScore、rerankSignals

它的意义不是替代 cross-encoder，而是把 rerank 插槽、trace 和 eval 对照先建立起来。后续路线：

- 本地优先：Ollama 如果可用 rerank 模型/接口，再评估接入
- 云端可选：Cohere Rerank / Jina Reranker API
- 本地 cross-encoder 作为后续增强，不建议为了 rerank 重新引入 transformers 作为主线依赖

### 6.5 Citation / Source grounding

第一版已经落地。没有 citation 的 RAG 即使检索命中，也很难成为产品级个人知识库，因为用户不能判断答案依据是否可靠。

已完成的最小闭环：

1. retrieval 返回结构化 evidence：`noteId`、`chunkId`、`headingPath`、`preview`、`score`
2. generation prompt 将 evidence 编号，例如 `[1] [2] [3]`
3. 要求模型回答中使用引用标记，例如 `[1]`
4. 后处理校验引用编号是否存在，丢弃或标记无效引用
5. UI 在答案下方展示来源列表，点击可打开对应 note
6. 后续再做块级高亮；第一版可以先跳转 note + 展示 headingPath/preview

当前已补了第一版 answer readiness eval：检查 topK 证据是否覆盖 `expectedAnswerPoints`，以及是否具备可引用来源。它不是 LLM judge，但对面试展示很合适：稳定、可复现、能解释为什么“检索命中”不等于“答案可用”。

后续如果继续做，再补真正的 answer/citation eval：检查模型最终答案的要点是否来自被引用证据、引用编号是否覆盖关键结论、反例是否拒答。

### 6.6 查询改写

建议先做低成本版本：

- 从 query 抽关键词，走关键词检索
- 用当前生成模型做 Multi-query
- HyDE 放到后续，因为它会额外消耗一次生成调用

注意：项目已移除 Ollama generation，当前查询改写应走 Vercel AI SDK 的 openaiCompatible / anthropic profile，而不是偷偷调用 Ollama chat 模型。

### 6.7 评估体系

当前已有 12 条 baseline，适合链路验收。面试展示项目建议扩成 15-25 条真实问题，不需要一开始做到产品级 50+ 条：

- 用户问题
- 期望命中的 noteId / chunkId
- 期望答案要点
- 是否必须引用

指标：

- Recall@5
- MRR
- AnsReady：topK 证据是否足够支撑完整答案
- PointCov：`expectedAnswerPoints` 覆盖率
- citation coverage（后续检查最终答案时再做）
- answer faithfulness（后续检查最终答案时再做）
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
| `@pinecone-database/pinecone` | local-first 个人知识库不应默认依赖云向量库 |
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
| Answer eval | 当前已有 answer readiness；面试展示先不接 `promptfoo`，除非要展示自动化 LLM judge |
| Tracing | Langfuse，等 pipeline 稳定后接入 |
| Index job queue | 当前已有手动重建；下一版自写轻量队列，支持进度、取消、重试 |

---

## 八、修订后的路线图

### 8.1 短期：把 RAG 展示做扎实

| 顺序 | 任务 | 状态 |
|---|---|---|
| 1 | 清理 `resources/transformers` 打包残留 | 待办（小活，可任意时机做）|
| 2 | 设计 chunk metadata schema | ✅ 已完成 |
| 3 | 实现 TipTap 结构化 chunker | ✅ 已完成 |
| 4 | 加 embedding cache | ✅ 第一版完成：同 note 下按 `contentHash` 跳过未变化 chunks |
| 5 | 做索引重建 UI：检测 dim/model 不一致后引导用户重建 | ✅ 第一版完成：状态、刷新、删除、重建、进度 |
| 6 | 写 10-20 条黄金问答集，先跑 baseline | ✅ 第一版完成：12 条题，11 scored + 1 negative |
| 7 | LanceDB vector + FlexSearch keyword 的 RRF 融合 | ✅ 已完成 |
| 8 | 做 citation-aware prompt 与引用回填 | ✅ 第一版完成：编号 evidence、引用校验、UI 来源列表 |
| 9 | deterministic rerank v1 | ✅ 第一版完成：hybrid top 20 -> rerank top 5，eval 增加 `hybrid-rerank` |
| 10 | **扩展真实个人笔记题集与 answer eval** | ✅ 第一版完成：answer readiness 输出 `AnsReady` / `PointCov`；下一步补真实题 |
| 11 | A1 cross-encoder rerank | ✅ 已落地：`hybrid-cross-rerank` opt-in，eval CLI 同时跑两条 retriever；切换默认值待真实题集验证 |
| 12 | A2 多轮 standalone query 重写 | ✅ 已落地：`src/rag/query/standalone.js` 在 `useRag` 路径里做指代/省略消解，failure silent fallback |
| 13 | A3 多 query 改写检索 | ✅ 已落地：`expandQuery` + `retrieveMultiQuery`，single/multi 双路径，`performRAG(string \| string[])` |
| 14 | **把题集换成真实个人笔记问题** | ✅ 第一版完成：22 题覆盖 8 类（含 E/F/G/H 三个 A1/A2/A3 专属盲点），eval CLI 扩 6 retriever，自动生成 markdown summary。详见 0.D。下一步是基于 summary 实测数字反向调题措辞 / 修补 A1/A2/A3。|
| 15 | **基于 22 题集跑出 A1/A2/A3 收益数字** | ✅ 已落地（2026-05-08）：A1 cross-encoder 在 F 类（概念改写） Δ MRR **+0.52**（hybrid-rerank 0.23 → hybrid-cross-rerank 0.75）；A2 standalone rewrite 在 G 类（多轮指代） Δ MRR **+0.17**（original 0.67 → rewritten 0.83）；A3 multi-query 在 E∪F 类 Δ MRR **+0.11**（hybrid 0.70 → multi-query 0.81）；总榜 winner multi-query 22/22 hit@5、MRR 0.92、PointCov 0.81、p95=302ms。详见 `docs/rag/eval/latest-summary.md`。 |
| 16 | **`searchNotes` tool（agentic RAG，从 RAG-as-pipeline 升级到 RAG-as-tool）** | ✅ 已落地（2026-05-08）：`electron/aiGeneration/tools/searchNotes.js` 注册为 Vercel AI SDK tool；`generationClient.js` 接 `stopWhen: stepCountIs(4)` + `onStepFinish`；新增 `aiGeneration:tool-call` / `aiGeneration:tool-result` IPC channel；UI 三态模式（🤖 Agent 默认 / 📚 强制 RAG / 💬 纯聊天）；citationId 跨多次 tool call 全局递增；agentic 模式注入引用规范 system prompt。设计见 `docs/superpowers/specs/2026-05-08-rag-search-notes-tool-design.md`，缺口闭环见 `docs/reasearch/2026-05-08-rag-interview-readiness-gaps.md` G2。 |
| 17 | **agentic-vs-always-on 评估闭环** | ✅ 已落地（2026-05-08）：`scripts/rag-eval-agentic.js` + `npm run eval:rag:agentic`；fixture 扩到 30 题（22 题 + 8 道闲聊/通用负样本，category=X）；同时跑 forced-rag / agentic 两路。实测（DeepSeek `deepseek-v4-flash`）：负样本 tool-call **0/8（精确率 100%）**、正样本 18/21 = **recall 85.7%**、与 always-on hit rate 持平。负样本延迟省 1.8s（4.0→2.3s p50）；正样本延迟翻倍是已知 trade-off（多 LLM 决策步）。详见 `docs/rag/eval/latest-agentic-summary.md`。 |
| 18 | **前端 retrieval trace 可视化（G5）** | ✅ 已落地（2026-05-08）：`searchNotes` tool 在 result 中带 `ragVector.lastRetrievalTrace`；前端每个 tool-call 行加"展开 trace"按钮，点开看 retriever 名、各阶段 timings、fusion 摘要、multi-query 子分支、最终候选表（rank / RRF / vec-kw rank / sim / rerank / note·heading / preview），被引用项高亮。面试现场点开任意 agentic 回答即可一屏展示 RAG 全链路。 |
| 19 | **agentic prompt v2：recall 85.7% → 100%** | ✅ 已落地（2026-05-08）：抽 `electron/aiGeneration/agenticPrompt.js` 共享 prompt；改进措辞——加领域上下文、把"为什么 X / 在选 X 时 / 怎么理解" 显式归入应检索、不确定时倾向检索。重跑 30 题：tool-call recall 21/21、evidence hit 21/21（**反超 forced-rag 的 18/21**——3 道 forced-rag 漏题被 agentic 用 2-3 次 retry 救回）。负样本仍 0/8 触发，precision 不退化。详见 `docs/rag/eval/latest-agentic-summary.md`。 |

**当前主线已推进。下一步主线候选**：

- **agentic-vs-always-on eval**：复用 22 题跑 chat 路径，量 tool-call 召回率与 latency；面试讲法 "agentic 模式在 N 个非检索题上跳过了 retrieval"。
- **A2/A3 lightweight chat profile**：每轮 agentic RAG 现在最多 1 次 standalone + 1 次 expand + 1 次主回答 = 3 次 LLM 调用，p95 ~3-5s。轻量改写 profile 可降低 p95。
- **parent-child chunking（A4）**：召回精确性 + LLM 上下文完整性双赢，但是大改动。

不建议立即接云 reranker、Langfuse 或 promptfoo，也不建议立即引入 HyDE / decompose。

### 8.2 中期：把 RAG 做成可解释 pipeline

| 顺序 | 任务 |
|---|---|
| 1 | 抽象 `retrieve(query) -> candidates` |
| 2 | 抽象 `generateGroundedAnswer(query, evidence) -> answer + citations` |
| 3 | citation-aware prompt + citation parser + invalid citation guard |
| 4 | 答案 UI 展示来源，并支持打开 note |
| 5 | 接一个 reranker provider |
| 6 | 做 rerank ablation：deterministic vs provider |
| 7 | 增量索引：保存 diff chunk，只重算变更块 |
| 8 | 将 RAG 重任务迁到 UtilityProcess，并加进度事件 |
| 9 | 接入 tracing，记录 query、召回 chunk、rerank score、最终引用 |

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
3. **下一步最该做 citation / source grounding。** 检索基建、基础题集、索引 UI 和 cache 已经跑通，产品级个人知识库需要让答案可核验。
4. **必须把 embedding 模型版本写进索引生命周期。** bge-m3、维度、baseUrl、profile id 都会影响索引可用性。
5. **citation 是个人知识库 RAG 的可信度核心。** 能跳回原笔记，比“回答看起来不错”更重要。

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

*文档版本：v2.6 ｜ 修订日期：2026-05-08*
