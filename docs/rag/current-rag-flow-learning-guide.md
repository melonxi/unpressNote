# 当前项目 RAG 流程学习文档

> 目标：用适合学习的顺序理解当前项目里的 RAG。先知道系统在解决什么问题，再理解数据怎样进入索引，问题怎样变成检索，证据怎样进入生成，最后知道如何维护、调试和评估。

## 1. 先建立整体心智模型

这个项目的 RAG 可以理解为两条主线：

```text
索引线：笔记内容 -> 结构化切块 -> embedding -> LanceDB rag_vectors 表

问答线：用户问题 -> query 改写/扩展 -> 混合检索 -> rerank -> 证据 -> LLM 生成带引用答案
```

两条线的核心区别是：

- 索引线发生在“把笔记加入知识库”或“重建 RAG 索引”时。
- 问答线发生在“文档聊天里使用 Agent / RAG 模式提问”时。

当前项目里还有 `noteVector` 和 `chatVector` 两套向量存储，它们主要服务相似笔记、相似聊天、聊天摘要关联；本文主线讲的是个人知识库问答用的 RAG 索引，也就是 `rag_vectors`。

## 2. 关键代码地图

先按这个顺序读代码，比较容易形成完整理解：

```text
用户入口
  src/components/SidebarSubcomponents/SidebarNoteList.vue
  src/components/AiAreaSubcomponents/AiBarSubcomponents/DocChatContent.vue
  src/components/SettingsComponents/StorageSettings.vue

Renderer 状态层
  src/store/noteStore.js
  src/store/ragStore.js
  src/store/docChatStore.js
  src/store/globalStore.js

Electron IPC 边界
  electron/preload.js
  electron/main.js

RAG 核心
  src/rag/chunking/tiptapChunker.js
  electron/RagVector.js
  electron/workers/vectorWorker.js          ← 名为 worker，实际是同步 processDocumentsInline
  electron/embedding/transformersEmbeddings.js
  electron/embedding/queryEmbeddingCache.js ← 新增（Group B LRU）
  electron/embedding/ragVectorIndex.js
  electron/embedding/indexProfile.js
  electron/rag/chunkCache.js

推理运行时（被 RAG 核心 / cross-encoder 共用）
  electron/inference/inferenceClient.js     ← 主进程客户端，微批 / 单例 / 失败重启
  electron/inference/inferenceWorker.js     ← worker_thread 入口
  electron/inference/inferenceProtocol.js
  electron/inference/modelManifest.js
  electron/inference/modelManager.js

检索算法
  electron/rag/retrieval/vectorRetriever.js
  electron/rag/retrieval/keywordRetriever.js
  electron/rag/retrieval/hybridRetriever.js
  electron/rag/retrieval/reranker.js
  electron/rag/retrieval/rerankStrategy.js
  electron/rag/retrieval/multiQueryRetriever.js
  electron/rag/retrieval/crossEncoderReranker.js
  electron/rag/retrieval/crossEncoderModel.js
  electron/rag/retrieval/contextExpander.js

生成与证据
  src/rag/query/standalone.js
  src/rag/query/expand.js
  src/rag/citation/grounding.js
  electron/aiGeneration/ipcHandlers.js
  electron/aiGeneration/tools/searchNotes.js
  electron/aiGeneration/agenticPrompt.js
```

## 3. RAG 的第一半：笔记如何进入知识库

### 3.1 用户入口

用户在笔记列表里操作：

- `加入知识库`
- `更新知识库`
- `从知识库移除`

入口在 `SidebarNoteList.vue`。它会调用 `noteStore.toggleKnowledgeBaseStatus()` 或 `ragStore.updateDocumentInVectorStore()`。

还有一个批量维护入口在 `StorageSettings.vue`：

- 刷新 RAG 状态
- 重建 RAG 向量索引
- 删除 RAG 向量索引

这套入口适合处理“模型换了、索引坏了、需要全量刷新”的场景。

### 3.2 初始化向量库

在真正写入或查询前，renderer 会通过 `globalStore.initializeVectorStores()` 初始化向量库。

它从 `settingsStore.currentEmbeddingProfile` 读取 embedding profile。当前 profile 固定走 `@huggingface/transformers` 本地推理；旧版本的 Ollama 字段（`interfaceType: 'ollama'` + `baseUrl`）由 `normalizeTransformersEmbeddingConfig()` 自动转写成 transformers，沿用相同的 `model` / `dtype`。settings UI 不暴露 provider 选择 — 这是个一选定就锁死的架构决策。

最后通过：

```text
window.electronAPI.initializeVectorStores(config)
```

进入主进程。

主进程 `electron/main.js` 里会同时初始化三套向量存储：

```text
ragVector.initialize()
noteVectorStore.initialize()
chatVectorStore.initialize()
```

RAG 主线只关注 `ragVector.initialize()`。

### 3.3 RAG 表和 embedding profile

`electron/RagVector.js` 初始化时做几件事：

1. 用 `createTransformersEmbeddings(embeddingConfig)` 创建 embedding adapter，主进程额外把 `revision` / `dtype` 从 `modelManifest.embed` 注入进去（让 cache key 带版本号、profile 校验有据可依）。
2. 连接 LanceDB 目录：

   ```text
   app userData/LanceDB/ragVectorStore
   ```

3. 通过一次 `embedQuery("测试文本")` 获取 embedding 维度。这次调用顺带触发 `inferenceClient.ensureReady()`，把模型下载 + worker 启动 + pipe 懒加载一气跑完。
4. 打开或创建 LanceDB 表 `rag_vectors`。schema 由 `createRagVectorSchema(embeddingDimension)` 生成（向量列 + 文本 + chunkid / noteid / headingpath / blocktype / tokenestimate / contenthash 等）。
5. 校验或写入 `index-profile.json`（与表同目录）。已有表必须通过 `ensureRagIndexProfile` 校验；profile 缺失则自动补一份并打 warning（适用于老用户的存量库）。
6. 根据表内已有 chunk 构建 keyword index（FlexSearch + bigram tokenizer）。

`electron/embedding/ragVectorIndex.js` 与 `electron/embedding/indexProfile.js` 共同负责 profile：

```text
schemaVersion        当前 3
embeddingProvider    transformers.js
embeddingModel       bge-m3
embeddingDim         1024（由首次 embedQuery 探测）
embeddingDtype       q8（从 manifest）
embeddingRevision    commit sha（从 manifest）
createdAt
updatedAt
migrationVerifiedOnce
```

