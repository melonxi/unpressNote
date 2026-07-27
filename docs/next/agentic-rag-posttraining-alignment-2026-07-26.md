# 反向适配后训练的 Agentic RAG 工具重设计

> 状态：Proposal｜日期：2026-07-26｜作者：zcode
> 配套文档：`search-knowledge-agentic-v2-design-2026-07-26.md`（V2 实现）、`agentic-rag-upgrade-plan.md`（整体方案）
> 目标模型族：**OpenAI 兼容（gpt / deepseek 等）+ Anthropic Claude**。非 GLM 原生权重、非 Qwen3-Hermes 路径。
> 交付形态：**设计文档**（不动代码）。后续落地另起实施任务。
> 重复工具策略：**保留代码但默认关闭**（searchNotes legacy / keywordSearchNotes BM25 / assessEvidence 均不进默认工具面）。

---

## 0. 一句话结论

当前工具面（默认 6 个：searchKnowledge / getContext / searchExact / listDocuments / proposeCreateNote / proposeAppendToNote / proposeEditNote）的功能设计是扎实的，但**工具描述与 system prompt 的写法系统性偏离了 OpenAI/Claude 的后训练分布**：检索类工具描述用中文且过短（1-2 句、缺"何时用/何时不用/caveat"）、跨工具优先级错位地塞进了 per-tool description、system prompt 把"工具规则"和"回答合成规则"混编。反向重设计的核心动作是：**全量改英文 + 按 Anthropic 3-4 句模板补齐描述结构 + 把跨工具路由逻辑上移到 system prompt 顶部 + 工具返回值降噪**。功能边界、提案制、EvidenceLedger、finalAnswerGuard 这些代码级硬约束**不动**--它们恰恰是后训练分布之外的"确定性兜底"，与本重设计正交。

---

## 1. 后训练约定清单（OpenAI + Claude 为主）

证据分级：**[强证据]** = 官方文档 / 技术报告 / 论文；**[社区经验]** = 工程博客 / 第三方分析。

### 1.1 工具描述（tool description）

| 维度 | 约定 | 证据 |
|---|---|---|
| 语言 | **英文为主**。OpenAI/Claude 的训练分布里工具描述以英文为主；中文描述在英文 query 训练样本覆盖不足时易 OOD。中文语义对齐的价值由 system prompt 的回答合成规则段（保留中文）承担，不由 tool description 承担。 | [强证据] OpenAI function-calling guide；[社区经验] BFCL 数据集观察 |
| 长度 | **至少 3-4 句**。Anthropic 明确"description 是 tool 性能的第一要素"，且要求覆盖：做什么 + 何时用 + 何时不用 + 关键参数 + caveat。 | [强证据] Claude define-tools |
| 结构 | 每句一个职责：① 一句话定义 ② 何时用（trigger） ③ 何时不用 / 用什么替代 ④ 关键参数语义 ⑤ 重要 caveat。 | [强证据] Anthropic "writing-tools-for-agents" |
| 是否举例 | **对非推理模型有用；对推理模型（o-series / thinking）加 few-shot example 可能伤性能**。参数级 `e.g.` 示例是安全的，整段 example 慎用。 | [强证据] OpenAI guide 原文 |
| 跨工具优先级 | **不要在 per-tool description 里写跨工具路由**（"当 X 不可用时用本工具"这类）。训练数据里没有这种模式，易让模型困惑。优先级和路由放 system prompt 顶部。 | [社区经验] Hermes/ToolACE 数据集观察 |

### 1.2 工具命名与 schema

| 维度 | 约定 | 证据 |
|---|---|---|
| 命名 | `snake_case`，动词开头（`search_*` / `get_*` / `list_*` / `propose_*`）。Claude 要求 `^[a-zA-Z0-9_-]{1,64}$`。跨域加 namespace 前缀防冲突。 | [强证据] OpenAI / Claude |
| 参数名 | 语义化、自描述（`noteId` 不要 `id`，`maxChars` 不要 `limit`）。**当前项目已合规**。 | [强证据] Anthropic |
| 参数描述 | 每个参数都要 `description`；用 `e.g.` 给示例；`enum` 必须列全；`required` 显式标注；可选字段说明默认值。 | [强证据] OpenAI / Claude / GLM docs |
| schema 严格度 | OpenAI `strict:true` 要求 `additionalProperties:false` + 所有字段进 `required`（可选字段用 `type:["string","null"]`）。**当前用 zod optional，未开 strict**，这是可接受的，但若发现 schema 遵从问题可考虑开启。 | [强证据] OpenAI Structured Outputs |

