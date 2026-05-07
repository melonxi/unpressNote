# 个人知识库 RAG 就绪度评估（2026-05-07）

> 本文是对 `unpressnote@0.2.0` 当前 RAG 链路作为"个人知识库 RAG"的就绪度评估，并给出按 ROI 排序的增强建议。
> 评估锚定的代码版本：当前工作区（main 分支，82 commits ahead of origin）。
> 与 `docs/reasearch/rag-infrastructure-optimization.md` 的关系：那份文档是**纵向研究**（持续记录基建演进），本文是**横向就绪度切片**——回答"作为个人知识库够不够用"。

---

## 0. TL;DR

- 作为"应用内 TipTap 笔记"的 RAG，当前链路**已经够用**，并且工程化质量超过常见开源 demo。Hybrid + RRF + 启发式 rerank、CJK bigram 全文索引、chunk cache、retrieval trace、CLI 评估闭环都到位。
- 作为"通用个人知识库 RAG"，**还不够**。三个最大的功能缺口：
  1. **只能索引应用内的笔记**——拖入 PDF / DOCX / 网页 / 图片不会进 RAG。
  2. **检索质量天花板被启发式 rerank 限制**——同义改写、概念表述差异会被压低。
  3. **多轮上下文 / 代词指代不进检索**——口语化连续提问会失源。
- 推荐先动 **A 级**（直接影响回答质量），其次 **B 级**（功能扩展），C/D 级是体验和长尾。

---

## 1. 当前 RAG 链路盘点

### 1.1 索引侧

| 环节 | 当前状态 | 关键文件 |
|---|---|---|
| 数据源 | **仅** 应用内 TipTap 笔记 JSON | `src/store/ragStore.js:13` |
| Chunking | TipTap-aware，按 heading/paragraph/list/code/table/blockquote 分块；max=500 tokens、overlap=60；headingPath 注入 chunk 头部；CJK 标点感知分隔符；code/table 原子不切 | `src/rag/chunking/tiptapChunker.js:306` |
| 增量索引 | contentHash 去重 + stale chunk 自动清理 | `electron/rag/chunkCache.js`、`electron/RagVector.js:192` |
| 元数据 | `noteId` / `chunkId` / `chunkIndex` / `headingPath` / `blockType` / `tokenEstimate` / `contentHash` / `source` / `timestamp` | `electron/embedding/ragVectorIndex.js:11` |
| 写入并发 | Worker thread，主进程不阻塞 | `electron/workers/vectorWorker.js` |
| 自动监听 | 缺失（手动 `rebuildRagIndex`） | — |
| 多格式摄取 | **缺失**（`pdfjs-dist` / `tesseract.js` / `@mozilla/readability` 已装但未接入索引） | — |

### 1.2 Embedding

| 环节 | 当前状态 |
|---|---|
| Provider | **锁定 Ollama**（`interfaceType !== 'ollama'` 直接抛错）`electron/embedding/ollamaEmbeddings.js:12` |
| 默认模型 | `bge-m3`（多语言、1024 维、中文友好） |
| 维度探测 | 启动时 `embedQuery("测试文本")` 自动获取 |
| Profile 校验 | sidecar `index-profile.json`，模型 / 维度变更时 fail-fast `electron/embedding/ragVectorIndex.js:72` |
| Query/Passage 不对称 | 缺失（bge-m3 默认对称，可不强求；但若换 e5 / GTE 类需要） |
| Embedding 缓存 | 缺失（query 端） |
| 资源残留 | `resources/transformers/BAAI/bge-small-zh-v1.5` 仍打包但运行时未用 |

### 1.3 检索