这一步很重要：如果用户换了 embedding 模型、dtype 或 revision，旧向量和新 query 向量不在同一个向量空间里（即使维度相同），检索结果会失真。项目选择 **fail-fast**：`ensureRagIndexProfile` 对比 stored vs current，任一字段不匹配就抛错并提示用户删除目录重建。这就是为什么 Group A 升级 reranker（不动 embed）不会触发用户索引重建，而升级 embedding 模型一定会触发。

### 3.4 从 TipTap JSON 到 chunk

笔记正文存在 Dexie 的 `NotesDB.notes.content` 中，内容格式是 TipTap / ProseMirror JSON。

`ragStore.addDocumentToVectorStore(noteId)` 会：

1. 通过 `noteStore.getNoteContent(noteId)` 读取笔记内容。
2. 调用 `chunkTipTapDocument()`。
3. 把 chunk 转成 `{ pageContent, metadata }`。
4. 通过 IPC 发给主进程写入向量库。

`src/rag/chunking/tiptapChunker.js` 是索引质量的第一道关口。它不是粗暴按字符切，而是按文档结构切：

- heading 只更新当前标题路径，不直接入 chunk。
- paragraph、list、codeBlock、blockquote、table 会变成可索引单元（unit）。
- headingPath 会被渲染到 chunk 开头，让 chunk 脱离原文也有上下文。
- code 和 table 被视为原子块，不会随意切碎（`ATOMIC_BLOCK_TYPES = new Set(['code', 'table'])`）。
- 超长普通文本会按中英文标点、空格等分隔符切开，并保留 overlap。

#### unit 合并成 chunk 的逻辑

`collectUnits` 先遍历 TipTap 文档树，每个 paragraph/list/codeBlock/blockquote/table 生成一个 unit（带 blockType、headingPath、text）。之后 `splitOversizedUnits` 会对超过 maxTokens 的非原子 unit 做文本级拆分。

最终合 chunk 的逻辑（`chunkTipTapDocument` 主循环）：

```text
遍历 units：
  如果当前 chunk 非空 且 headingPath 变了 → flush 当前 chunk，开始新 chunk
  如果当前 chunk 非空 且 加入本 unit 后超过 maxTokens → flush 当前 chunk，开始新 chunk
  否则 → 把 unit 追加到当前 chunk

  chunk 的 blockType 取第一个 unit 的类型
  chunk 的 headingPath 取第一个 unit 的 headingPath
```

关键语义：**同一 headingPath 下的连续 unit 会合并成一个 chunk**，直到超限或遇到不同 headingPath 才切分。这意味着一个 chunk 可能包含多个 paragraph 和 list，只要它们属于同一个标题层级。

默认参数：

```text
maxTokens: 500
overlapTokens: 60
source: note
```

每个 chunk 的 metadata 包含：

```text
noteId
chunkId
chunkIndex
headingPath
blockType
tokenEstimate
contentHash
source
timestamp
```

`chunkId` 的精确格式为 `${noteId}:${chunkIndex.padStart(4, '0')}:${contentHash}`，例如 `abc123:0002:f3e1a9c0`。`contentHash` 是 `SHA256(text).slice(0, 8)`，这是后续增量缓存的关键。

### 3.5 写入 LanceDB

renderer 通过 `electron/preload.js` 暴露的方法进入主进程：

```text
addDocumentToVectorStore(docs)
addDocumentToVectorStoreCached(docs)
removeDocumentsFromVectorStore(noteId)
performRAG(query, k, noteId, options)
```

主进程 `electron/main.js` 把请求转给 `electron/RagVector.js`。

写入有两种路径：

```text
addDocuments(docs)
addDocumentsCached(docs)
```

普通加入知识库时走 `addDocuments()`。重建索引时走 `addDocumentsCached()`，它会：

1. 读取当前 noteId 已有的 rows。
2. 用 `contentHash` 区分已缓存 chunk 和变化 chunk。
3. 删除已经不存在的旧 chunk。
4. 只对变化 chunk 重新 embedding。

真正生成向量和写表发生在 `electron/workers/vectorWorker.js` 里的 `processDocumentsInline()`。文件名遗留自更早期的 Ollama 时代（那时是真的 worker_threads + HTTP /api/embed），现在是个**同步导出的纯函数**，在主进程里直接跑 — 这样可以复用 `RagVector.embeddings`（即推理 worker），避免一边在 RagVector 这层下载模型、一边又在另一个 worker 里重复初始化。

worker 的流程是：

```text
docs
  -> 按 32 条一批调用 embeddings.embedDocuments(batchTexts)
     ↑ embedDocuments 不走 LRU cache（索引重复少），直通 client.embed
     ↑ client.embed 走微批：本批 32 条同 tick 入队，5ms 窗口内合成 1 次 worker pipe
  -> 整理 LanceDB row（vector + 完整 metadata）
  -> table.add(records)
  -> 通过 onProgress 回调上报 { stage: 'embedding', progress } / { stage: 'done' }
```

LanceDB row 的主要列：

```text
vector                             Float32[embeddingDim]
text                               Utf8
noteid                             Utf8
source                             Utf8
timestamp                          Int64
chunkindex                         Int32
chunkid                             Utf8
headingpath                        List<Utf8>  ← 注意：不是逗号分隔的字符串，是 Arrow List
blocktype                          Utf8
tokenestimate                      Int32
contenthash                        Utf8
```

`headingpath` 在 LanceDB 中存储为 `apache-arrow` 的 `List<Utf8>`（即 `new arrow.List(new arrow.Field("item", new arrow.Utf8(), true))`），读取时需要兼容数组或字符串两种格式。`contextExpander` 的 `normalizeHeadingPath` 会处理 `null`、字符串、数组、可迭代对象等情况。

`SidebarNoteList.vue` 会监听 `vectorProcessingStatus`。当 worker 成功后，才把笔记的 `is_in_knowledge_base` 更新为 `true`。

## 4. RAG 的第二半：用户提问后发生什么

用户在文档聊天 `DocChatContent.vue` 里可以选择三种模式：

```text
Agent     AI 自己判断是否搜索笔记
RAG       每轮强制先检索，再生成
纯聊天    不查笔记，只用对话上下文
```

最终都会进入 `docChatStore.sendMessage(content, mode, isEdit, noteId)`。

### 4.1 no-rag：纯聊天

`no-rag` 是最简单的路径：

```text
history messages + user question
  -> streamChatCompletion()
  -> LLM 输出
```

它不会调用 RAG 检索，也不会生成 citations。

### 4.2 forced-rag：固定检索链路

`forced-rag` 是最容易学习和调试的主线，因为每一步都是明确执行的。

完整流程：

