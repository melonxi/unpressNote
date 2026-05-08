# RAG 全链路面试讲解（2026-05-08）

> 给面试官的一份 10-20 分钟读完的项目 RAG 讲解。从问题到证据到答案再回到评估，每个决策点都说明 **是什么 → 为什么这么选 → 实测收益**。
> 锚定代码版本：main @ 9445c66。

---

## 0. 一句话定位

这是一个 **Electron + LanceDB + Ollama** 的本地优先（local-first）个人笔记 RAG。索引域是 TipTap JSON 笔记；不依赖云向量库；从索引、检索、rerank、生成、引用校验到评估全部自抽象、不套 framework。

**不是什么**：不是通用知识库 RAG（PDF/OCR/网页摄取没接），不是多用户协作平台。**是什么**：一个把 RAG 做深、做闭环、做可解释的工程项目。

---

## 1. 全链路一张图

```
                                    ┌──────────────────────────────────────────┐
   ┌────────────┐  TipTap JSON      │  IDX  │  Structured Chunker             │
   │  用户笔记   │ ─────────────►    │       │  ├─ heading/paragraph/list/      │
   │  TipTap    │                   │       │  │  code/table/blockquote 感知  │
   │  编辑器    │                   │       │  ├─ headingPath 注入 chunk 头    │
   └────────────┘                   │       │  ├─ CJK 标点感知分隔             │
                                    │       │  └─ code/table 原子不切          │
                                    │       │                                  │
                                    │       │  contentHash 增量去重            │
                                    │       │  Worker thread 不阻塞主进程      │
                                    │       │                                  │
                                    │       │  Ollama bge-m3 (1024d, 中英双语) │
                                    │       │  └─ index-profile.json 维度/模型 │
                                    │       │     fail-fast 校验               │
                                    │       │                                  │
                                    │       │  LanceDB 表 rag_vectors (cosine) │
                                    │       │  + FlexSearch + 自写 CJK bigram  │
                                    └───────┴──────────────────────────────────┘
                                            │
                                            ▼
   ┌─────────────────────────┐    ┌─────────────────────────────────────────┐
   │  用户问题 / 多轮对话    │ ─► │  RETRIEVAL                              │
   └─────────────────────────┘    │                                         │
                                  │  L0  standalone query 重写             │
                                  │      （消解多轮指代/省略，LLM call #1）│
                                  │                                         │
                                  │  L1  multi-query expansion             │
                                  │      （生成 N 个改写，LLM call #2）    │
                                  │                                         │
                                  │  L2  per-query hybrid                  │
                                  │      ┌─ vector (overfetch=20)         │
                                  │      └─ keyword (FlexSearch+bigram)   │
                                  │      → RRF (c=60) 一级融合            │
                                  │                                         │
                                  │  L3  multi-query 二级 RRF              │
                                  │                                         │
                                  │  L4  rerank（双层）                    │
                                  │      ├─ deterministic v1（启发式）    │
                                  │      └─ cross-encoder bge-reranker-v2 │
                                  │           (本地 ONNX via transformers) │
                                  │                                         │
                                  │  L5  retrieval trace 全字段记录        │
                                  └────────────────────┬────────────────────┘
                                                       │
                                                       ▼
                                  ┌───────────────────────────────────────┐
                                  │  GENERATION                           │
                                  │                                       │
                                  │  Vercel AI SDK + grounded prompt      │
                                  │  ├─ 编号 evidence + 强制 [N] 引用    │
                                  │  ├─ validateCitations 解析 + 校验    │
                                  │  └─ streaming + 可中断                │
                                  │                                       │
                                  │  Mode 三态：                          │
                                  │  🤖 agentic (默认)                   │
                                  │     └─ searchNotes tool +            │
                                  │        stopWhen: stepCountIs(4)      │
                                  │        多步 retry，模型自决           │
                                  │  📚 forced-rag (always-on)           │
                                  │  💬 no-rag (纯聊天)                  │
                                  └───────────────┬───────────────────────┘
                                                  │
                                                  ▼
                                          ┌────────────┐
                                          │  最终答案  │
                                          │  + [N]引用 │
                                          │  + trace   │
                                          │    可视化  │
                                          └────────────┘

                  ┌─────────────────────────────────────────┐
                  │  EVAL 闭环（CLI，不依赖 UI）           │
                  │                                         │
                  │  retrieval eval：22 题 × 6 retriever   │
                  │    hit@k / recall@k / MRR / latency    │
                  │    answerReadiness / pointCoverage     │
                  │    byCategory（A/B/C/D/E/F/G/H 8 类）  │
                  │                                         │
                  │  agentic eval：30 题 = 22 + 8 负样本   │
                  │    tool-call precision / recall        │
                  │    forced-rag vs agentic 对比          │
                  │                                         │
                  │  自动 markdown digest                   │
                  └─────────────────────────────────────────┘
```

