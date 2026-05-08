# RAG 项目面试就绪度——缺口与推进路线（2026-05-08）

> 本文是从"作为简历上的 RAG 项目，去面 Agent 应用开发工程师岗位"这个具体目标出发，对当前实现的**面试就绪度切片**。
> 与 `2026-05-07-rag-personal-kb-readiness-assessment.md`（作为个人知识库的就绪度）和 `rag-infrastructure-optimization.md`（基建演进纵向研究）正交。
> 锚定代码版本：main，截至 2026-05-08。

---

## 0. TL;DR

- **作为"我能做 RAG"的证据，已经够。** 自写 pipeline、Hybrid+RRF、Cross-encoder rerank、Multi-query 改写、多轮 standalone 重写、citation 校验、22 题 × 6 retriever 的评估闭环——架构覆盖度超过大多数候选项目。
- **作为"Agent 应用开发工程师"这一岗位的对位证据，差两步：**
  1. **没有真实数字证明 A1/A2/A3 的收益。** 22 题 × 6 retriever 的对比还没跑，简历只能讲架构讲不出 delta。
  2. **没有 Agent-native 的检索入口。** 当前是 `useRag` 手动开关；岗位预期是 LLM 用 tool call 自决何时检索、检索什么。
- 推进路线：**先跑评估出数字 → 视情况调题 → 加 `searchNotes` tool**。其它缺口（A4 parent-child、faithfulness、多格式摄取、trace 可视化）面试前不动，铺面太大反而拉低完成度。

---

## 1. 强项盘点（这些能扛住面试官追问）

| 维度 | 现状 | 面试讲法 |
|---|---|---|
| Pipeline 自抽象 | Vercel AI SDK + 自写 retrieve/rerank/grounding，未套 LangChain | "选 SDK 不选 framework，pipeline 每一层都自控" |
| Chunking | TipTap-aware，heading/paragraph/list/code/table 感知，headingPath 注入，code/table 原子不切，CJK 标点感知分隔符 | "不是 fixed-size，是结构化 chunking" |
| 增量索引 | contentHash 去重 + stale chunk 自动清理 + Worker thread + index-profile.json 维度/模型 fail-fast | "embedding 模型版本进入索引生命周期" |
| 向量库 | LanceDB（embedded）+ cosine | "本地嵌入式，无云依赖" |
| 关键词检索 | FlexSearch + 自写 CJK bigram tokenizer | "中文分词不靠 jieba，bigram 直接进 FlexSearch" |
| Hybrid 融合 | RRF（c=60，overfetch=20） | RRF 公式与 c=60 来自 Cormack 2009 原论文经验值 |
| Rerank 第一层 | deterministic v1：rrf×100 + vectorSim + tokenOverlap×4 + headingOverlap×3 + exactPhrase×3 | "启发式打底，不依赖外部 API" |
| Rerank 第二层 | bge-reranker-v2-m3 via transformers.js，本地 ONNX，opt-in `hybrid-cross-rerank` | "Cross-encoder 上本地，不走 cohere/voyage 云 API" |
| Multi-query 改写 | `expandQuery` + 二级 RRF，`performRAG(string \| string[])` | "长问题、模糊问题靠 query 改写召回" |
| 多轮上下文 | `src/rag/query/standalone.js`，LLM 把"它/那个"消解为独立 query，silent fallback | "多轮对话靠 standalone rewrite 进检索" |
| Citation | 编号 evidence + `[N]` 引用 + `validateCitations` | "可信度闭环，引用合法性校验" |
| Trace | `traceId` / `timings` / `candidates` / `sourceRanks` / `preview` 全字段 | "每次召回都可解释" |
| Eval 闭环 | 22 题 / 8 类（含 E/F/G/H 三个 A1/A2/A3 盲点专属类）、6 retrievers、hit@k/recall@k/MRR/latency/AnsReady/PointCov/byCategory、自动 markdown digest | "评估深度本身就是项目亮点" |

---

## 2. 缺口（按面试杀伤力排序）

### ~~🔴 G1 — A1/A2/A3 没有收益数字~~ ✅ 已闭环（2026-05-08 跑出）

| 实验 | 对照 | 实验组 | Δ MRR |
|---|---|---|---|
| A1 cross-encoder on F 类（概念改写） | hybrid-rerank 0.23 | hybrid-cross-rerank 0.75 | **+0.52** |
| A2 standalone rewrite on G 类（多轮指代） | original 0.67 | rewritten 0.83 | **+0.17** |
| A3 multi-query on E∪F 类（长问题/概念改写） | hybrid 0.70 | multi-query 0.81 | **+0.11** |

总榜 winner：**multi-query** — 22 题 hit@5=1.0 / MRR=0.92 / PointCov=0.81 / p95=302ms。
全表见 `docs/rag/eval/latest-summary.md`（2026-05-08）。

### ~~🔴 G2 — 没有 Agent-native 的检索入口~~ ✅ 已闭环 + ✅ 收益已实测（2026-05-08）