```text
用户问题
  -> standaloneQuery()
  -> expandQuery()
  -> ragStore.performRAG(expandedQueries, 5, noteId)
  -> toEvidenceList()
  -> buildGroundedMessages()
  -> streamChatCompletion()
  -> validateCitations()
  -> UI 展示答案、引用、证据来源
```

其中 `performRAG` 内部的完整链路：

```text
performRAG()
  -> retrieveHybridCandidates() 或 retrieveMultiQuery()
  -> context expansion（expandCandidates：取相邻 chunk 合并 + 去重叠 + token 预算）
  -> 返回 candidates
```

#### 第一步：多轮问题改写

`src/rag/query/standalone.js` 解决的是多轮对话里的指代问题。

例如用户先问：

```text
bge-m3 在项目里用来做什么？
```

下一轮又问：

```text
它和 e5 比有什么区别？
```

直接拿“它和 e5 比有什么区别”去检索，召回会不稳定。`standaloneQuery()` 会把它改写成更独立的问题，例如：

```text
bge-m3 和 e5 embedding 模型相比有什么区别？
```

它只影响检索 query，不改变用户原始问题。生成阶段仍使用用户原问题。

如果没有历史、问题为空、LLM 调用失败或返回空文本，它会 fallback 到原问题。

#### 第二步：multi-query 扩展

`src/rag/query/expand.js` 会给一个独立问题生成多个语义相同、表述不同的 query。

例如：

```text
如何提升本地知识库回答质量？
```

可能扩展成：

```text
如何提升本地知识库回答质量？
怎样提高个人知识库 RAG 的答案准确性？
本地笔记问答如何减少幻觉并提升检索质量？
```

这样做是为了覆盖“用户问法”和“笔记写法”不一致的问题。

短问题默认会跳过扩展，避免不必要的 LLM 调用。

#### 第三步：performRAG

`ragStore.performRAG()` 通过 IPC 调到主进程的 `ragVector.performRAG()`。

`electron/RagVector.js#performRAG()` 会判断 query 数量：

- 单 query：走 `retrieveHybridCandidates()`。
- 多 query：走 `retrieveMultiQuery()`。

默认 topK 是 5。

如果传入 `noteId`，检索会限制在某一篇知识库笔记内。UI 上的“检索范围”下拉框就是这个用途。

### 4.3 agentic：模型自决是否检索

`agentic` 是默认模式。它不会在 renderer 里先强制检索，而是把 `searchNotes` 工具挂到流式生成请求里，让模型决定是否调用。

调用路径：

```text
docChatStore.sendMessage(mode = agentic)
  -> streamChatCompletion(options.tools = ['searchNotes'])
  -> electron/aiGeneration/ipcHandlers.js
  -> buildSearchNotesTool()
  -> LLM 根据 agenticPrompt 判断是否调用工具
  -> 工具内部执行 standaloneQuery + expandQuery + ragVector.performRAG
  -> 工具返回 evidence + trace
  -> LLM 基于工具结果继续生成
```

`electron/aiGeneration/agenticPrompt.js` 规定了什么时候应该搜索笔记：

- 问到用户笔记里的事实、观点、决策、对比时，要调用 `searchNotes`。
- 完全无关的闲聊、通用知识、通用编程问题，不要调用。
- 不确定时倾向调用。
- 第一次证据不足时，可换 query 再检索，最多累计 3 次。

工具实现位于 `electron/aiGeneration/tools/searchNotes.js`。它内部也会做：

```text
standaloneQuery()
expandQuery()
ragVector.performRAG()
toEvidenceList()
返回 evidence / rewrittenQuery / expandedQueries / trace
```

agentic 模式的 UI 会展示 tool call 过程、证据数量、retrieval trace 和最终引用。

## 5. 检索算法如何工作

当前 runtime 默认不是纯向量检索，而是：

```text
hybrid retrieval + RRF + heuristic rerank + context expansion
```

多 query 时还会再加一层 query 之间的融合。

### 5.1 vector retrieval

`electron/rag/retrieval/vectorRetriever.js` 做纯语义检索：

```text
query
  -> embeddings.embedQuery(query)
  -> table.search(vector).distanceType('cosine').limit(k)
  -> rows 映射成 candidates
```

返回的 candidate 包含：

```text
rank
distance
displaySimilarity = 1 - distance
pageContent
metadata
```

优点是能找语义相近的内容。缺点是对精确术语、配置项、英文缩写、短 query 可能不稳定。

### 5.2 keyword retrieval

`electron/rag/retrieval/keywordRetriever.js` 用 FlexSearch 做关键词检索。

中文分词由 `bigramTokenizer.js` 处理：

- 英文、数字、下划线、短横线会变成小写 token。
- 中文连续字符会变成 bigram。

keyword retrieval 的价值是补足向量检索对精确词的弱点，例如：

```text
rag_vectors
bge-m3
contentHash
LanceDB
```

### 5.3 hybrid retrieval 和 RRF

`electron/rag/retrieval/hybridRetriever.js` 同时跑 vector 和 keyword：

```text
query
  -> vector top 20
  -> keyword top 20
  -> RRF 融合
  -> top 20 或 top 5
```

RRF 是 Reciprocal Rank Fusion。它只看候选在各路结果里的排名，不依赖不同检索器的原始分数是否可比。

当前配置：

```text
HYBRID_OVERFETCH = 20
HYBRID_RRF_C = 60
```

### 5.4 heuristic rerank

`electron/rag/retrieval/reranker.js` 在 RRF 融合之后，再做一次可解释的排序。

它综合这些信号：

```text
rrfScore
vectorSimilarity
tokenOverlap
headingOverlap
exactPhrase
```

默认权重：

```text
rrf: 100
vectorSimilarity: 1
tokenOverlap: 4
headingOverlap: 3
exactPhrase: 3
```

直觉是：RRF 决定基础相关性，query 词命中正文和标题会加分，完整 query 出现在正文里也会加分。

### 5.5 cross-encoder rerank

项目也实现了 cross-encoder rerank：

```text
electron/rag/retrieval/crossEncoderReranker.js
electron/rag/retrieval/crossEncoderModel.js
```

它通过同一个 `inferenceClient.rerank({ query, passages })` 接口走推理 worker，不走独立模型实例。当前模型是 `onnx-community/bge-reranker-base-ONNX`（q8 量化，约 279MB）。`crossEncoderModel.js` 里的 `DEFAULT_MODEL_ID` 就是这个。

模型的演进历史（理解这段对读 manifest 注释和旧 spec 很有用）：