---

## 2. 索引侧（Indexing）

### 2.1 数据源：TipTap JSON

**为什么挑 TipTap JSON 而不是 markdown 或 plain text**：TipTap 的 ProseMirror JSON **保留了文档结构**——heading 层级、list 嵌套、code block、table、blockquote。Markdown 解析后还要二次推断，TipTap 直接给到树形结构。

### 2.2 结构化 chunking

`src/rag/chunking/tiptapChunker.js`

**朴素 fixed-size chunking 的痛点**：500 token 一刀切，会把一段话从中间切开，把 heading 和它的正文撕开，把 code block 切碎。后果是单个 chunk 没有上下文，retriever 召回了"半句话"，LLM 拼不回原意。

**这里做的事**：
- **按结构边界切**：heading/paragraph/list item/code/table/blockquote 各自是天然边界
- **headingPath 注入 chunk 头**：每个 chunk 顶部带 `> 一级标题 / 二级标题 / 三级标题`，让单个 chunk 拿出来也能脱离上下文理解
- **code / table 原子不切**：code block 切碎之后无法编译，table 切碎之后语义错乱
- **CJK 标点感知分隔符**：中文 `。！？；` 是语义边界，不能用 ASCII 标点的逻辑去切
- **token 上限 500、overlap 60**：经验值；既保证单 chunk 信息密度，也让相邻 chunk 有足够语义重叠

**为什么不用 LangChain 的 RecursiveCharacterTextSplitter**：那是面向通用文本的；对结构化富文档（heading+code+table 混排）粒度不够。自写的成本不高，可控性强。

### 2.3 Embedding：bge-m3 via Ollama

`electron/embedding/ollamaEmbeddings.js`

**为什么 bge-m3**：
- 多语言（中英都强）
- 1024 维（密度合理，不像 small 模型 384 维丢信息）
- 默认对称（query 和 passage 用同一个模型，无 query/passage prefix 区分），简化部署

**为什么 Ollama**：
- 本地运行，不走云 API（local-first 原则）
- 与生成侧的 chat 模型共用同一基础设施（如果用户也用 Ollama 跑 chat）
- 启动时一次 `embedQuery("测试文本")` 自动探测维度

**为什么不用 OpenAI text-embedding-3-large**：那是 3072 维、要 API 费、需要联网。在"个人笔记"场景下不需要这种成本。

### 2.4 增量索引：contentHash + Worker thread

`electron/rag/chunkCache.js`、`electron/workers/vectorWorker.js`

**痛点**：用户改了一个字，整篇笔记重新 chunk + 重新 embed，浪费算力。
**解决**：每个 chunk 算 contentHash → 与已存的对比 → 只对变化的 chunk 调 embedding。

**Worker thread**：embedding + LanceDB 写入是 CPU + IO 密集，放在主进程会卡 UI。挪到 Worker 里。

### 2.5 Index profile sidecar：fail-fast

`electron/embedding/ragVectorIndex.js`

**痛点**：用户换了 embedding 模型（比如从 bge-m3 换成 e5），旧索引向量空间和新 query 空间不一致，搜出来全是噪声但不会报错。
**解决**：在 LanceDB 目录旁写 `index-profile.json` 存 `{ provider, model, dimension, baseUrl }`；启动时 compare，不一致就 fail-fast 提示用户重建。