### 1.3 工具数量与"工具过载"

| 维度 | 约定 | 证据 |
|---|---|---|
| 软上限 | **< 20 个**。OpenAI 官方建议 "Aim for fewer than 20 functions available at the start of a turn"。 | [强证据] OpenAI |
| 量化退化 | Llama3.1-8b：46 tools -> 失败；减到 19 tools -> 成功，执行时间 ↓43%。50 tools 已可见退化，100+ 急剧下降。 | [强证据] arxiv 2411.15399 (Less-is-More) |
| 当前状态 | 默认 6 个（+3 关闭的 propose 之外的），**远低于上限**，无需 namespace 分组或动态加载。这是优势，要守住。 | 项目现状 |

### 1.4 RAG 工具拆分范式

| 维度 | 约定 | 证据 |
|---|---|---|
| search + read 两阶段 | **主流 deep-research / agentic RAG 普遍拆成 search（cheap、返回摘要/锚点）+ fetch/read（expensive、返回全文）**。理由：search 结果 token 小可多轮试探；避免一次性返回无关全文污染 context；符合 Anthropic high-signal 原则。 | [强证据] Gemini Deep Research、Shannon、NVIDIA AIQ；[强证据] Anthropic engineering blog |
| 当前项目对齐度 | `searchKnowledge`（search）+ `getContext`（read）**已经是两阶段**，且 `getContext` 强制只能读已授权 noteId。**这是对齐后训练分布的正确设计，保持**。 | 项目现状 |
| 反思工具 | **"是否需要更多检索"通常不做成独立工具**，靠 system prompt 指导 + stop condition。当前 `assessEvidence` 默认关闭，**符合该约定**。 | [社区经验] ToolACE/Hermes 数据集观察 |
| 多轮检索 | 训练偏好多轮检索+反思，但**有硬上限**：search depth 从 2 升到 150，事实准确率平均掉 ~42%（information overload）。当前 `stepCountIs(N)` + EvidenceLedger 预算 + `maxConsecutiveNoProgress` **是正确的硬约束**。 | [强证据] arxiv 2605.06635；[强证据] arxiv 2501.09136 |

### 1.5 引用 / grounding

| 维度 | 约定 | 证据 |
|---|---|---|
| citation 不是独立工具 | 后训练里 citation **通常不是独立工具**，而是 system prompt 强制的 inline 格式（`[N]`/`[source_id]`）。独立 citation tool 在训练分布里罕见，OOD 风险高。 | [强证据] arxiv 2605.06635 评测 14 个 LLM agent |
| 当前项目对齐度 | `[N]` inline citation by system prompt + EvidenceLedger 分配 citationId + finalAnswerGuard 校验合法性。**完全对齐**，无需引入 citation tool。 | 项目现状 |
| evidence ledger | 作为工具存在有先例（NVIDIA AIQ 的 source attribution、Shannon 的 verification separation）。当前 EvidenceLedger 是**工具内部基础设施**（不暴露给模型），不是工具，**这是对的**。 | [社区经验] |

### 1.6 system prompt 结构

| 维度 | 约定 | 证据 |
|---|---|---|
| 分段 | 工具路由规则放顶部；行为约束（引用/停止/预算）单独段；避免把"工具规则"和"回答合成规则"混编。 | [社区经验] Hermes/OpenAI 训练 prompt 观察 |
| 何时用/何时不用 | **强烈推荐写**。OpenAI 原话："Use the system prompt to describe when (and when not) to use each function." | [强证据] OpenAI |
| 对推理模型 | 不要用 ReAct stopword 模板；不要塞大量 few-shot；不要口语化"先想 3 秒"指令。用结构化 thinking/reasoning_content 字段。 | [强证据] Qwen3 官方；[强证据] OpenAI |
| 工具定义格式 | API 路径下由 SDK 自动注入（OpenAI function calling / Claude tool-use block），**手写 prompt 不要重复列工具 JSON**。当前项目走 Vercel AI SDK `ai.tool()`，**已合规**。 | [强证据] OpenAI/Claude docs |