1. 最早是 `Xenova/bge-reranker-base`。
2. 2026-05-28 Group A 升级到 `onnx-community/bge-reranker-v2-m3-ONNX`（q8，约 570MB），动机是多语言质量、与 bge-m3 同代分布对齐。
3. 之后**回退**到 `onnx-community/bge-reranker-base-ONNX`。回退原因是 v2-m3 q8 的实际代价不划算：模型体积约 2×、单次 / 批量 rerank 都慢约 2×，而且 `eval-rerank-batch-vs-single` 在 v2-m3 q8 下 `maxDiff ≈ 4.14e-1`（batch 与 single 结果偏差大，根因是 q8 量化精度）。回到 base ONNX 后体积和延迟都回落，仍保留 onnx-community 的 ONNX 导出（比最早的 Xenova 版本更规整）。

关于 reranker 升级 / 回退的两个稳定事实：

- 因为 `indexProfile` 只校验 embedding 字段、不含 rerank，所以**换 reranker 模型不会触发用户索引重建**（这是当初把 rerank 排除在 profile 之外的直接收益）。
- 模型目录由 `purgeStaleRepos([embed.repo, rerank.repo])` 按 manifest 白名单管理：换 manifest 后，不在白名单的旧 reranker 目录（如残留的 v2-m3）会在下次启动时被静默删除，新模型按需下载。

runtime 默认仍是 heuristic（速度优先 + 可解释）。cross-encoder 通过 `performRAG(query, k, noteId, { rerankStrategyName: 'cross-encoder' })` 显式启用 — 用 eval 验证一类问题确有质量收益时再切。

### 5.6 multi-query retrieval

`electron/rag/retrieval/multiQueryRetriever.js` 处理多个 query。

流程：

```text
queries[0..N]
  -> 每个 query 并行跑 hybrid top 20
  -> 对 N 路结果再做一次 RRF
  -> 用 queries[0] 做最终 rerank
  -> topK
```

这样能同时覆盖不同问法的召回结果，又把最终输出收敛到一组证据。

### 5.7 context expansion

`electron/rag/retrieval/contextExpander.js` 是检索后的一个独立阶段，在 rerank 之后、返回给前端之前执行。它解决的核心问题是：单个 chunk 可能信息不足，需要把同级标题下的相邻 chunk 也合并进来，给 LLM 提供更完整的上下文。

流程：

```text
对每个 candidate：
  1. 用 candidate 的 noteId 从 LanceDB 加载该笔记所有 rows
  2. 按 chunkIndex 排序
  3. 找到 hit 所在的 row
  4. 在同 headingPath 下，向前/向后各取 windowN 个邻居 chunk
  5. 邻居只取与 hit 相同 headingPath 的（不同标题下不加）
  6. 合并：去重叠（suffix-prefix overlap 去重）+ token 预算控制在 maxExpandedTokens
  7. 用合并后的文本替换 candidate 的 pageContent
  8. 在 metadata 中记录 expandedFrom、neighborChunkIds、expansionTruncated
```

默认参数：

```text
windowN              1（前后各取 1 个邻居）
maxExpandedTokens     1200
overlapTokens         60（去重叠时的最大重叠 token 估计）
MIN_OVERLAP_CHARS      24
```

关键细节：

- **同标题限制**：邻居 chunk 必须与 hit 属于同一个 headingPath。如果向前/向后遇到不同标题的 chunk，就在该方向停止扩展，不会跨标题。
- **去重叠**：相邻 chunk 可能在边界有重复文本（索引时 splitTextWithOverlap 产生的 overlap，或者同一个 chunk 内的多行也自然有重叠）。`dedupeOverlap` 用 suffix-prefix overlap 检测并去掉重复部分，最小重叠长度 MIN_OVERLAP_CHARS = 24 个字符。
- **token 预算**：合并后的文本不能超过 `maxExpandedTokens`（默认 1200）。如果超限，从 hit 向两侧交替添加邻居，超限则截断并标记 `expansionTruncated = true`。
- **heading 去重**：合并后的文本开头只保留一份 heading 前缀（`renderHeadingContext`），不会在每个 chunk 前重复。
- **替换而非新增**：expansion 不增加新的 candidate，只是修改已有 candidate 的 `pageContent` 和 `metadata`。
- **trace**：expansion 会返回 `expansionTrace`，包含每个 hit 的 `chunkId`、`neighborChunkIds`、`mergedTokenEstimate`、`truncated` 标记。

关闭方式：

```text
RAG_CONTEXT_EXPANSION_DISABLE=1
```

或在调用 `performRAG` 时传 `{ expandContext: false }`。

## 6. 推理运行时层

embedding 与 cross-encoder rerank 都不再依赖外部 Ollama 服务，而是用 `@huggingface/transformers@^4.2.0` 在一个独立 `worker_thread` 里加载本地 ONNX 模型直接推理。本节描述这一层的模块划分、模型分发、数据流与最近两次大改造（reranker 模型升级 + 调度层微批 / LRU）。

### 6.1 模块边界

```text
electron/inference/
  modelManifest.js     静态清单：embed = Xenova/bge-m3，rerank = onnx-community/bge-reranker-base-ONNX
  modelManager.js      首启按需下载 + SHA256 校验 + revision 锁 + purgeStaleRepos
  inferenceProtocol.js init / embed / rerank / warmup / shutdown 协议校验
  devicePreference.js  rerank device（仅 cpu）+ rerankMaxLength 的解析 / 校验纯函数
  inferenceWorker.js   worker_threads 入口；transformers.pipeline 懒加载与执行
  inferenceClient.js   main 进程客户端：spawn worker / 微批合并 / LRU / 失败重启 / shutdown

electron/embedding/
  transformersEmbeddings.js  createTransformersEmbeddings 工厂 + embedQuery LRU 装饰
  queryEmbeddingCache.js     纯函数 LRU 容器（Map insertion-order 驱逐）
  indexProfile.js / ragVectorIndex.js  写入 / 校验 LanceDB 表的 embedding profile
```

调用方（`RagVector` / `chatVector` / `noteVector` / `crossEncoderModel`）通过 `getInferenceClient()` 拿同一个单例，所有 embed 与 rerank 请求都流过这个 client。

### 6.2 模型清单与下载

`modelManifest.js` 是项目唯一的"哪一版模型在用"权威来源。每个模型条目包含：

```text
repo            HuggingFace repo（org/name）
revision        commit sha（不是 tag — 强锁定，规避上游静默更新）
dtype           q8 / fp16 等
files           需要下载的相对路径列表
  每条含 sha256（生效校验）与 bytes（用于进度上报）
totalBytes      用于 UI 进度条
```

当前清单：
- embed：`Xenova/bge-m3` revision `4de13258...0858`，q8（约 569MB onnx 模型 + 17MB tokenizer，totalBytes ≈ 587MB）
- rerank：`onnx-community/bge-reranker-base-ONNX` revision `f131ae72...ab95`，q8（约 279MB onnx 模型 + 17MB tokenizer，totalBytes ≈ 296MB）