**前端 UI**：`索引管理` 面板支持状态查看 / 删除 / 重建 / 进度——把"换了模型要重建"做成可控操作而不是隐性 bug。

---

## 3. 检索侧（Retrieval）—— 重头戏

### 3.1 朴素方案：纯 vector + cosine

`electron/rag/retrieval/vectorRetriever.js`

**做什么**：query embed → LanceDB cosine 距离 top-K。

**问题**：
- 中文实体名（"LanceDB"、"bge-m3"）embedding 不稳定，可能召不回
- query 和文档用词不一致时（"快排"召不回"quick sort"），单 query 嵌入只覆盖一种表述
- 短查询的语义不足以区分相关与不相关

### 3.2 加 keyword：FlexSearch + 自写 CJK bigram

`electron/rag/retrieval/keywordRetriever.js`、`bigramTokenizer.js`

**为什么需要 keyword**：实体名、配置项、API 名字这些"应该精确匹配"的查询，向量召回容易漂。

**为什么自写 bigram tokenizer 而不是用 jieba**：
- jieba 词典几十 MB，打包负担
- bigram 是字符级 n-gram（"LanceDB" → `La`/`an`/`nc`/...），不需要词典
- 中文场景下 bigram 在短查询性能足够好，且对 OOV 词（项目自创术语）零退化

**FlexSearch**：JS 端轻量全文索引，比 SQLite FTS5 简单，比 Lunr 更新更快。

### 3.3 Hybrid：RRF 融合

`electron/rag/retrieval/hybridRetriever.js`

**为什么 RRF（Reciprocal Rank Fusion）**：
- 融合 vector 和 keyword 时，两边的 score 分布完全不同（cosine 距离 vs FlexSearch 命中分数），加权和需要费力归一化
- RRF 只用 rank：`score = Σ 1/(c + rank_i)`，对 score 分布不敏感
- 经典论文（Cormack 2009）建议 c=60；当前直接用经验值

**配置**：
- `overfetch=20`（每路召回 20 个再融合，留出 rerank 空间）
- `c=60`
- `finalK=5`（默认 LLM 上下文 5 条）

### 3.4 Rerank 第一层：deterministic v1（启发式）

`electron/rag/retrieval/reranker.js`

**为什么需要 rerank**：RRF 是无 query-aware 的纯排序融合，没法捕捉"哪条 chunk 真正回答了 query"。

**公式**：
```
score = rrf×100 + vectorSim + tokenOverlap×4 + headingOverlap×3 + exactPhrase×3
```
- RRF 是基础排名信号
- vectorSim 让向量相似度参与
- tokenOverlap：query 词在 chunk 中出现的比例
- headingOverlap：query 词命中 headingPath 时加权
- exactPhrase：query 整段在 chunk 出现时加最大权重

**为什么是启发式而不是模型**：第一版打底，无外部依赖，可解释，<1ms。在 22 题 baseline 上跟纯 hybrid 持平（说明 baseline 题集够简单）。

### 3.5 Rerank 第二层：cross-encoder（bge-reranker-v2-m3 / 本地 ONNX）

`electron/rag/retrieval/crossEncoderReranker.js`、`crossEncoderModel.js`

**为什么 cross-encoder 比 bi-encoder（embedding）强**：
- bi-encoder：query 和 chunk 各自过一次 encoder，最后算余弦。计算便宜但表达能力有限。
- cross-encoder：query 和 chunk **拼起来一起过一次模型**，每个 token 之间互相 attention。表达能力强，但 1 query × N chunks 要算 N 次。

**为什么 bge-reranker-v2-m3**：开源、中英双语、专门为 reranking 训练。

**为什么本地 ONNX 而不是 cohere/voyage 云 API**：
- 无 API 费
- 无联网依赖（local-first）
- 用 `@xenova/transformers` 跑 ONNX，模型 ~250MB 一次下载