---

## 2. 现状审计：当前工具面 vs 后训练分布的 gap

### 2.1 Gap 清单

| # | gap | 现状（文件:行） | 后训练约定 | 严重度 |
|---|---|---|---|---|
| G1 | **检索类工具描述用中文** | searchKnowledge `TOOL_DESCRIPTION`（searchKnowledge.ts:124-130）中文 5 句；searchExact（searchExact.ts:8-11）中文；getContext（getContext.ts:22-27）中文；listDocuments（listDocuments.ts:7-10）中文 | 英文为主 | 高 |
| G2 | **检索类工具描述过短、缺结构** | searchKnowledge 描述无"何时不用"、无参数语义说明、无 caveat；searchExact 仅 2 句无 trigger | Anthropic 3-4 句含 trigger/negation/param/caveat | 高 |
| G3 | **per-tool description 含跨工具路由** | keywordSearchNotes 描述含 "use searchKnowledge for vague..."（keywordSearchNotes.ts:8）；getContext 描述含 "通常接续 searchKnowledge 返回的 contextTargets" | 路由逻辑上移 system prompt | 中 |
| G4 | **system prompt 工具规则与回答合成规则混编** | `SEARCH_KNOWLEDGE_V2_SYSTEM_PROMPT`（agenticPrompt.ts:80-105）把"知识工具决策 9 条"和"回答与引用"和"笔记写入"三段平铺 | 分段：工具路由段 / 行为约束段 / 写入段 | 中 |
| G5 | **工具返回值含低 signal 字段** | searchKnowledge 返回 `retrievalMeta`、`budget`、`execution.errors` 等内部状态字段；searchExact 返回 `indexFresh`、`staleDocuments[]` | high-signal only；返回 `source_id`/`title`/`snippet`，内部状态降噪 | 中 |
| G6 | **propose 工具已是英文且结构良好** | proposeEditNote（proposeEditNote.ts:22-35）英文 11 句，含 trigger/IMPORTANT caveat/替代工具指引 | 已对齐 | 无 gap |
| G7 | **legacy prompt 残留** | `AGENTIC_SYSTEM_PROMPT`（agenticPrompt.ts:11-78）searchNotes 版本仍在，`buildAgenticSystemPrompt` 仍支持切换 | legacy 默认不注册，prompt 残留是死代码风险 | 低 |
| G8 | **queryNodes 描述已就绪但未注册** | queryNodes.ts 完整，ipcHandlers.ts:379-380 注释保留 | 待节点表稳定后注册，描述需同步改英文 | 低 |

### 2.2 已经对齐后训练分布的设计（保持，不动）

这些是当前项目的**正确决策**，重设计时不要破坏：

1. **search + read 两阶段**：`searchKnowledge`（检索）+ `getContext`（授权读取）= 主流 deep-research 范式。
2. **searchKnowledge 是确定性执行器**：不内嵌 LLM 改写/裁判/动作选择，消除"双重自治"。这契合 Anthropic "工具应可预测、单一职责"原则。
3. **提案制写入**：propose* 工具 execute 不写，只产 proposal。这与"工具返回 actionable 结构、由上层确认"的后训练取向一致。
4. **EvidenceLedger 不暴露为工具**：citation by system prompt + 内部 ledger，符合"citation 不是独立工具"约定。
5. **stepCountIs + 预算 + no_progress + finalAnswerGuard**：硬上限防 information overload，是后训练分布外的确定性兜底。
6. **工具数量默认 6**：远低于 20 软上限，无需 namespace/动态加载。
7. **走 Vercel AI SDK `ai.tool()`**：工具定义由 SDK 注入，不手写 JSON，避免格式 OOD。