`modelManager.ensureReady()` 流程：
1. 对清单中每个文件，先看 `userData/models/transformers/<org>/<repo>/<file>` 是否存在。
2. 文件存在则比较 SHA256；不一致视为 partial（断点续传从 `.partial` 文件继续）。
3. 缺失或 partial 文件从 `hf-mirror.com` 拉取（用户可配 mirror），`Range` 头实现断点续传，HTTP 失败重试最多 3 次。
4. 全部下完后整体在 manifest 校验通过才返回；中途失败抛 `MirrorUnreachableError`。

启动期还会调用 `purgeStaleRepos([embed.repo, rerank.repo])`：把 `userData/models/transformers/` 下不在白名单的 org/repo 目录整棵删掉。reranker 历次换模型（base → v2-m3 → base ONNX）时，不在当前白名单里的旧目录都是靠这条路径在首次启动时被无感清理。

> **历史背景**：模型路径之前还会拼 revision 子目录（`<repo>/<revision>/<file>`），但 `transformers` v4 的 `local_files_only` 只在 `<repo>/<file>` 找文件，导致索引时一边能下载一边加载不到本地权重。2026-05-28 修复（commit `4e5e411`）把 `modelDirFor` 简化为不带 revision 子目录；revision 仍参与 SHA256 校验。

### 6.3 worker 推理流程

`inferenceWorker.js` 是个常驻 `worker_thread`，对外只走 `parentPort` 消息：

```text
parentPort.on('message', msg => {
  validateRequest(msg)
  switch (msg.type) {
    init     → 设 transformers.env.localModelPath，记录 manifest，标记 initialized=true
    embed    → 懒加载 feature-extraction pipeline → pipe(texts, { pooling: 'mean', normalize: true })
    rerank   → 懒加载 AutoTokenizer + AutoModelForSequenceClassification → tokenize 后 forward
    warmup   → 主动触发懒加载（首问问答前预热）
    shutdown → 回 { bye: true } 后 process.exit(0)
  }
  parentPort.postMessage({ requestId, type: 'result' | 'error', payload })
})
```

关键细节：
- **懒加载**：embed pipe 和 rerank tokenizer/model 都在第一次对应类型请求时才 `from_pretrained`。这意味着首次 embed 与首次 rerank 各有一次 ~1 秒级的"冷启动"，之后稳定毫秒级。
- **embed 池化**：`pooling: 'mean' + normalize: true` 是 bge-m3 推荐用法 — 得到的 1024 维向量直接可比 cosine。
- **rerank tokenize**：对 N 个 passage，构造长度为 N 的 query 数组 + `text_pair: passages`，让 tokenizer 把 query / passage 两两配对编码。返回 logits 取每条第 0 维作为相关性分数。Group A Task 9 修复了一处历史 bug：之前传单个 query string + text_pair: array 在 v4 会抛错（commit `4e5e411`）。
- **rerank 截断长度**：tokenize 时会带上 `max_length: rerankMaxLength`（默认 256，由 `devicePreference.js` 解析）+ `truncation: true`，限制每条 query/passage 配对的最大 token 数，避免长 passage 拖慢 forward。`rerankMaxLength` 为 null 时不传 `max_length`（退回 tokenizer 默认）。
- **EP：当前只允许 CPU**：worker 从 init payload 读 `devicePreference`，归一化后作为 `device` 传给 `AutoModelForSequenceClassification.from_pretrained`。但 `devicePreference.js` 的 `VALID_RERANK_DEVICES` 只含 `'cpu'`——传 `coreml` / `coreml-auto` 会在 client、protocol、worker 三处都被拒。原因仍是 Group A Task 8 的结论：CoreML EP 在 M5 上对 bge q8 实测**慢 10×**（INT8 算子 op fallback 严重 + CPU↔ANE 内存拷贝吃光收益）。和旧版文档的区别是：**`devicePreference` / `rerankMaxLength` 现在是真正接线的字段，client 和 worker 都会读、会校验、会写进 init payload**，只是取值域被锁死在 CPU。这给将来开 DirectML / FP16 实验留了一个已经打通的开关，而不再是纯占位。

### 6.4 client → worker 数据流（含微批合并）

`inferenceClient.js` 是 main 进程对 worker 的代理。对外接口：

`createInferenceClient` 接受两个新选项：`devicePreference`（默认从 `resolveRerankDevicePreference()` 读 env）与 `rerankMaxLength`（默认从 `resolveRerankMaxLength()` 读 env，得 256）。两者在构造时就 normalize（非法值直接抛），随后随 init payload 发给 worker。

```text
ensureReady()      → 触发 modelManager.ensureReady + spawn worker + init
                     init payload 现在多带 { devicePreference, rerankMaxLength }
embed(texts)       → 微批入队（默认）或直通（DISABLE 时）
rerank({ query, passages }) → 直通 postRequest
shutdown()         → flush 在飞批 → 发 shutdown → terminate worker
getDiagnostics()   → 返回 { rerankDevice, rerankMaxLength, batch: { enabled, windowMs, maxSize, batches, callers, texts, pendingCallers } }
on('progress', cb) → 接 modelManager / worker 的进度事件
```

相关环境变量：
- `AIDOC_RERANK_DEVICE` / `INFERENCE_DEVICE_PREFERENCE` — rerank device，当前只接受 `cpu`。
- `AIDOC_RERANK_MAX_LENGTH` — 覆盖 rerank tokenize 的 `max_length`，必须正整数；不设则用默认 256。

**微批合并（Group B 主要改造）**：worker 是 FIFO 单消费者，并发的 `embed()` 调用如果各自直通就会变成串行 N 次单 text forward。`embed` 改造为：

```text
embed(texts):
  pendingBatch.push({ texts, resolve, reject })
  if 累计 texts 已达 MAX_BATCH_SIZE (32) → 立即 flushBatchNow
  else if batchTimer 未启动 → setTimeout(flushBatchNow, BATCH_WINDOW_MS=5)

flushBatchNow():
  allTexts = pendingBatch.flatMap(item => item.texts)
  postRequest('embed', { texts: allTexts }) → worker 一次 pipe
  回包按各调用方原 texts 长度切片：
    item.resolve({ vectors: payload.vectors.slice(start, start+length), dim, ms, batched: true })
```