**实测 winner**（详见 §6）：在 F 类（概念改写）题上 **MRR 0.23 → 0.75（Δ +0.52）**。这是整个项目里单点收益最大的优化。

### 3.6 Multi-query expansion

`src/rag/query/expand.js`、`electron/rag/retrieval/multiQueryRetriever.js`

**痛点**：
- 长问题（"bge-m3 在中英文混合场景相对 e5 的优势是什么，还有什么场景不如 e5？"）embedding 后语义被平均掉
- 术语错位（"如何让本地知识库回答更准" vs 笔记里写"提升 RAG 精度"）单 query 召不回

**做法**：
1. LLM 把原 query 改写成 N 个语义等价但表述不同的 query（用同义词、调整语序）
2. 每个 query 各自跑 hybrid retrieval，得到 N 个 top-20
3. 对 N 个结果做**二级 RRF 融合**
4. 进 rerank

**实测**（§6）：在 E∪F 类（长问题/概念改写）题上 **MRR 0.70 → 0.81（Δ +0.11）**；总榜 winner，22 题 hit@5=1.0、MRR=0.92、PointCov=0.81、p95=302ms。

### 3.7 多轮 standalone query 重写

`src/rag/query/standalone.js`

**痛点**：用户连续问"它的输出维度是多少？" "那这些字段是怎么保证一致性的？"，第二句单独嵌入啥也召不回。

**做法**：在检索前用 LLM 把当前轮的问题结合最近 k 轮历史**改写成一个自包含的独立问题**。比如：
- history: "RAG 用什么 embedding？" → "用 bge-m3"
- 当前轮: "**它**的输出维度是多少？"
- 改写后: "**bge-m3** 的输出维度是多少？"

**为什么不直接把历史拼进 query embed**：embedding 模型不擅长长上下文，前后语义会冲淡。改写比拼接更精准。

**Silent fallback**：改写 LLM 失败就用原 query 兜底，不让多轮路径变成单点故障。

**实测**（§6）：G 类（多轮指代）题 **MRR 0.67 → 0.83（Δ +0.17）**。

### 3.8 Retrieval trace 全字段

`hybridRetriever.js#composeHybridTrace`、`multiQueryRetriever.js`

每次检索都生成结构化 trace：

```js
{
  traceId, retriever: 'multi-query',
  queries: [...],
  perQueryTraces: [{ query, embedMs, vectorSearchMs, keywordSearchMs, fuseMs, totalMs, candidates }],
  fusion: { numQueries, fusedUniqueCount, rrfC: 60, overfetch: 20, finalK: 5 },
  rerank: { inputCount, outputCount, rerankMs },
  timings: { totalMs, perQueryMaxMs, fuseMs, rerankMs },
}
```

**为什么花力气写 trace**：
- 评估时看 byCategory delta 不够，要看具体某题为什么排第 3 不是第 1
- 前端可视化让现场 demo 可解释（§5.4）
- 日后接 Langfuse / 自建 tracing 直接有数据

---

## 4. 生成侧（Generation）

### 4.1 Vercel AI SDK + grounded prompt

`electron/aiGeneration/generationClient.js`、`src/rag/citation/grounding.js`

**为什么 Vercel AI SDK 而不是 LangChain**：
- LangChain 的 abstraction 是 chain/agent 套件，对"我自己拼 prompt + 控制每一步"是束缚
- Vercel AI SDK 只暴露 `streamText` / `generateText` / `tool()` 几个核心 primitive，provider 抽象（OpenAI / Anthropic / OpenAI-compatible）干净
- 是 v6 第一公民支持 tool loop（`stopWhen` + `onStepFinish`），后面的 agentic 路径直接受益

**Grounded prompt** 长这样：
```
你是个人知识库 RAG 助手。
只能基于下面编号证据回答；证据外不能捏造。
关键事实后必须用 [N] 引用。
证据不足直接说"我不知道"，并简短说明缺什么。

证据：
[1] noteTitle / heading
    noteId: ...
    content: ...
[2] ...
```

**关键约束**：
- 编号 evidence
- 强制 `[N]` 标记
- 显式 "I don't know" 路径

