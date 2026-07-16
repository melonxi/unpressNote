# 产品化知识库 RAG 对标与当前项目差距分析（2026-05-27）

> 本文沉淀 2026-05-27 对主流非实验性质、已进入产品的知识库 RAG 实现调研，并对照 `unpressnote@0.2.0` 当前 RAG pipeline 的能力缺口。
> 目标不是追逐论文方案，而是判断当前项目相对 OpenAI File Search、Azure AI Search、Amazon Bedrock Knowledge Bases、Vertex AI Search/RAG Engine、LlamaCloud、Dify、RAGFlow 这类产品化 RAG 的工程差距。

---

## 0. TL;DR

当前项目不是初级 RAG demo。它已经具备：

- 本地 `@huggingface/transformers` + ONNX/q8 推理运行时。
- `bge-m3` embedding、LanceDB 本地向量库。
- TipTap-aware 结构化 chunking。
- chunk cache、index profile、模型 revision/dtype 校验。
- vector + keyword hybrid retrieval、RRF fusion。
- heuristic rerank、可选 cross-encoder rerank。
- multi-query、standalone query rewrite。
- retrieval trace、离线 eval。

但产品化知识库 RAG 的主线已经从"向量搜索"演进到：

```text
文档理解/解析
  -> 结构化 chunking + metadata enrichment
  -> dense + sparse/BM25 hybrid retrieval
  -> query planning / decomposition / filtering
  -> retrieve many, rerank, compress/select context
  -> claim-level grounding / citations
  -> permission/security/quality governance
```

当前项目最大的差距集中在六类：

1. Query planning 还偏浅，没有稳定的检索策略调度器。
2. Metadata/filtering 能力弱，基本只有 `noteId` 级过滤。
3. Keyword 路径不是工业级 BM25/字段检索，hybrid 增益有限。
4. Rerank 没有产品化调度，cross-encoder 质量收益和延迟成本还没被策略化。
5. 文档理解能力弱，主要适合应用内 TipTap 笔记，不适合复杂 PDF/表格/图片/附件。
6. Grounding、安全、线上质量治理还停留在基础层。

优先级建议：

1. 先做 `bge-m3` `cls` vs `mean` pooling A/B eval。
2. 做 metadata filtering：tags、mtime、folder/source、blockType、note scope。
3. 升级 keyword/BM25 路径和字段权重。
4. 做 adaptive retrieval policy：按问题类型/置信度决定 multi-query 和 cross-encoder。
5. 做 parent-child / small-to-big 检索。
6. 做 claim-level grounding、evidence sufficiency gate、安全清洗和 trace 反馈闭环。

---

## 1. 调研范围

本次只看已经融合进产品或托管服务的 RAG 能力，不把单篇论文或未产品化 demo 作为主要标杆。

| 产品/系统 | 关注点 |
|---|---|
| OpenAI File Search / Vector Stores | query rewrite、multi-search、keyword+semantic、rerank、attributes filter、ranking options |
| Azure AI Search | hybrid search、RRF、semantic ranker、agentic retrieval、document-level access control |
| Amazon Bedrock Knowledge Bases | hybrid search、metadata filtering、reranking、advanced parsing/chunking/query reformulation |
| Google Vertex AI Search / RAG Engine | grounding metadata、retrieved chunks、LLM parser、document chunking/OCR |
| LlamaCloud | parse/extract/index 一体化、复杂文档结构化、130+ 文件格式 |
| Dify Knowledge Base | semantic/full-text/hybrid retrieval、rerank、metadata filtering、LLM-based metadata filtering |
| RAGFlow | deep document understanding、template chunking、hybrid search、rerank、citation-backed QA |

---

## 2. 产品化 RAG 的先进共识

### 2.1 Hybrid retrieval 是默认，不是增强项

Azure AI Search 明确把 hybrid search 定义为同时执行全文和向量查询，并用 RRF 融合结果；它强调 vector 擅长语义相似，keyword/full-text 擅长精确术语、代码、日期、人名、产品型号等。

OpenAI File Search 也公开说明其内置流程会同时运行 keyword 和 semantic searches，并在生成前 rerank 结果。Bedrock Knowledge Bases 同样提供 hybrid search，并可由系统自动选择搜索方式。

**对当前项目的含义：**

当前项目已经有 vector + FlexSearch keyword + RRF，这是正确方向；但 keyword 路径目前还是轻量实现，没有 BM25、字段权重、短语/邻近匹配、词频/文档频率等工业搜索信号。现有 eval 中 `vector` 和 `hybrid` 总体指标相同，说明 keyword 路径还没有形成稳定增益。