效果：
- multiQueryRetriever 的 `Promise.all(queries.map(retrieveHybridCandidates))` 同 tick 发出 N 个 `embedQuery`，client 端聚合成 1 次 worker 消息。
- 关闭开关：`INFERENCE_BATCH_DISABLE=1` 走直通（eval 对照用）。
- Apple M5 实测 4-way concurrent 合批耗时 ~37ms，直通 ~40ms，speedup ~1.08×（ONNX CPU EP 对 small batch 的 forward pass 几乎线性于 token 总量；spec 设计的 ≥ 2.5× 是 GPU 假设下的乐观值。本期主要收益是逻辑上减少 worker 消息数和排队延迟，详见 `docs/superpowers/specs/2026-05-27-rag-inference-scheduling-design.md` 末尾备忘）。

**失败处理**：
- Worker 报错 → flushBatch 的 `postRequest(...).then(_, err)` 把同一 error 传给整批所有 slice 的 reject。
- Worker 异常 exit（非 shutdown）→ 监听器同时 reject `pending` Map 和 `pendingBatch`，并清掉 `batchTimer`；下一次调用触发自动重启（`MAX_RESTART=1`）。
- 主动 `shutdown()` → 先 flush 当前 pendingBatch（让 in-flight 走完），再发 shutdown 消息，再 terminate。

### 6.5 embedQuery LRU cache（Group B 第二个改造）

`createTransformersEmbeddings` 在工厂层装饰 `embedQuery`：

```text
embedQuery(text):
  key = `${config.revision}::${normalize(text)}`
  if cache 启用 and cache.get(key) → 返回 .slice() 拷贝（防御写）
  否则 await client.embed([text]) → cache.set(key, vector.slice())
```

设计点：
- **revision 写进 key**：模型升级（revision 变化）→ 旧 cache 自然不命中，不需要主动清理。
- **normalize**：`String(text).trim().replace(/\s+/g, ' ')` — trim + 多空白折叠；不折大小写（bge-m3 大小写敏感）。
- **容量 256**：约 1MB；笔记问答场景重复 query 集中在最近少量，Map 插入顺序驱逐最旧。
- **作用域只在 `embedQuery`**：`embedDocuments` 不走 cache（索引重建场景重复极少，加缓存增加复杂度与内存峰值，YAGNI）。
- **关闭开关**：`EMBED_QUERY_CACHE_DISABLE=1`。
- **观测**：`embeddings.getDiagnostics()` 返回 `{ cache: { hits, misses, evictions, size } }`。Apple M5 实测 cache hit 耗时 ~0ms — 这是 Group B 在 CPU EP 上最显著的可观测收益。

`createTransformersEmbeddings` 的几个调用方（`RagVector` / `chatVector` / `noteVector`）都传 `revision: modelManifest.embed.revision`，借 `normalizeTransformersEmbeddingConfig` 把 revision 字段固定在 config 里，cache key 自然带版本号。如果 caller 不传 revision（不应发生），key 前缀落回 `'unknown'`，行为仍正确只是失去版本隔离。

### 6.6 主进程 wiring

`electron/main.js` 在 `app.whenReady()` 中按这个顺序装配推理运行时：

```text
1. createModelManager({ userDataDir, manifest, mirror, fetch })
2. modelManager.purgeStaleRepos([manifest.embed.repo, manifest.rerank.repo])
   ↑ 异步触发不阻塞（结果只打日志；失败不影响启动）
3. createInferenceClient({ modelManager, spawnWorker, manifest })
4. setInferenceClientSingleton(inferenceClient)
   ↑ 所有 require('./inference/inferenceClient').getInferenceClient() 都拿到同一份
5. modelManager.on('progress', e => 转发到所有 BrowserWindow 的 'inference:progress')
   ↑ renderer 看下载进度
```

各路 `embedQuery` / `rerank` 调用都收敛到这个单例 client：
- `RagVector.embeddings.embedQuery(query)` → client.embed([text]) → 微批
- `crossEncoderModel.createCrossEncoderScoreFn().scoreFn({ query, passages })` → client.rerank(...) → 直通

`will-quit` 阶段统一 `inferenceClient.shutdown()`，确保 worker 清理。

## 7. 证据如何进入答案

检索返回的是：

```text
[
  [document, score],
  [document, score]
]
```

`src/rag/citation/grounding.js` 把它转换成 evidence：

```text
citationId
noteId
chunkId
chunkIndex
headingPath
headingLabel
blockType
contentHash
noteTitle
score
preview
content
```

然后 `buildGroundedMessages()` 构造给 LLM 的消息：

```text
system:
  你是个人知识库 RAG 助手
  只能基于编号证据回答
  关键结论后必须使用 [N] 引用
  证据不足时说“我不知道”

user:
  原始用户问题
```

注意这里的原则：

- 检索 query 可以被改写和扩展。
- 生成问题仍保留用户原文。
- LLM 看到的是编号证据。
- 答案生成后用 `validateCitations()` 解析 `[N]`，检查是否引用了不存在的证据编号。

UI 中 `DocChatContent.vue` 会展示：

- assistant 内容
- RAG / Agent 标签
- 引用列表
- 证据所属笔记和 heading
- score
- tool call trace
- 无效引用警告

## 8. 索引维护和生命周期

### 8.1 加入、更新、移除

单篇笔记的生命周期：

```text
加入知识库
  -> chunk
  -> embedding
  -> 写 rag_vectors
  -> worker success
  -> is_in_knowledge_base = true

更新知识库
  -> removeDocumentsFromVectorStore(noteId)
  -> addDocumentToVectorStore(noteId)

从知识库移除
  -> removeDocumentsFromVectorStore(noteId)
  -> is_in_knowledge_base = false
```

当前编辑笔记内容时，不会自动后台重建该笔记的 RAG chunk。用户需要手动“更新知识库”，或者在设置里重建 RAG 索引。

### 8.2 重建索引

`StorageSettings.vue` 的“重建 RAG 向量索引”调用：

```text
ragStore.rebuildRagIndex()
```

它会：

1. 读取所有 `is_in_knowledge_base && !is_trash` 的笔记。
2. 对每篇笔记重新 chunk。
3. 调用 `addDocumentToVectorStoreCached()`。
4. 统计 processed notes、indexed chunks、cached chunks、failed notes。

因为走 `contentHash` 缓存，没有变化的 chunk 不会重复 embedding。

### 8.3 删除索引

删除 RAG 索引会 drop `rag_vectors` 表并删除 profile。它不会删除原始笔记内容。

删除后，`globalStore.isVectorStoreInitialized` 会被置为 false，下次操作会重新初始化。

## 9. 评估和可观测性

项目里有一套 CLI 评估链路，按用途分两层：

**检索 / 答案质量评估**（黄金题集驱动）：