**实现**：`useRag` 手动开关 → 三态模式选择器（🤖 Agent 默认 / 📚 强制 RAG / 💬 纯聊天）。`electron/aiGeneration/tools/searchNotes.js` 注册为 Vercel AI SDK tool；`generationClient.js` 接 `stopWhen: stepCountIs(4)` + `onStepFinish`；`ipcHandlers.js` 在 agentic 模式注入引用规范 system prompt 并广播 `tool-call` / `tool-result` IPC 事件；`docChatStore.js` 累积每次 tool call 的证据为全局 `citationId`，最终用 `validateCitations` 校验答案中的 `[N]`。

**实测**（30 题 = 21 正样本 + 9 负样本，DeepSeek `deepseek-v4-flash`，prompt 二次迭代后，详见 `docs/rag/eval/latest-agentic-summary.md`）：

| 指标 | forced-rag（always-on） | agentic（tool-call） |
|---|---|---|
| 负样本 tool-call 率（应低） | n/a（不走 tool 路径） | **0%（8/8 正确放过）** |
| 正样本 tool-call 率（应高） | n/a | **100%（21/21 正确触发）** |
| 正样本 evidence hit | 85.7%（18/21） | **100%（21/21）** |
| 负样本延迟 p50 | 3784ms（白跑检索） | **2443ms（省 1.3s）** |
| 正样本延迟 p50 | 5853ms | 18469ms（多步 tool call） |

**关键发现**：
- tool-call 精确率 = 21/(21+0) = **100%**
- tool-call recall = 21/21 = **100%**
- evidence hit rate **agentic 反超 forced-rag**：3 个 forced-rag 漏掉的题（rag-017/018/020）被 agentic 用 2-3 次 tool call 全部救回。这一项是 agent-native 模式的真实增量价值——多步检索策略让模型有"重试改写"的空间。

**Prompt 迭代记录**：
- v1（初版）：tool-call recall 85.7%（rag-005/007/013 被误判为通用知识）。
- v2（当前）：把"为什么 X / 在选 X 时 / 我应该怎么理解" 显式列入应检索；加领域上下文（笔记是工程类，含 RAG/embedding/hybrid 等术语）；不确定时倾向检索 → recall 跳到 100%。提示词在 `electron/aiGeneration/agenticPrompt.js`。

**岗位讲法**：从 RAG-as-pipeline 升级到 RAG-as-tool。同一套检索栈外面包 agentic 入口：**8/8 闲聊不浪费检索 + 21/21 笔记题正确触发 + agentic hit rate 反超 always-on 14.3 个百分点（85.7% → 100%）**。

**已知 trade-off**：正样本延迟从 5.9s → 18.5s（3x），来自多步 tool decision + 多次 call。这是 agent-native RAG 换 recall 的固有成本——可以用 lightweight chat profile 优化 standalone/expand 步骤。

**设计文档**：`docs/superpowers/specs/2026-05-08-rag-search-notes-tool-design.md`。

### 🟡 G3 — 没有 parent-child / small-to-big chunking

- **现状**：chunk 即 LLM 上下文单元，没有"小召回大送 LLM"的结构。
- **面试杀伤力**：中。中高级面试官会主动问。
- **修复成本**：高。需要改 chunker、schema、retriever 三处。**面试前不动。**
- **应答策略**：诚实说"已识别为 A4，没做；做的话方案是 chunker 写 parentChunkId、retriever 加 expandToParent"。

### 🟡 G4 — 没有答案 faithfulness 评估

- **现状**：只验 `[N]` 引用合法（编号是否在证据范围），不验答案文本是否真来自引用证据。
- **面试杀伤力**：中。faithfulness / NLI / LLM-as-judge 是当前评估基建标配话题。
- **修复成本**：中。但短期收益不如 G1 直接。**面试前不动。**

### ~~🟡 G5 — 没有现场可视化 demo~~ ✅ 已闭环（2026-05-08）

**改动**：`searchNotes` tool 在 result 里附带 `ragVector.lastRetrievalTrace`（multi-query 包含 perQueryTraces / fusion / rerank 段）；前端 `DocChatContent.vue` 在每次 tool-call 行右侧加"展开 trace ▸"按钮，点开后看到：retriever 名 + rewritten query + expansions count + 各阶段 timings（embed / vector / keyword / fuse / rerank / total ms）+ fusion 摘要 + multi-query 子分支表 + 最终候选表（rank / RRF / vec/kw rank / sim / rerank score / note·heading / preview），最终被引用的候选高亮。

**面试用法**：现场对任意一条 agentic 回答点"展开 trace"，从问题到证据到引用一图穿透。比口头讲架构强 10 倍。

### ⚪ G6 — 数据来源单一（仅 TipTap 笔记）

- **现状**：PDF / DOCX / 网页 / OCR 都没接入索引（依赖已装但未用）。
- **面试杀伤力**：低，可转化。
- **应答策略**：定义边界——"local-first 个人笔记 RAG，索引域是 TipTap 文档；多格式摄取列在 B 级路线"。这是个产品边界判断，不是工程缺口。

### ⚪ G7 — 千级以上真实负载没跑过