---

## 3. 工具重设计：逐工具方案

> 命名原则：**不改工具名**（`searchKnowledge` / `getContext` / `searchExact` / `listDocuments` / `proposeCreateNote` / `proposeAppendToNote` / `proposeEditNote`）。它们已是 snake_case 动词开头，改名会破坏前端 `docChatStore.ts:647-649` 的工具名契约和 prompt 切换逻辑，收益不抵成本。重设计聚焦**描述、参数描述、返回值降噪**。

### 3.1 searchKnowledge（主检索，始终注册）

**现状描述**（searchKnowledge.ts:124-130，中文 5 句）：
```
按照 Agent 已规划的查询检索用户的个人笔记。请在 queries 中传入聚焦查询；
每条 text 都会保持原样执行混合检索和重排。工具返回证据、客观检索元数据、
引用编号以及可选的 contextTargets。工具不会改写查询、判断证据是否充分、
建议下一步动作或调用其他工具。一次最多传入四条不同查询；复合问题应使用
subgoalId 标明查询所属的子目标。
```

**问题**：G1 中文 + G2 缺"何时不用"+ 缺参数级说明 + 缺 caveat。

**重设计描述**（英文，5 句，覆盖 define/negation/param/caveat）：
```
Retrieve passages from the user's personal notes using semantic hybrid search
for a question that may be answered by recorded facts, decisions, comparisons,
or opinions in the notes. Submit 1-4 focused queries in one call; each `text`
is executed verbatim (hybrid retrieval + rerank), so include target concepts
and necessary qualifiers but never the presumed answer. Use this for conceptual
or factual questions about the notes; do NOT use it to prove "all / none / only
N exist" (use searchExact or listDocuments instead), and do NOT call it again
with the same query. Returns evidence with citationId, retrieval metadata, and
optional contextTargets; this tool never rewrites your query, judges evidence
sufficiency, or picks the next action — that is your responsibility.
```

**参数描述增强**（英文 + `e.g.`）：
- `queries`: "1-4 focused queries. Each `text` is run as-is. Set `queryId`/`subgoalId` for multi-part questions, e.g. `{text:'LanceDB table name', subgoalId:'storage'}`."
- `kPerQuery`: "Results per query, 1-10 (default 5). Lower k for focused lookup, higher for broad recall."
- `noteId`: "Restrict to a single authorized note. Omit to search the full in-scope corpus."

**返回值降噪（G5）**：保留 `evidence[]`（含 citationId/content/freshnessStatus）、`contextTargets[]`、`execution.status`、`budget.exhaustionReason`；**降级** `retrievalMeta`（仅保留 `strategy:'hybrid'`，移除内部 trace）、`execution.errors`（仅 status!='ok' 时返回）。这部分是**输出结构**调整，属实现层，本文档只给方向。

### 3.2 getContext（上下文接续，条件注册）

**现状描述**（getContext.ts:22-27，中文 4 句）：
```
读取已获授权笔记中与证据锚点相邻的完整上下文。通常接续 searchKnowledge
返回的 contextTargets，传入其中的 noteId 和 anchorChunkId，并用
beforeChunks、afterChunks、maxChars 控制窗口。也可按 sectionId 读取章节，
或原样传回不透明的 nextCursor 继续分页；不传定位参数时返回目录和首批正文。
本工具不能发现任意笔记，只能读取当前笔记范围或此前检索证据已经授权的 noteId。
```

**问题**：G1 中文 + G3 含跨工具路由（"通常接续 searchKnowledge 返回的 contextTargets"）。

**重设计描述**（英文，4 句，移除跨工具路由）：
```
Read full context around an evidence anchor in an authorized note, returning
chunked body text with a TOC and an opaque nextCursor for pagination. Call this
when the answer needs text surrounding a retrieved passage, a complete section,
or follow-up pages of a long note. noteId must be already authorized by a prior
searchKnowledge result or the current noteIdHint; this tool cannot discover
arbitrary notes. Use beforeChunks/afterChunks/maxChars to bound the window,
sectionId to read a specific section, or pass back nextCursor verbatim to
continue; omit all locators to get the TOC and first body batch.
```