| 环节 | 当前状态 | 关键文件 |
|---|---|---|
| 向量库 | LanceDB 0.12，本地 `userData/LanceDB/ragVectorStore` | `electron/RagVector.js:55` |
| 距离 | cosine | `electron/rag/retrieval/vectorRetriever.js:55` |
| 全文索引 | FlexSearch + 自研 CJK bigram tokenizer | `electron/rag/retrieval/keywordRetriever.js`、`bigramTokenizer.js` |
| Hybrid 融合 | RRF（c=60），overfetch=20 | `electron/rag/retrieval/hybridRetriever.js:8` |
| Rerank | **启发式**（rrf×100 + vectorSim + tokenOverlap×4 + headingOverlap×3 + exactPhrase×3） | `electron/rag/retrieval/reranker.js:4` |
| Cross-encoder Rerank | **缺失** |
| Metadata filter | 仅 `noteid` | `electron/rag/retrieval/vectorRetriever.js:57` |
| Query 改写 / HyDE / Multi-query | **缺失** |
| 多轮上下文进入检索 | **缺失**（仅当前轮 question 嵌入） |
| Top-k | runtime 默认 5；overfetch 20 → RRF 20 → rerank 5 |
| Trace | 完整结构（`traceId` / `timings` / `candidates` / `sourceRanks` / `preview`），但前端未消费 |

### 1.4 生成

| 环节 | 当前状态 | 关键文件 |
|---|---|---|
| LLM SDK | Vercel AI SDK | `electron/aiGeneration/generationClient.js` |
| Provider 支持 | OpenAI / OpenAI Compatible / Anthropic | `electron/aiGeneration/profileAdapters.js` |
| Streaming | 支持 | `streamChatCompletion` |
| Grounded prompt | "只能基于编号证据"+"必须 `[N]` 引用"+"证据不足说我不知道" | `src/rag/citation/grounding.js:61` |
| Citation 校验 | `validateCitations` 解析 `[N]` 标记并校验合法性 | `src/rag/citation/grounding.js:99` |
| 答案 faithfulness | **缺失**（不验证答案事实是否真的来自引用） |
| 旧 RAG 路径残留 | `docChatStore.js:606 sendRagChatMessage` 仍是无引用的旧 prompt | — |

### 1.5 工程闭环

| 环节 | 当前状态 |
|---|---|
| 评估集 | `docs/rag/eval/baseline-questions.json`（12 题，11 scored + 1 negative） |
| CLI 评估 | `npm run eval:rag:retrieval`，跑 vector / hybrid / hybrid-rerank 对比 |
| 指标 | hit@k / recall@k / MRR / latency p50/p95/max / answerReadiness（要点覆盖） |
| 报告 | `docs/rag/eval/latest-report.json` |
| 三库分层 | `rag_vectors`(chunk) / `notes`(笔记摘要) / `chat_vectors`(聊天摘要) |
| 联检 | **缺失**（三个表互相不查） |
| 缓存（query/answer） | 缺失 |
| 结构化日志 | 缺失（大量 console.log） |
| 多用户 / 同步 | N/A（个人本地单用户即设计目标） |

---

## 2. 评估结论

### 2.1 作为"应用内笔记 RAG"——✅ 够用

- 索引、检索、引用、评估闭环都成熟。
- 当前 baseline eval 显示 vector / hybrid / hybrid-rerank 在 12 题受控集上 hit@5 都满分，主要瓶颈在 `AnsReady=0.73`（top-k 证据不一定覆盖所有答案要点），这是个**回答覆盖度**问题而不是**召回率**问题。

### 2.2 作为"通用个人知识库 RAG"——❌ 还差三块

1. **数据来源单一**：用户的 PDF / DOCX / 网页 / 截图无法进库。
2. **检索质量天花板**：纯启发式 rerank 撑不到"同义改写也能精准排序"的层次。
3. **对话型检索能力缺失**：多轮指代、长问题改写、口语化输入都会丢源。

### 2.3 数据/真实负载校准

当前评估集是为验收链路人工写的，主题集中、表达清晰。**真实个人笔记**通常具备：长度差异极大、跨语言混写、术语自创、口语化、引用断章——这些场景下，当前的 `hybrid-rerank` **不会**继续保持满分。所以"可以发版"和"扛得住真实流量"是两件事，需要先扩真实题集再下定论。

---

## 3. 分级增强建议（按 ROI 排序）

### 🔴 A 级 — 直接影响回答质量（先做）