### 4.2 Citation 校验

`src/rag/citation/grounding.js#validateCitations`

**痛点**：模型有时候会写 `[5]` 但 evidence 只有 4 条，或者 `[1, 2, 3]` 用了不存在的编号。

**做法**：解析答案中所有 `[N]` 标记 → 与 evidence 列表对比 → 标记 invalidCitationIds → 前端在答案下方提示"存在无效引用：[5]"。

**为什么不直接训练模型**：约束在 prompt 里说清楚 + 后置校验，比 fine-tune 性价比高 100 倍，且模型可换。

---

## 5. Agent-native 检索 —— 项目最大亮点

### 5.1 痛点：手动 useRag 开关

之前的设计：UI 上一个 checkbox `useRag`，true 就走 grounded RAG，false 就纯聊天。

两个失败模式：
- **False negative**：用户问"我之前对 hybrid 的总结是什么？"但忘了开 useRag → 模型按通用知识胡编
- **False positive**：用户问"帮我写个快排"也开着 useRag → 浪费 1 次 standalone + 1 次 expand + 1 次 retrieval + 5 条无关 evidence 污染 prompt

### 5.2 解决：searchNotes tool + Vercel AI SDK tool loop

`electron/aiGeneration/tools/searchNotes.js`、`agenticPrompt.js`

**核心改动**：
- 把 RAG 链路包成一个 tool：`searchNotes({ query, k?, noteId? })` → 返回 `{ evidence: [...], rewrittenQuery, expandedQueries, count, trace }`
- 模型每轮收到一段 system prompt 解释"什么时候应该调，什么时候不应该调"
- Vercel AI SDK `tools: { searchNotes }` + `stopWhen: stepCountIs(4)`：模型最多连续调 3 次（留 1 步给最终回答）
- `onStepFinish` 把 `toolCalls` / `toolResults` 通过 IPC 实时广播到前端

**Tool 内部**：仍然是 standalone rewrite + multi-query + hybrid + rerank 那套——**RAG 栈一字未改，只是入口换了**。

### 5.3 Citation 跨 tool call 全局递增

模型在多轮 tool call 之后看到的 evidence 是累积的：
- 第 1 次 call 返回 `[{citationId: 1}, {citationId: 2}]`
- 第 2 次 call 返回 `[{citationId: 3}, {citationId: 4}]`（从 globalCounter++ 续号）

否则模型在第 2 次 call 后看到两个 `citationId: 1`，引用 `[1]` 时不知道指哪条。

### 5.4 现场可视化：trace 面板

`src/components/.../DocChatContent.vue`

每条 agentic 回答上方：
```
🔍 searchNotes "原 query"          → 5 条证据 (203ms)  [展开 trace ▸]
✅ searchNotes "改写后 query"      → 3 条证据 (187ms)  [展开 trace ▸]
[最终答案 stream...]
[N] 引用列表
```

点开 trace 面板：
- retriever 名（multi-query 或 hybrid-cross-rerank）
- timings：embed / vector / keyword / fuse / rerank / total ms
- fusion 摘要：vector 20 + keyword 20 → fused 35 → rerank top 5
- multi-query 子分支表（每个 query 的延迟和候选数）
- 最终候选表（rank / RRF / vec·kw rank / sim / rerank score / note·heading / preview），**被引用项高亮**

**这一面板的价值**：面试现场对任意一条回答点开，从问题到向量召回到关键词召回到融合到 rerank 到最终引用，**一屏穿透**。比口头讲 10 分钟强 100 倍。

---

## 6. 评估闭环 —— 让所有决策都有数字

### 6.1 为什么花力气做评估

没有评估的 RAG 像没有测试的代码：每改一处都心虚。所有 §3 的"实测 +X%" 都来自这里。

### 6.2 retrieval eval：22 题 × 6 retriever × 8 类

`docs/rag/eval/baseline-questions.json`、`scripts/rag-eval-retrieval.js`

**22 题 8 类的设计意图**（每类是为某个 retriever 的盲点设计）：