**关键变化**：把"通常接续 searchKnowledge 返回的 contextTargets"从描述里删掉（G3），改由 system prompt 第 10 条（已存在，agenticPrompt.ts:112-113）承载路由。

### 3.3 searchExact（字面穷举，条件注册）

**现状描述**（searchExact.ts:8-11，中文 2 句）：
```
在本次请求冻结且已授权的知识库索引中，全量扫描一个明确的字面词。
适合查找标识符、数字、文件名、配置键或短语；默认忽略大小写，
match=case_sensitive 时区分大小写，当前不支持正则表达式。
```

**问题**：G1 中文 + G2 仅 2 句、缺 trigger/negation。

**重设计描述**（英文，4 句）：
```
Exhaustively scan the frozen in-scope note index for a literal string, returning
totalHits and truncated so a complete scan (truncated=false) can prove "all /
none / only N" claims. Use this for distinctive identifiers, filenames, numbers,
config keys, or short phrases — e.g. matching a function name or a version string
across all notes. Do NOT use it for conceptual or fuzzy questions (use
searchKnowledge instead); it does not support regex. match='literal' (default)
is case-insensitive; match='case_sensitive' preserves case; use nextCursor to
page until truncated=false before asserting completeness.
```

### 3.4 listDocuments（文档目录枚举，条件注册）

**现状描述**（listDocuments.ts:7-10，中文 2 句）：
```
枚举本次请求冻结且已授权的知识库文档目录，用于回答"有多少篇文档""有哪些笔记"
以及按标题或父目录筛选的问题。它只读取文档元数据，不检索正文；total 是当前
筛选条件下的精确总数，列出全部标题时必须沿用 nextCursor 读取到 truncated=false。
```

**重设计描述**（英文，3 句）：
```
Enumerate the frozen in-scope document catalog (metadata only, no body search),
returning a precise total for "how many notes" or "which notes exist" questions
and for filtering by title or parent. Use titleContains/parentId to narrow the
listing; page via nextCursor until truncated=false before claiming the list is
complete. Do NOT use this to search note contents (use searchKnowledge or
searchExact instead); total is catalog metadata and needs no per-document citation.
```

### 3.5 propose* 工具（写入提案，始终注册）

**现状**：proposeEditNote 描述（proposeEditNote.ts:22-35）**已是英文、11 句、含 IMPORTANT caveat、含替代工具指引**，完全对齐 Anthropic 模板。proposeCreateNote / proposeAppendToNote 需核对是否同质量（本次未逐一读，落地时补核）。

**动作**：**保持现状**，仅核对 proposeCreateNote / proposeAppendToNote 是否达到 proposeEditNote 的质量基线，不足处补齐。这是 G6 的延伸。

### 3.6 默认关闭的工具（保留代码，不进默认工具面）

| 工具 | 处理 | 理由 |
|---|---|---|
| `searchNotes` (legacy) | prompt 残留代码（agenticPrompt.ts:11-78）**可清理**，但本次不动 | ipcHandlers 已不注册，`buildAgenticSystemPrompt` 的 knowledgeToolName 已固定 'searchKnowledge'，legacy prompt 是死代码 |
| `keywordSearchNotes` (BM25) | 描述已是英文（keywordSearchNotes.ts:5-10），保持；默认关闭不变 | 与 searchExact 语义重叠，searchExact 能证完备性、BM25 不能。Less-is-More 取向 |
| `assessEvidence` | 描述已是英文（assessEvidence.ts:4-8），保持；默认关闭不变 | "反思工具不做成独立工具"是后训练约定，默认关闭符合 |
| `queryNodes` | 已实现未注册；待节点表稳定后注册，注册时描述需改英文 | G8 |

---

## 4. system prompt 重构方案

### 4.1 当前结构问题（G4）

`SEARCH_KNOWLEDGE_V2_SYSTEM_PROMPT`（agenticPrompt.ts:80-105）三段平铺：
1. 角色 + 知识工具决策（9 条）
2. 回答与引用
3. 笔记写入