```text
scripts/rag-eval-retrieval.js    Hit@K / Recall@K / MRR / latency by category
scripts/rag-eval-agentic.js      Answer readiness / Point coverage / Citation correctness
docs/rag/eval/baseline-questions.json
docs/rag/eval/AUTHORING.md
```

策略可选：`vector` / `hybrid` / `hybrid-rerank` / `hybrid-cross-rerank` / `multi-query` / `multi-query-cross-rerank`。

**推理运行时性能 / 一致性评估**：

```text
scripts/eval-perf-baseline.js              latency 基线（含 Group B 微批 / cache hit 测段）
scripts/eval-rerank-batch-vs-single.js     rerank batch vs single 一致性 + speedup
scripts/eval-inference-helper.js           共用的 setupEvalInferenceClient（独立 worker，不污染主进程）
```

`eval-perf-baseline.js` 头部记录的阈值（reranker = `onnx-community/bge-reranker-base-ONNX` q8，CPU-only）：

```text
单条 query embed         < 50ms
32 条批量 embed          < 800ms
单次 rerank（query + 1）  < 50ms
批量 rerank（query + 20） < 400ms
cold start ready（已下载）< 3000ms
```

Apple M5 实测参考（embedding 与并发 / cache 数值来自 Group B 校准，仍有效）：

```text
cold start ready (已下载)    ~877ms
single embed                ~11ms
batch 32 embed              ~363ms
4-way concurrent embed (batch on)   ~37ms
4-way concurrent embed (batch off)  ~40ms
concurrent speedup                   ~1.08×（spec 期望 ≥ 2.5×，CPU EP 不可达）
repeated embedQuery (cache hit)      ~0ms（Group B 最显著的可观测收益）
```

> rerank 的具体毫秒数随模型回退而变化：base ONNX 体积约为 v2-m3 的一半，单次 / 批量 rerank 都比 v2-m3 时期的 ~12ms / ~229ms 明显更快。回退后建议重跑 `eval-perf-baseline.js` 与 `eval-rerank-batch-vs-single.js` 刷新数字。v2-m3 q8 时期 `eval-rerank-batch-vs-single` 的 `maxDiff ≈ 4.14e-1`（batch/single 偏差大）正是当初回退到 base 的原因之一，见 5.5 节。

常看的检索指标：

```text
Hit@K
Recall@K
MRR
latency
Answer readiness
Point coverage
```

运行时，`RagVector.lastRetrievalTrace` 会保存最近一次检索 trace。agentic 模式还会把 trace 传回 UI 展示。

trace 通常包括：

```text
retriever
query / queries
k
noteId
embedding provider/model/dim
timings
fusion
rerank
candidates
```

实时观测（运行中的进程）：

```text
inferenceClient.getDiagnostics()
  → { rerankDevice, rerankMaxLength, batch: { enabled, windowMs, maxSize, batches, callers, texts, pendingCallers } }

embeddings.getDiagnostics()
  → { cache: { hits, misses, evictions, size } }
```

两者都在 `eval-perf-baseline.js` 末尾打印 — 用来核对"微批是否真在工作"、"cache 是否在累积命中"。

学习检索质量时，不要只看最终答案。更应该先看：

1. query 是否被正确改写。
2. expanded queries 是否偏离原意。
3. topK 是否找到了正确 note。
4. topK 是否找到了正确 chunk。
5. rerank 是否把正确 chunk 排到前面。
6. LLM 是否正确使用证据并引用。

## 10. 一条完整 forced-rag 调用链

这条链路适合 debug：

```text
DocChatContent.vue
  handleSend()
    -> docChatStore.sendMessage(content, 'forced-rag', false, selectedNoteForRag)

docChatStore.js
  sendMessage()
    -> standaloneQuery()
    -> expandQuery()
    -> ragStore.performRAG(expansion.queries, 5, noteId)
    -> toEvidenceList()
    -> buildGroundedMessages()
    -> streamChatCompletion()
    -> validateCitations()

ragStore.js
  performRAG()
    -> window.electronAPI.performRAG()

preload.js / main.js
  ipcRenderer.invoke('performRAG')
    -> ipcMain.handle('performRAG')
    -> ragVector.performRAG()

RagVector.js
  performRAG()
    -> retrieveMultiQuery() 或 retrieveHybridCandidates()
    -> candidates -> [Document, distance][]

docChatStore.js
  assistantMessage.ragInfo = evidence
  assistantMessage.citations = evidence
  updateLastMessage()

DocChatContent.vue
  展示答案、引用、来源和 trace
```

## 11. 一条完整 agentic 调用链

这条链路适合理解“AI 自己决定要不要查笔记”：

```text
DocChatContent.vue
  handleSend()
    -> docChatStore.sendMessage(content, 'agentic', false, selectedNoteForRag)

docChatStore.js
  sendMessage()
    -> sendChatRequest(messagesForAI, options = { tools: ['searchNotes'], maxSteps: 4, noteId })

src/services/aiGeneration/ipcClient.js
  streamChatCompletion()
    -> window.electronAPI.aiGeneration.stream()

electron/aiGeneration/ipcHandlers.js
  aiGeneration:stream
    -> buildSearchNotesTool()
    -> messages 加 AGENTIC_SYSTEM_PROMPT
    -> streamChatCompletion({ tools: { searchNotes } })

LLM
  判断是否调用 searchNotes

searchNotes.js
  execute()
    -> standaloneQuery()
    -> expandQuery()
    -> ragVector.performRAG()
    -> toEvidenceList()
    -> 返回 evidence / trace

docChatStore.js hooks
  onToolCall()
  onToolResult()
    -> assistantMessage.toolCalls
    -> assistantMessage.citations
    -> assistantMessage.ragInfo
```

agentic 的优势是模型可以跳过不需要检索的问题，也可以在证据不足时多次换 query 搜索。代价是调试时要同时看模型决策、工具调用和检索质量。

## 12. 学习路线建议

如果你只是想理解这个项目的 RAG：

1. 先读本文第 1-4 节，建立两条主线。
2. 再读 `src/store/docChatStore.js` 的 `sendMessage()`，看三种模式怎么分流。
3. 然后读 `electron/RagVector.js#performRAG()`，看检索入口。
4. 最后读 `hybridRetriever.js` 和 `multiQueryRetriever.js`，理解当前检索策略。

如果你想调试“为什么搜不到”：

1. 确认笔记是否 `is_in_knowledge_base`。
2. 在设置里刷新 RAG 状态，看 `chunkCount` 是否大于 0。
3. 如果刚编辑过笔记，先手动“更新知识库”或重建索引。
4. 看 `assistantMessage.standaloneQuery` 是否把问题改坏。
5. 看 `assistantMessage.queryExpansion` 是否偏离原意。
6. 看 trace 的 candidates 是否包含目标 note / chunk。
7. 如果 candidates 正确但答案错，问题在 grounding / generation，不在 retrieval。