| ID | 建议 | 主要改动 | 预期收益 |
|---|---|---|---|
| **A1** | Cross-encoder reranker（`bge-reranker-v2-m3` via transformers.js 本地） | 新增 `electron/rag/retrieval/crossEncoderReranker.js`；hybridRetriever 增加 `rerankStrategy` 选项；`resources/transformers` 复用打包 | top-3 命中率 +10~20%；同义改写场景显著改善 |
| **A2** | 多轮上下文进入检索 | `docChatStore.js:268` 在 `performRAG` 之前调用"独立化重写"；新增 `src/rag/query/standalone.js` 用 LLM 把"它/那个"消解 | 多轮对话源命中率显著提升 |
| **A3** | Query 改写 / HyDE / Multi-query | 新增 `src/rag/query/expansion.js`；并行 2-3 个 query 检索 → RRF 二级融合 | 长问题、模糊问题召回质量提升 |
| **A4** | Parent-child / small-to-big chunking | `tiptapChunker.js` 增加 `parentChunkId`；schema 加列；retriever 增加 `expandToParent` 选项 | 命中精确性 + LLM 上下文完整性双赢 |

### 🟡 B 级 — 个人知识库的功能扩展

- **B1** 多格式文档摄取（PDF / 图片 OCR / 网页 / DOCX）。`pdfjs-dist` `tesseract.js` `readability` `cheerio` 已装。
- **B2** 两库联检：`noteVector` 选 top-N 候选笔记 → `ragVector` 在这些笔记内精排。
- **B3** Metadata filter 扩展：tags / 时间范围 / 笔记目录路径。
- **B4** 代码块按函数边界切分。

### 🟢 C 级 — 工程 / 体验

- **C1** `chatVectorStore` 接入 RAG 检索（"以前怎么聊过这话题"）。
- **C2** Trace 在前端调试模式可视化。
- **C3** Embedding provider 解锁（OpenAI / 内置 transformers.js）。
- **C4** 意图路由（自动判断是否需要 RAG）。
- **C5** README 与代码不一致（仍写"LangChain.js"）。
- **C6** `sendRagChatMessage` 旧 prompt 路径删除或迁到 grounded 模式。

### ⚪ D 级 — 长尾 / 高级

- **D1** 答案 faithfulness 校验（NLI 或 LLM-as-judge）。
- **D2** 知识图谱 / 双向链接（README 提到，未实现）。
- **D3** 闪卡 / SRS（README 提到，未实现）。
- **D4** 多模态（OCR 已装但未接 RAG）。
- **D5** 多设备同步。

---

## 4. 推荐路线

按"能在两周内看到回答质量提升"的目标排：

```
Phase 1（约 2-3 天）  A1 cross-encoder reranker
                     已有 resources/transformers，最小新增依赖
                     评估闭环已就绪，做完直接跑 eval 看 delta

Phase 2（约 2-3 天）  A2 多轮上下文进入检索
                     独立化 query 重写，对真实对话立竿见影

Phase 3（约 3-4 天）  A3 query 改写 / multi-query
                     依赖 A2 的重写基础设施

Phase 4（约 4-5 天）  A4 parent-child chunking
                     需要改 chunker + schema + retriever，最大改动
```

A 级整套做完后，再扩真实题集（30-50 题）跑 eval，对比 baseline 决定下一步是攻 B 级（数据来源）还是继续打磨 A 级。

---

## 5. 评估方法

每个 A 级条目都需要在合并前满足：

- [ ] 单元测试通过（沿用 `node:test` + `node:assert/strict` 风格，与源文件同目录 `.test.js`）
- [ ] `npm run eval:rag:retrieval` 跑出新 retriever 的 hit@k / recall@k / MRR / latency
- [ ] 与 baseline 至少 hit@5 不退化、p95 latency 不超过 baseline 1.5 倍
- [ ] 在 `docs/reasearch/rag-infrastructure-optimization.md` 增量更新一节

---

## 6. 已知的相邻清理（与本评估无强依赖，但顺手可做）

- 移除 `chromadb` `@pinecone-database/pinecone` 依赖（未使用）。
- 移除 `quill` `quilljs-markdown` `vue-quilly`（与 TipTap 重复）。
- 在 `fuse.js` 与 `flexsearch` 中保留一个（当前 keyword 检索用 flexsearch，可移除 fuse.js）。
- `resources/transformers/BAAI/bge-small-zh-v1.5` 在 A1 落地前不要清理（A1 会用到本地 transformers 打包路径）。
- `README.md:114` "LangChain.js" → "Vercel AI SDK"。