条件追加段（`buildAgenticSystemPrompt` line 157-209）把 getContext/keywordSearch/assessEvidence/catalog/queryNodes 的规则**编号续接**（10、11、12、13、14），导致"工具规则"和"行为约束"在编号上交错。

### 4.2 重构后的分段结构

```
[1] ROLE                          — 1 句角色定义
[2] TOOL ROUTING                  — 跨工具路由规则（何时用哪个、何时不用）
[3] RETRIEVAL DISCIPLINE          — searchKnowledge 专项规则（query 规划、不改写、不重复）
[4] EVIDENCE & CITATION           — 引用格式、术语逐字、多部分逐项、stale 降级
[5] COMPLETENESS & STOP           — 充分性≠完备性、预算、停止条件
[6] NOTE WRITING                  — propose* 分工与提案制
[7] CONDITIONAL TOOL RULES        — getContext/searchExact/listDocuments（按注册动态追加）
```

**关键变化**：
- **[2] TOOL ROUTING 上移**：把"何时用 searchKnowledge vs searchExact vs listDocuments vs getContext"的跨工具决策集中到顶部，不再散落在条件追加段的编号里。这是 G3 的 system-prompt 侧落地。
- **[5] COMPLETENESS & STOP 独立**：充分性≠完备性、预算耗尽语义、no_progress 停止，单独成段，不再混在"知识工具决策"里。
- **[7] CONDITIONAL**：仅当工具注册时追加其专项规则，且规则只讲"本工具的参数语义和 caveat"，不重复路由（路由已在 [2]）。

### 4.3 system prompt 语言策略

- **工具规则段 [2][3][7]**：改英文（与英文 tool description 一致，贴近训练分布）。
- **回答合成段 [4][6]**：保留中文。理由：回答合成规则大量涉及中文术语逐字保留、`[N]` 引用、多部分逐项回答等**面向中文输出**的约束，中文表达更精准，且这部分是"行为约束"而非"工具调用约定"，OOD 风险低。
- **角色段 [1]**：英文一句（"You are a personal knowledge base agent..."），贴近 OpenAI/Hermes 开场句式。

> 这个中英混排是有意为之：**工具调用层英文（对齐训练分布）+ 输出行为层中文（对齐中文输出质量）**。混排的 OOD 风险低于全中文工具描述，因为 system prompt 里语言切换在训练数据里有先例（多语言指令遵循）。

---

## 5. 落地路线图

> 本文档是 Proposal，以下为建议的实施顺序，另起实施任务执行。

### Phase 1：工具描述重写（最高 ROI，低风险）
- [ ] searchKnowledge / getContext / searchExact / listDocuments 的 `TOOL_DESCRIPTION` 改英文 + 补结构
- [ ] 上述工具的参数 `description` 补 `e.g.` 和默认值说明
- [ ] 核对 proposeCreateNote / proposeAppendToNote 是否达 proposeEditNote 质量基线
- [ ] 移除 per-tool description 里的跨工具路由句（G3）
- **风险**：低。描述是字符串常量，不改逻辑。可单测 `TOOL_DESCRIPTION` 快照。
- **验证**：跑现有 agentic RAG eval（`docs/rag/eval/`），对比改写前后的工具调用准确率、误调用率。

### Phase 2：system prompt 重构（中风险）
- [ ] 按 4.2 七段重构 `SEARCH_KNOWLEDGE_V2_SYSTEM_PROMPT` + `buildAgenticSystemPrompt`
- [ ] 工具规则段改英文，回答合成段保留中文
- [ ] 跨工具路由上移到 [2] TOOL ROUTING
- [ ] 清理 `AGENTIC_SYSTEM_PROMPT`（legacy searchNotes）死代码（G7），或保留但标注 deprecated
- **风险**：中。prompt 改动影响所有 agentic 路径。必须有 eval 回归。
- **验证**：同 Phase 1 eval + badcase 回归。