如果你想优化检索质量：

1. 先增加黄金题集，不要凭单个问题调参。
2. 用 eval 对比 vector、hybrid、rerank、multi-query。
3. 先看 by category，不要只看 overall。
4. 如果精确术语弱，检查 keyword / tokenizer。
5. 如果语义改写弱，检查 multi-query 和 rerank。
6. 如果多轮追问弱，检查 standalone rewrite。
7. 如果 topK 找对但答案不完整，检查 chunking 和 answer readiness。

如果你想理解或动推理运行时层（embed / rerank 延迟、cache 行为、模型下载）：

1. 先读本文第 6 节建立模块边界。
2. 然后读 `electron/inference/inferenceClient.js` — 看 `embed` 的微批入队 + `flushBatchNow` + worker exit 清理。
3. 然后读 `electron/inference/inferenceWorker.js` — 看 `handleEmbed` / `handleRerank` 怎么调 transformers.pipeline。
4. 然后读 `electron/inference/modelManager.js` — 看 SHA256 + revision + partial 断点 + purgeStaleRepos。
5. 用 `node scripts/eval-perf-baseline.js` 跑一遍，对照末尾 diagnostics 输出验证你的理解。
6. 调 batch / cache 行为：临时设 `INFERENCE_BATCH_DISABLE=1` 或 `EMBED_QUERY_CACHE_DISABLE=1` 跑 perf-baseline 看对照。

## 13. 常见误解

### 误解一：加入知识库就是把整篇笔记塞给模型

不是。加入知识库是把笔记切成 chunk，给每个 chunk 生成 embedding，存入 LanceDB。提问时只取 topK chunk 作为证据给模型。

### 误解二：RAG 等于向量检索

不是。当前项目的默认路径包含：

```text
query rewrite
multi-query expansion
vector retrieval
keyword retrieval
RRF fusion
rerank
citation grounding
LLM generation
citation validation
```

向量检索只是其中一环。

### 误解三：编辑笔记后索引会自动同步

当前不会。编辑器保存的是原始笔记内容，RAG 索引需要用户手动更新或在设置里重建。

### 误解四：Agent 模式一定会检索

不一定。Agent 模式让模型根据 system prompt 决定是否调用 `searchNotes`。如果需要每轮都检索，应使用 RAG 模式。

### 误解五：检索到了正确笔记就一定能回答好

不一定。还要看 topK chunk 是否覆盖答案要点、证据是否足够完整、生成 prompt 是否约束模型只基于证据回答。

## 14. 术语速查

| 术语 | 在本项目里的含义 |
|---|---|
| RAG | 先从个人笔记检索证据，再让 LLM 基于证据回答 |
| chunk | 从 TipTap 文档结构里切出的可索引文本片段 |
| headingPath | chunk 所属的标题层级，用来保留上下文 |
| contentHash | chunk 内容 hash，用于判断是否可复用缓存 |
| embedding | 由本地 `@huggingface/transformers` + bge-m3 q8 模型生成的 1024 维向量 |
| inferenceClient | main 进程对推理 worker 的代理，负责微批合并、失败重启、shutdown |
| inferenceWorker | 常驻 worker_thread，加载 bge-m3 / bge-reranker-base 模型并执行推理 |
| devicePreference | rerank 模型的 execution provider 偏好，当前取值域锁死在 `cpu`（CoreML 禁用）；env `AIDOC_RERANK_DEVICE` |
| rerankMaxLength | rerank tokenize 的 `max_length` 截断，默认 256；env `AIDOC_RERANK_MAX_LENGTH` |
| modelManifest | 锁死 repo/revision/SHA256 的静态清单，是"哪一版模型在用"的唯一权威 |
| 微批合并 | inferenceClient 把 5ms 窗口内并发的 embed 调用聚合成 1 次 worker pipe |
| LRU cache | embedQuery 进程级缓存，256 条 / revision-keyed，重复 query ~0ms 返回 |
| rag_vectors | LanceDB 中保存 RAG chunk 的表 |
| index-profile.json | 与 LanceDB 表同目录的 JSON，记录 schemaVersion / provider / model / dim / dtype / revision，启动时 fail-fast 校验 |
| vector retrieval | query embedding 后用 cosine 距离搜相似 chunk |
| keyword retrieval | 用 FlexSearch 和 bigram token 搜精确词 |
| RRF | 用排名融合多路检索结果的方法（Reciprocal Rank Fusion） |
| rerank | 对融合后的候选再排序；默认 heuristic，可显式切 cross-encoder |
| heuristic rerank | rrfScore + vectorSim + tokenOverlap + headingOverlap + exactPhrase 加权 |
| cross-encoder rerank | 走 inferenceClient.rerank，模型 onnx-community/bge-reranker-base-ONNX |
| context expansion | 检索后取同级标题下相邻 chunk 合并，补足单个 chunk 信息不足；默认 window ±1，最大 1200 tokens |
| standalone query | 把多轮追问改写成独立问题 |
| multi-query | 为同一问题生成多个改写 query，一起检索 |
| evidence | 检索结果转换后的带编号证据 |
| citation | 答案里的 `[1]`、`[2]` 这类证据引用 |
| trace | 一次检索的 query、耗时、候选、融合和排序记录 |

## 15. 最短总结

当前项目的 RAG 是一个本地优先的个人笔记问答系统：

```text
TipTap 笔记
  -> 结构化 chunk（tiptapChunker：按 heading / block 切，同 headingPath 连续 unit 合并，保留 overlap）
  -> 本地 transformers.js + bge-m3 q8 embedding（inferenceClient → worker_thread）
     ↑ 微批合并：5ms 窗口聚合并发 embed
     ↑ LRU cache：重复 query ~0ms
  -> LanceDB rag_vectors 表
  -> vector + keyword 混合检索
  -> RRF + heuristic rerank（可选 cross-encoder rerank：bge-reranker-base q8）
  -> context expansion（取同级标题下相邻 chunk 合并 + 去重叠 + token 预算）
  -> evidence + citation
  -> Vercel AI SDK 流式生成
```

学习时先抓住三件事：

1. **索引线**决定"系统知道什么"（chunking 质量 + embedding 一致性）。
2. **问答线**决定"系统怎样把知道的内容找出来并可信地说出来"（query 改写 + 混合检索 + rerank + 引用校验）。
3. **推理运行时层**决定"两者的延迟与吞吐上限"（单 worker FIFO + 微批 + LRU + manifest 锁定）。