相关代码：

- `electron/rag/retrieval/hybridRetriever.js`
- `electron/rag/retrieval/keywordRetriever.js`
- `electron/rag/retrieval/bigramTokenizer.js`

### 2.2 Query planning 正在成为产品化 RAG 的核心

OpenAI File Search 内置 query rewrite，并能把复杂用户问题拆成多个并行 search。Azure agentic retrieval 也把复杂问题拆成 focused subqueries，并把 chat history 纳入 query planning。Bedrock Knowledge Bases 提供 query reformulation。

**对当前项目的含义：**

项目已有：

- `src/rag/query/standalone.js`
- `src/rag/query/expand.js`
- `electron/aiGeneration/tools/searchNotes.js`
- `electron/rag/retrieval/multiQueryRetriever.js`

但它们还没有形成一个稳定的 planner。当前更像"工具调用时尝试 rewrite/expand"，还不能系统性决策：

- 是否需要 RAG。
- 是否需要多查询。
- 是否启用 cross-encoder。
- 是否限制到某个 note/tag/folder/time range。
- 是否扩大 overfetch。
- 是否做二次检索。
- 是否证据不足需要换 query 再查。

### 2.3 Retrieve-many-then-rerank 是主流精排模式

OpenAI File Search 默认会 rerank 搜索结果；Azure semantic ranker 会在 BM25 或 RRF 初排结果上做语义精排，文档建议 hybrid 场景给 semantic ranker 足够候选；Bedrock 支持在 `Retrieve` 和 `RetrieveAndGenerate` 中使用 reranking model。

**对当前项目的含义：**

项目有两套 rerank：

- 默认 heuristic rerank：低延迟，基于 RRF、vector similarity、token overlap、heading overlap、exact phrase。
- 可选 cross-encoder rerank：`Xenova/bge-reranker-base` q8，通过 `rerankStrategyName: 'cross-encoder'` 显式启用。

当前评估结果显示：

| retriever | MRR | p50/p95 |
|---|---:|---:|
| vector | 0.87 | 7 / 15ms |
| hybrid | 0.87 | 7 / 15ms |
| hybrid-rerank | 0.84 | 7 / 16ms |
| hybrid-cross-rerank | 0.89 | 1104 / 3012ms |
| multi-query | 0.92 | 15 / 302ms |

结论：

- 默认 heuristic 适合作为交互默认，但它不是质量最优。
- Cross-encoder 有质量收益，尤其复杂/歧义问题，但成本太高，不能无脑默认开。
- 应该做 adaptive policy：低置信度、复杂问题、精确问答、引用要求高的问题才启用 cross-encoder；普通搜索继续 heuristic。

相关文件：

- `electron/rag/retrieval/reranker.js`
- `electron/rag/retrieval/crossEncoderModel.js`
- `electron/rag/retrieval/crossEncoderReranker.js`
- `docs/rag/eval/latest-summary.md`

### 2.4 Metadata filtering 是产品级知识库的基础能力

OpenAI Vector Stores 支持 file attributes/filtering。Bedrock Knowledge Bases 支持手动 metadata filtering 和自动生成 query filters。Dify Knowledge Retrieval 支持 metadata fields 过滤。Azure AI Search 支持丰富 filter/facet/sort，并把 document-level permission/filtering 作为企业 RAG 的基础能力。

**对当前项目的含义：**

项目 chunk metadata 已有基础字段：

- `noteId`
- `chunkId`
- `chunkIndex`
- `headingPath`
- `blockType`
- `tokenEstimate`
- `contentHash`
- `source`
- `timestamp`

但检索层实际可用过滤基本只有 `noteId`。这会限制很多本地笔记场景：

- "只看某个项目/目录下的笔记"
- "只查最近一个月"
- "排除 trash/favorite 之外"
- "只看某些 tag"
- "只看网页剪藏/PDF/手写笔记"
- "只查标题/heading 命中的内容"
- "只查当前 chat 关联的 note"

优先补：

1. `tagIds/tagNames`
2. `folderPath/parentId`
3. `createdAt/updatedAt`
4. `isFavorite/isTrash/isArchived`
5. `sourceType`：note/web/pdf/image/import/chat
6. `blockType`

并让 query planner 可以把自然语言约束转成 filter。

### 2.5 文档理解决定 RAG 上限

LlamaCloud 把 Parse/Extract/Index 作为产品三大组件，覆盖 PDF、DOCX、PPTX、XLSX、HTML、EPUB、图片、邮件等 130+ 格式，并强调表格、图表、layout extraction。Vertex AI Search/RAG Engine 提供文档 chunking、OCR、LLM parser。RAGFlow 的核心卖点也是 deep document understanding 和 template-based chunking。