### Phase 3：返回值降噪（中风险，可选）
- [ ] searchKnowledge 输出降级 `retrievalMeta`/`execution.errors`
- [ ] 评估是否给 searchExact/listDocuments 加 `response_format` enum（concise/detailed）
- **风险**：中。改输出结构可能影响 finalAnswerGuard 和前端 tool-result 渲染。需同步检查 `generationClient.ts` 的 guard 逻辑和前端 chunk 处理。
- **前置**：Phase 1+2 稳定后再做。

### Phase 4：queryNodes 注册（低优先，待节点表）
- [ ] Tiptap 块级 UUID 稳定后，queryNodes 描述改英文并注册
- [ ] system prompt [7] 追加 queryNodes 专项规则
- **前置**：节点表地基（V2 文档 Phase 3）。

---

## 6. Do / Don't 速查

### Do
1. tool description 全英文，3-4 句，覆盖 define/trigger/negation/param/caveat。
2. 参数描述带 `e.g.` 示例和默认值；enum 列全；required 显式。
3. 跨工具路由放 system prompt 顶部 [TOOL ROUTING] 段，不放进 per-tool description。
4. 保持 search + read 两阶段；保持 searchKnowledge 确定性执行器边界。
5. 保持提案制写入；保持 EvidenceLedger 内部化；保持 finalAnswerGuard 硬兜底。
6. 工具数量守住 ≤10（当前 6），不轻易新增默认工具。
7. 回答合成规则（引用/术语/多部分）保留中文，对齐中文输出质量。

### Don't
1. 不要把工具描述改回中文（G1 回退）。
2. 不要在 tool description 里写"当 X 不可用时用本工具"这类跨工具路由（G3）。
3. 不要给推理模型在 description 塞大量 few-shot example（参数级 `e.g.` 可以）。
4. 不要把 citation 做成独立工具（保持 system prompt + ledger）。
5. 不要把 assessEvidence 默认开启（反思工具不做成默认工具面）。
6. 不要无限增加 maxSteps（information overload；当前 stepCountIs + 预算 + no_progress 是对的）。
7. 不要手写工具 JSON 进 system prompt（走 SDK `ai.tool()` 自动注入）。
8. 不要用 ReAct stopword 模板（本项目走原生 tool calling，本就不用，保持）。

---

## 7. 对齐证据索引

| 约定 | 来源 | 证据级别 |
|---|---|---|
| tool description 英文、3-4 句、含 trigger/negation | Claude define-tools；Anthropic "writing-tools-for-agents" | 强 |
| 对推理模型 few-shot example 伤性能 | OpenAI function-calling guide | 强 |
| 工具数量 < 20 | OpenAI function-calling guide | 强 |
| 工具数量退化量化（46->19） | arxiv 2411.15399 (Less-is-More) | 强 |
| search + read 两阶段 | Gemini Deep Research；Shannon；NVIDIA AIQ；Anthropic blog | 强 |
| 多轮检索有硬上限（depth↑准确率↓） | arxiv 2605.06635 | 强 |
| citation 不是独立工具 | arxiv 2605.06635（14 LLM agent 评测） | 强 |
| 何时用/何时不用写 system prompt | OpenAI function-calling guide | 强 |
| 跨工具路由不放 per-tool description | Hermes/ToolACE 数据集观察 | 社区经验 |
| 反思工具不做成默认工具 | ToolACE/Hermes 数据集观察 | 社区经验 |
| 走 SDK 自动注入工具定义 | OpenAI/Claude docs | 强 |

---

## 附录 A：与 V2 设计文档的关系

本文档**不修改** `search-knowledge-agentic-v2-design-2026-07-26.md` 定义的任何功能边界：
- searchKnowledge 的 V2 输入输出协议（queries/kPerQuery/contextTargets/budget）**不变**。
- EvidenceLedger / assessmentEngine / finalAnswerGuard 的代码级硬约束**不变**。
- 三种问答模式（agentic / forced-rag / no-rag）契约**不变**。

本文档只重设计**工具描述、参数描述、system prompt 结构、返回值信噪比**这些"面向模型后训练分布的接口层"，与 V2 的"确定性执行内核"正交。可视为 V2 文档第 7 节（工具协议）在"后训练对齐"维度的补充。