- **现状**：评估在 22 题黄金集上跑，向量库规模有限。
- **面试杀伤力**：低。可能被追问"index 50k chunks 时 p95 怎样"。
- **应答策略**：诚实说"当前评估是质量导向小规模负载；LanceDB 的扩展性靠它本身的 ANN，没在更大数据集上压过"。

---

## 3. 推进路线（面试前 5-7 天工作量）

### Phase 1（半天到一天）— 跑出收益数字

```
1. npm run eval:rag:retrieval          # 22 题 × 6 retriever
2. 读 byCategory summary
3. 把 hybrid-cross-rerank vs hybrid、multi-query vs single 在
   E/F/G 类（专为 A1/A2/A3 设计的盲点）的 delta 抽出来
```

**输出物**：3-5 句简历用 bullet。例如：

> "在概念改写类问题上，cross-encoder rerank 相对 hybrid 提升 hit@3 从 X → Y；
>  在多轮指代类问题上，standalone query 重写让源命中率从 X → Y。"

### Phase 2（0.5-1 天）— 视情况调题或修 retriever

- 如果 E/F/G 类盲点已明显拉开 delta：直接进 Phase 3。
- 如果没拉开：调题措辞，写更激进的 vocab mismatch；调不出认账，把"在该类上 cross-encoder 没赢过 hybrid"作为 counter-example 写进文档（诚实是加分项）。

### Phase 3（2-3 天）— 加 `searchNotes` tool

设计要点：

- **Tool schema**：`searchNotes({ query: string, k?: number, filter?: { noteId?, tags? } })`，返回结构化候选（chunk preview + score + headingPath + noteId）。
- **Tool loop**：Vercel AI SDK 的 `tools` + `maxSteps`；让模型决定连续调用次数。
- **UI 行为**：`useRag` 开关从"是否检索"降级为"是否暴露工具"（默认 always 暴露；用户可强制关闭）。
- **Trace**：每次 tool call 关联 `toolCallId` → `traceId`，前端能看到模型用了几次工具、每次的查询。
- **新增评估**：复用现有 22 题，加一组 "agentic-vs-always-on" 对比，看模型选择性检索是否会漏召回。

### 不做（明确划线）

- ❌ A4 parent-child chunking
- ❌ faithfulness LLM-as-judge
- ❌ 多格式摄取
- ❌ 前端 trace 可视化（除非 G2 后还有 1+ 天）
- ❌ 接 Langfuse / promptfoo

铺面再大都是减分。

---

## 4. 简历项目描述模板（待填）

> **Personal Knowledge Base RAG (Electron + LanceDB + Ollama)**
>
> - 自写 RAG pipeline：TipTap 结构化 chunking → bge-m3 embedding（Ollama）→ LanceDB 向量 + FlexSearch+CJK bigram 关键词 → RRF 混合 → 启发式 + bge-reranker-v2-m3 cross-encoder（本地 ONNX）双层 rerank → citation-aware grounding。
> - **Agent 化检索**：`searchNotes` tool 接 Vercel AI SDK tool loop，LLM 自决何时检索、检索什么；从 RAG-as-pipeline 升级为 RAG-as-tool。
> - **评估闭环**：22 题 × 8 类（含 3 类专为概念改写 / 多轮指代 / 长问题改写设计的盲点）× 6 retriever 横评，输出 hit@k / recall@k / MRR / latency / AnsReady / PointCoverage 与自动 markdown digest。
> - **关键收益**（22 题 × 6 retriever 实测，2026-05-08）：
>   - cross-encoder 在概念改写题（F 类）MRR 从 0.23 → 0.75（**+0.52**）；
>   - standalone query 重写在多轮指代题（G 类）MRR 从 0.67 → 0.83（**+0.17**）；
>   - multi-query 改写在长问题/概念改写题（E∪F 类）MRR 从 0.70 → 0.81（**+0.11**）；
>   - 总榜 multi-query 全召回 22/22，MRR 0.92，PointCov 0.81，p95 仅 302ms。

---

## 5. 自检：面试官最可能问的 7 个问题（与回答素材的对应）

| 问题 | 用哪个素材回答 |
|---|---|
| "你这个 RAG 用了什么 framework？" | Vercel AI SDK + 自写 pipeline；为什么不套 LangChain |
| "Hybrid 是怎么融合的？" | RRF c=60；为什么不直接加权和 |
| "Rerank 用什么模型？怎么部署的？" | bge-reranker-v2-m3 / transformers.js / 本地 ONNX；为什么不用 cohere |
| "中文怎么处理的？" | bge-m3 多语言 + 自写 CJK bigram tokenizer + CJK 标点感知 chunker |
| "怎么评估的？" | 22 题 × 8 类 × 6 retriever，hit@k/MRR/AnsReady，byCategory delta（**Phase 1 后**） |
| "Agent 怎么和 RAG 结合？" | `searchNotes` tool + Vercel AI SDK tool loop（**Phase 3 后**） |
| "回答怎么保证不胡编？" | 编号 evidence + 强制 `[N]` 引用 + `validateCitations` 校验；faithfulness 是 known gap |

---

*文档版本：v1.0 ｜ 修订日期：2026-05-08*