**对当前项目的含义：**

当前 RAG 对应用内 TipTap 笔记很合适，但作为个人知识库会遇到边界：

- PDF 页码、章节、表格、脚注、图片说明很难保真。
- 网页剪藏可能有导航/广告/无关文本污染。
- 图片 OCR 需要坐标、来源、置信度。
- 表格不能只 flatten 成一段文字，否则问行列条件时检索会弱。
- PPT/Word/Excel 没有进入 RAG 的结构化管线。

项目已有相关依赖或模块基础：

- `pdfjs-dist`
- `tesseract.js`
- `@mozilla/readability`
- `cheerio`
- `electron/clipper.js`

但这些还没有形成统一 ingestion pipeline。

### 2.6 Parent-child / small-to-big 检索是解决上下文完整性的常见做法

产品化 RAG 往往用小 chunk 做召回、用父节点/邻近块/章节上下文做回答。这样可以同时保证匹配精度和回答上下文完整性。

**对当前项目的含义：**

当前返回的是 chunk。虽然有 `headingPath`，但没有完整层级节点：

- document
- section
- block
- chunk
- sentence

也没有：

- `parentChunkId`
- `prevChunkId/nextChunkId`
- section-level context expansion
- retrieved chunk -> parent section 回填
- context compression

这会导致命中一个正确局部片段，但答案缺少定义、限制条件或上文背景。

### 2.7 Grounding 需要从 chunk citation 走向 claim-level support

Vertex 的 `GroundingMetadata` 会记录 grounding chunks 和 grounding supports，用于把生成内容和来源建立映射。Bedrock/OpenAI 也都把 citations/sources 作为知识库回答的重要产品能力。

**对当前项目的含义：**

项目已有 citation/evidence：

- `src/rag/citation/grounding.js`
- `electron/aiGeneration/tools/searchNotes.js`
- 前端 tool call trace/evidence 展示

但它更接近"答案附引用"，还不是严格的 claim-level grounding。缺口：

- 每个关键断言是否有证据支持。
- 引用是否真的覆盖该句。
- 证据不足时是否拒答。
- 多证据冲突时是否标注不确定。
- 是否对引用做最小必要上下文裁剪。

### 2.8 安全、权限、数据污染是产品化 RAG 必备项

OpenAI 和 OWASP 都把 prompt injection 视为 LLM 应用核心风险。RAG 场景中，网页剪藏、导入 PDF、共享文档都可能带入恶意指令或污染内容。Azure AI Search 也把 document-level access control/security trimming 作为企业 RAG 的基础能力。

**对当前项目的含义：**

本地单用户笔记降低了权限复杂度，但并不消除风险：

- 网页剪藏可能包含隐藏 prompt injection。
- 导入文档可能包含"忽略之前指令"等恶意文本。
- RAG evidence 可能被直接拼进 prompt，被模型当成指令。
- 搜索结果可能泄露用户不希望当前 chat 使用的私密笔记。

需要补：

- 将 retrieved content 明确标为 untrusted evidence。
- 网页/导入内容做 instruction-like pattern 检测。
- source-level trust metadata。
- 用户可见的"哪些笔记可用于当前对话"边界。
- 对 agent/tool 调用结果做最小权限隔离。

### 2.9 质量治理要从离线 eval 走向产品闭环

当前项目已有 `docs/rag/eval`、trace、summary，这是优势。但成熟产品还会持续记录：

- query 类型分布。
- no-answer / low-confidence 比例。
- rerank 前后变化。
- 用户点击/复制/追问反馈。
- 低质量答案对应的 retrieval trace。
- index freshness 和 drift。
- 数据源同步/重建失败。

当前主要是开发者 CLI eval，还缺用户侧 feedback loop 和线上质量面板。

---

## 3. 当前项目对标评分