| 类 | 题数 | 设计意图 |
|---|---|---|
| A | 3 | 直接事实查询（baseline，每个 retriever 都该满分） |
| B | 6 | 短句 + 实体名（hybrid 应优于 vector） |
| C | 2 | 跨笔记综合 |
| D | 1 | 故意 off-topic（measure overconfidence） |
| **E** | 3 | **长问题 / 多子句**（A3 multi-query 专属盲点） |
| **F** | 3 | **概念改写 / 同义术语**（A1 cross-encoder 专属盲点） |
| **G** | 3 | **多轮指代**（A2 standalone rewrite 专属盲点；带 dialogHistory + rewrittenQuery） |
| H | 1 | 独立短问题 |

**6 retriever 横评**：
- vector
- hybrid
- hybrid-rerank（heuristic）
- hybrid-cross-rerank（cross-encoder）
- multi-query
- multi-query-cross-rerank

**指标**：
- **hit@k / recall@k / MRR**：召回质量
- **latency p50/p95/max**：性能
- **answerReadiness**：top-k 证据能否覆盖 expectedAnswerPoints（自定义指标，验"能不能写出答案"而不只是"召回了"）
- **pointCoverage**：要点覆盖率
- **byCategory**：按 8 类分别给分（决策依据）

### 6.3 实测结果（最关键的 6 个数字）

| 实验 | 对照 | 实验组 | Δ MRR |
|---|---|---|---|
| **A1 cross-encoder on F 类** | hybrid-rerank 0.23 | hybrid-cross-rerank 0.75 | **+0.52** |
| **A2 standalone rewrite on G 类** | original 0.67 | rewritten 0.83 | **+0.17** |
| **A3 multi-query on E∪F 类** | hybrid 0.70 | multi-query 0.81 | **+0.11** |

总榜 winner：**multi-query** —— 22 题 hit@5=1.0、MRR=0.92、PointCov=0.81、p95=302ms。

完整表格见 `docs/rag/eval/latest-summary.md`。

### 6.4 agentic eval：30 题（22 + 8 负样本）

`scripts/rag-eval-agentic.js`、`baseline-questions.json` rag-023..030

**为什么加 8 个负样本**：测 tool-call discrimination。负样本是 chit-chat / 通用编程 / 翻译 / 世界知识，**应该不触发 searchNotes**。原 22 题全是正样本，没法测精确率。

**对比**：forced-rag（always-on，老路径）vs agentic（searchNotes tool）。

**实测**（DeepSeek `deepseek-v4-flash`，prompt v2）：

| 指标 | forced-rag | agentic |
|---|---|---|
| 负样本 tool-call 率（应低） | n/a | **0%（8/8 正确放过）** |
| 正样本 tool-call 率（应高） | n/a | **100%（21/21 正确触发）** |
| 正样本 evidence hit | 85.7%（18/21） | **100%（21/21）** |
| 负样本延迟 p50 | 3784ms | **2443ms（省 1.3s）** |
| 正样本延迟 p50 | 5853ms | 18469ms |

**最有故事的发现**：agentic evidence hit **反超 forced-rag 14.3 个百分点**（85.7% → 100%）。3 道 forced-rag 漏掉的题（rag-017/018/020）被 agentic 用 2-3 次 retry 救回——**多步检索是 agent-native 模式的真实增量价值，不只是"能跳过闲聊"**。

**Prompt v1 → v2 迭代**：
- v1: tool-call recall 85.7%（rag-005/007/013 被误判）
- 分析：3 题都是"为什么 X / 在选 X 时…" 偏概念性问题，模型当成通用知识
- v2 改动：加领域上下文 + 把"为什么/在选 X 时/我应该怎么理解" 显式归入应检索 + 不确定时倾向检索
- 结果：recall 85.7% → **100%**，precision 仍 100%

**Prompt 在哪**：`electron/aiGeneration/agenticPrompt.js`（共享给 ipcHandlers + eval CLI）。

---

## 7. 已知 trade-off 与下一步

### 7.1 Trade-off