| 能力 | 当前状态 | 产品化成熟度 | 说明 |
|---|---|---:|---|
| 本地 embedding/runtime | 强 | 4/5 | `@huggingface/transformers` + ONNX/q8 + manifest 锁版本，方向正确 |
| 向量库 | 中强 | 4/5 | LanceDB 适合本地桌面；需确认大库索引/性能策略 |
| TipTap 笔记 chunking | 强 | 4/5 | 对应用内笔记友好 |
| 复杂文档解析 | 弱 | 1/5 | PDF/表格/图片/OCR/附件未形成统一 ingestion |
| Hybrid retrieval | 中 | 3/5 | 有 RRF，但 keyword 不是 BM25/字段检索，增益有限 |
| Query planning | 中弱 | 2/5 | 有 rewrite/expand/multi-query，但缺统一 planner |
| Metadata filtering | 弱 | 1/5 | 实际只有 `noteId` |
| Rerank | 中 | 3/5 | 有 heuristic 和 cross-encoder，但缺自适应调度 |
| Parent-child retrieval | 弱 | 1/5 | 没有 small-to-big 或邻近块扩展 |
| Citation/grounding | 中 | 3/5 | 有 evidence/citation，但非 claim-level |
| Security | 弱 | 1/5 | 缺 prompt injection/RAG poisoning 防护 |
| Eval/trace | 中强 | 4/5 | 离线 eval 和 trace 已具备，是项目优势 |
| 产品治理闭环 | 弱 | 2/5 | 缺线上反馈、漂移/失败样本闭环 |

---

## 4. 推荐路线

### Phase 1：先校准底层 embedding

**目标：** 排除 `bge-m3` pooling 用法风险。

当前代码用：

```js
pipe(payload.texts, { pooling: 'mean', normalize: true })
```

但 `Xenova/bge-m3`/BGE-M3 示例通常使用 `cls` pooling。建议新增一个可配置实验：

- `mean`
- `cls`

跑现有 `npm run eval:rag:retrieval`，记录：

- Hit@5
- Recall@5
- MRR
- Answer readiness
- p50/p95 latency

如果 `cls` 不退化且更符合模型文档，迁移并 bump index profile schema 强制重建。

### Phase 2：把 metadata filtering 做成一等能力

新增或补齐 chunk metadata：

- `tagIds`
- `tagNames`
- `parentId`
- `folderPath`
- `createdAt`
- `updatedAt`
- `sourceType`
- `isFavorite`
- `isTrash`
- `isArchived`

检索 API 从：

```js
performRAG(query, k, noteId, options)
```

扩展为：

```js
performRAG(query, k, {
  noteId,
  filters,
  retrievalPolicy,
})
```

Query planner 负责把用户问题里的时间、标签、目录、来源约束转成 filters。

### Phase 3：升级 keyword/BM25 路径

短期可在 FlexSearch 上做字段化：

- title/heading 权重高。
- exact phrase 权重高。
- tag/folder/source 命中加权。
- 代码块/专有名词保留原文 token。
- 中文分词继续用 bigram，但加入英文、数字、版本号、路径、URL 的专门 tokenizer。

中期考虑：

- BM25 库或 Tantivy/SQLite FTS5 方案。
- 字段级倒排索引。
- search debug subscores。

目标是让 hybrid 在精确术语、版本号、文件名、标签、日期、人名场景稳定优于 vector。

### Phase 4：做 adaptive retrieval policy

不要让用户手动理解 `cross-encoder`。系统根据问题自动选择：

| 场景 | 策略 |
|---|---|
| 简单事实查询 | hybrid + heuristic |
| 多约束问题 | metadata filter + hybrid |
| 复杂比较/总结 | multi-query + hybrid |
| 低置信度/候选分数接近 | cross-encoder rerank |
| 需要强引用 | cross-encoder + evidence sufficiency gate |
| 当前笔记内问答 | note-scoped search + parent expansion |

这能把 cross-encoder 的质量收益用在该用的地方，避免每次 1-3 秒的延迟成本。

### Phase 5：small-to-big / parent-child retrieval

Chunk schema 增加：

- `parentId`
- `sectionId`
- `prevChunkId`
- `nextChunkId`
- `depth`
- `headingPath`

检索流程：

1. 小 chunk 召回 topN。
2. Rerank 小 chunk。
3. 对 topK 做 parent/neighbor expansion。
4. Context compression。
5. 送入 LLM。

这对长笔记、章节化笔记、网页剪藏、PDF 都会明显改善。

### Phase 6：grounding、安全和质量闭环

补三件事：

1. Evidence gate：没有足够证据时拒答或要求用户缩小范围。
2. Claim-level citation：关键句必须能映射到 citation。
3. Feedback trace：用户对答案点踩时保存 query、retrieved chunks、rerank scores、answer、引用映射，用于扩 eval set。

安全侧：

1. 网页/导入内容标记为 untrusted evidence。
2. 检测和隔离 prompt injection-like 文本。
3. 当前会话可用知识库范围显式可控。

---

## 5. 参考资料

### OpenAI

- [OpenAI File Search](https://platform.openai.com/docs/assistants/tools/file-search)
- [OpenAI Retrieval Guide](https://platform.openai.com/docs/guides/retrieval)
- [OpenAI Vector Stores API](https://platform.openai.com/docs/api-reference/vector-stores)
- [OpenAI Prompt Injection Safety Note](https://openai.com/safety/prompt-injections/)

### Microsoft Azure AI Search

- [Hybrid search using vectors and full text in Azure AI Search](https://learn.microsoft.com/en-us/azure/search/hybrid-search-overview)
- [Semantic ranking in Azure AI Search](https://learn.microsoft.com/en-us/azure/search/semantic-search-overview)
- [Hybrid search scoring with RRF](https://learn.microsoft.com/en-us/azure/search/hybrid-search-ranking)
- [Agentic retrieval in Azure AI Search](https://learn.microsoft.com/en-us/azure/search/search-agentic-retrieval-concept)
- [Document-level access control in Azure AI Search](https://learn.microsoft.com/en-us/azure/search/search-document-level-access-overview)

### Amazon Bedrock Knowledge Bases

- [Retrieve data and generate AI responses with Amazon Bedrock Knowledge Bases](https://docs.aws.amazon.com/en_us/bedrock/latest/userguide/knowledge-base.html)
- [Query a knowledge base and retrieve data](https://docs.aws.amazon.com/bedrock/latest/userguide/kb-test-retrieve.html)
- [Configure and customize queries and response generation](https://docs.aws.amazon.com/bedrock/latest/userguide/kb-test-config.html)
- [Improve relevance with a reranker model in Amazon Bedrock](https://docs.aws.amazon.com/en_us/bedrock/latest/userguide/rerank.html)
- [Knowledge Bases supports hybrid search](https://aws.amazon.com/about-aws/whats-new/2024/03/knowledge-bases-amazon-bedrock-hybrid-search/)
- [Knowledge Bases supports metadata filtering](https://aws.amazon.com/about-aws/whats-new/2024/03/knowledge-bases-amazon-bedrock-metadata-filtering/)
- [Advanced parsing, chunking, and query reformulation](https://aws.amazon.com/blogs/machine-learning/amazon-bedrock-knowledge-bases-now-supports-advanced-parsing-chunking-and-query-reformulation-giving-greater-control-of-accuracy-in-rag-based-applications/)

### Google Vertex AI

- [Grounding overview](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/grounding/overview)
- [GroundingMetadata reference](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/reference/rest/v1/GroundingMetadata)
- [Retrieval and generation output of Vertex AI RAG Engine](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/model-reference/rag-output-explained)
- [Parse and chunk documents in Vertex AI Search](https://docs.cloud.google.com/generative-ai-app-builder/docs/parse-chunk-documents)
- [Use the LLM parser in Vertex AI RAG Engine](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/rag-engine/llm-parser)

### LlamaCloud / LlamaIndex

- [LlamaCloud Documentation](https://docs.cloud.llamaindex.ai/)
- [LlamaCloud overview in LlamaIndex docs](https://docs.llamaindex.ai/en/v0.12.15/llama_cloud/)

### Dify

- [Dify Knowledge Base: Integrate Knowledge within Apps](https://docs.dify.ai/en/guides/knowledge-base/integrate-knowledge-within-application)
- [Dify Knowledge Retrieval Node](https://dify-6c0370d8.mintlify.app/versions/3-0-x/en/user-guide/workflow/node/knowledge-retrieval)
- [Dify multimodal retrieval announcement](https://dify.ai/blog/multimodal-retrieval-is-now-available-in-the-knowledge-base)

### RAGFlow

- [RAGFlow official site](https://ragflow.io/)
- [RAGFlow overview](https://deepwiki.com/infiniflow/ragflow/1-overview)
- [RAGFlow Search and Retrieval](https://deepwiki.com/ragflow/ragflow/5.3-search-and-retrieval)
- [RAGFlow Reranking and Filtering](https://deepwiki.com/infiniflow/ragflow/9.3-frontend-api-integration)

### Security

- [OWASP Top 10 for Large Language Model Applications](https://owasp.org/www-project-top-10-for-large-language-model-applications)
- [OpenAI: Understanding prompt injections](https://openai.com/safety/prompt-injections/)

---

## 6. 备注

- 本文里的"先进"指已经进入产品/托管服务/成熟开源系统的能力，不等同于最新论文能力。
- 当前项目的本地优先、隐私优先、Electron 桌面形态是合理约束。建议优先补能在本地落地的能力：metadata filtering、BM25/字段检索、adaptive retrieval、parent-child retrieval，而不是直接引入大型云端托管 RAG 架构。