| trade-off | 数字 | 说明 |
|---|---|---|
| Agentic 正样本延迟 | 5.9s → 18.5s（3x） | 多步 tool decision + multi-step retry 的固有成本 |
| Agentic 总成本 | 比 forced-rag 多 1-2 次 LLM call | tool decision 步 + 偶尔 retry |
| Cross-encoder 延迟 | hybrid 0.3s → hybrid-cross 1.1s p50 | 本地 ONNX，CPU 推理 |

### 7.2 下一步候选（按 ROI 排）

| 项 | 价值 | 成本 |
|---|---|---|
| **Lightweight chat profile**（standalone/expand 用更小模型） | agentic p50 18s → 8-10s | 0.5 天 |
| **Faithfulness 评估**（LLM-as-judge 验答案是否真来自引用） | 评估深度补完 | 1-2 天 |
| Parent-child / small-to-big chunking | hit@5 已 1.0，边际收益小 | 4-5 天 |
| 多格式摄取（PDF/DOCX/OCR） | 产品边界扩展，不是 RAG 能力问题 | 1 周+ |

---

## 8. 项目里"不一样"的几个决定

写出来供面试官追问。这些不是"标准做法"，是有意识的取舍：

1. **不用 LangChain，自抽 pipeline**：保留对每一步的控制，方便实验。
2. **embedding lock 在 Ollama**：放弃 OpenAI / 内置 transformers 的灵活性，换 local-first 一致性。`interfaceType !== 'ollama'` 直接抛错。
3. **CJK bigram 而不是 jieba**：放弃中文分词的"标准方案"，换零依赖 + 对项目自创术语的健壮性。
4. **本地 cross-encoder 不走云**：放弃 cohere/voyage 的"省心"，换无 API 费 + 隐私。
5. **Agentic 设为默认而非 opt-in**：UI 把"是否检索"的决策让渡给模型。代价是用户失去显式控制，收益是 0 个 false positive 调用。
6. **评估闭环优先于功能堆砌**：A1/A2/A3 每个都先有 baseline 数字才动手，不做无数据支撑的优化。

---

## 9. 7 个最可能被问的问题

| 问题 | 用哪段回答 |
|---|---|
| "你这个 RAG 用什么 framework？" | §4.1 — 不用 LangChain，自抽 + Vercel AI SDK |
| "Hybrid 怎么融合？为什么 c=60？" | §3.3 — RRF rank-only 融合 + Cormack 经验值 |
| "Rerank 用什么模型？怎么部署？" | §3.5 — bge-reranker-v2-m3 / transformers.js / 本地 ONNX |
| "中文怎么处理？" | §3.2 — bge-m3 + 自写 CJK bigram + CJK 标点感知 chunker |
| "怎么知道你的 RAG 是好的？" | §6 — 22 题 × 6 retriever × byCategory + 6 个 Δ MRR 数字 |
| "Agent 怎么和 RAG 结合？" | §5 — searchNotes tool + 多步 retry + agentic eval |
| "怎么保证不胡编？" | §4.2 — grounded prompt + validateCitations，承认 §7 faithfulness 是已知 gap |

---

## 10. 演示路径建议（10 分钟）

1. **打开 app，切到 🤖 Agent 模式**
2. **问一个涉及笔记的问题**：比如 "RAG 的 LanceDB 表名是什么，里面保存哪些字段？"
3. **指出 inline tool-call 行**：模型决定调 `searchNotes`，看到 query 改写、证据数、耗时
4. **点"展开 trace ▸"**：现场展示 multi-query 子分支、RRF 融合、rerank 顺序、被引用的候选高亮
5. **再问一个闲聊**："你好，今天怎么样？"——指出**不触发 tool**，直接回答
6. **再问一个会触发 retry 的题**：模型第一次 call 不够，第二次用不同 query 再 call
7. **指 §6.3 / §6.4 表格**：解释这些行为不是巧合，是 30 题黄金集 100% precision + 100% recall 实测过的

---

*文档版本：v1.0 ｜ 修订日期：2026-05-08*
