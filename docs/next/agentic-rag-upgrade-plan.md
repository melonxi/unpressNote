# Chat / Grounded RAG / Agentic RAG 升级方案

版本：v0.2（产品与架构评审稿）  
日期：2026-07-24  
状态：Proposal，尚未进入实现  
相关设计：[基于 Tiptap 的个人知识库 Agent —— 检索系统设计方案](./tiptap-knowledge-agent-design.md)

---

## 0. 摘要与结论

本方案建议在**不引入全局 Router**的前提下，保留用户显式选择的三种模式，并升级它们背后的检索与编排能力：

1. **Chat** 继续是不访问知识库的普通对话模式。
2. **Grounded RAG**（当前 UI 中的 `forced-rag`）升级为“每轮必检索、基于统一证据基础设施回答”的确定性模式；它复用 query preparation、readiness、trace 与 citation 能力，并可在 direct path 内执行一次有界 auto-repair，但**不进入开放式工具循环**。
3. **Agent** 升级为受预算约束的多工具知识执行器：能够在语义检索、精确匹配、上下文展开、文档枚举和未来的结构节点查询之间自主组合工具，并保留当前需用户确认的笔记写入提案工具。Agent 的 `searchKnowledge` 默认只完成本次语义检索和自动证据评估，不在工具内部替 Agent 固定选择跨工具 fallback。

核心架构决策是把原先笼统的 **Knowledge Retrieval / Evidence Service** 明确拆为五个协作部分：

1. 共享的 Retrieval Primitives；
2. 权威 Evidence Assessment Engine；
3. 跨工具累积证据的 Evidence Ledger / Session；
4. 每次证据变化后自动更新并注入工具结果的 `evidenceState`；
5. 可选、只读的 `assessEvidence` 工具，以及不依赖 Agent 自觉调用的代码级最终 guard。

Grounded RAG 直接编排这些基础设施；Agent 的知识工具只是其上的原子 adapter。Adapter 之间没有固定串行关系，下一步调用哪个工具由 ReAct loop 根据 `evidenceState` 在硬预算和策略约束内决定。

本方案**不建议**用“强制调用一次 `searchNotes`、只开放这一个工具”的受限 Agent 直接替换 `forced-rag`。这种实现技术上可行，但会引入额外模型调用、工具调用兼容性、参数漂移和事件语义变化，且不能自然保持当前 Grounded RAG 的确定性边界。

---

## 1. 文档标记约定

为避免把建议误写成既有事实，本文使用以下标记：

- **[已验证]**：已通过当前仓库代码或现有项目文档确认。
- **[建议]**：本方案推荐的目标设计，当前尚未实现。
- **[待验证]**：需要通过实验、评测或产品决策确认。

除标记为“已验证”的内容外，本文均不代表当前产品已经具备对应能力。

---

## 2. 背景与问题

### 2.1 当前项目已经有三种用户可见模式

**[已验证]** 当前聊天界面提供以下模式：

- `agentic`：Agent；
- `forced-rag`：RAG；
- `no-rag`：纯聊天。

模式定义见 [`DocChatContent.vue`](../../src/components/AiAreaSubcomponents/AiBarSubcomponents/DocChatContent.vue)，发送分支见 [`docChatStore.js`](../../src/store/docChatStore.js)。这已经构成由用户明确控制的一级分流，不必再默认增加一个全局 Router 替用户猜测意图。

### 2.2 当前 Agent 已有较强的主检索能力，但工具空间仍窄

**[已验证]** 当前 Agent 的 `searchNotes` 已具备：

- 对话问题独立化与 multi-query preparation；
- hybrid retrieval、rerank、context expansion；
- evidence readiness 判定；
- query mismatch 或 ranking uncertain 时最多一次补救检索；
- `status`、`answerPolicy`、`trace`、`mustPreserveTerms`、citation 等结构化返回；
- 统一语料访问 session 与引用编号。

主要实现位于：

- [`searchNotes.js`](../../electron/aiGeneration/tools/searchNotes.js)
- [`adaptiveRagController.js`](../../electron/aiGeneration/tools/adaptiveRagController.js)
- [`prepareQueries.js`](../../electron/aiGeneration/tools/prepareQueries.js)
- [`evidenceReadiness.js`](../../electron/aiGeneration/tools/evidenceReadiness.js)

但当前 Agent 的可用语料工具存在明显边界：

- **[已验证]** `readNote` 和 `keywordSearchNotes` 受环境变量控制，默认关闭；
- **[已验证]** README 记录的 repair holdout 中，模型没有实际调用这两个工具，因此功能被有意阻止默认上线；
- **[已验证]** 尚无 `listDocuments`、`queryNodes`；
- **[已验证]** `keywordSearchNotes` 是 BM25 Top-K 检索，`k <= 10`，且可限制 `maxPerNote`，并不等价于穷举型 `searchExact`；
- **[已验证]** `readNote` 已支持目录、section 与游标分页，但尚不是以稳定 `node_id/chunk_id/doc_id + mode` 为统一入口的 `getContext`。

### 2.3 当前 forced-rag 与 Agent 的检索链路分叉

**[已验证]** 当前 `forced-rag` 每轮在 renderer 内执行：

```text
standaloneQuery
  → expandQuery
  → ragStore.performRAG(queries, k=5, noteId)
  → toEvidenceList
  → buildGroundedMessages
  → 无工具的最终流式生成
```

它不会调用 `searchNotes` 工具，也不会产生 Agent `tool-call/tool-result` 事件。

**[已验证]** 当前 Agent 则在 Electron 主进程构造工具，通过 Vercel AI SDK 多步 loop 调用 `searchNotes`。`searchNotes` 默认进入 adaptive evidence-gated 流程，并可能执行一次补救检索。

因此两种模式虽然最终都可能调用同一个 `ragVector.performRAG()`，但 query preparation、readiness、返回协议、trace 与后续编排能力并非单一实现源，存在继续漂移的风险。

### 2.4 “充分性”和“完备性”尚未形成完整产品契约

新设计稿最值得采纳的原则是：

- 语义 Top-K 可以帮助判断“当前证据是否足够回答”；
- 语义 Top-K 无法证明“是否找遍全部内容”；
- “所有 / 哪些 / 一共几个”等问题必须转成可枚举的封闭世界查询。

**[已验证]** 当前项目能对 evidence readiness 做较成熟判断，但尚无文档清单枚举与结构节点表，现有精确搜索也不是完整穷举。因此当前系统不能可靠承诺结构化或文档级问题的完备性。

### 2.5 为什么不优先引入全局 Router

全局 Router 可在直答、单次检索、枚举和 Agent loop 之间自动分流，但会新增一层影响正确性的分类决策。对于当前单用户 dogfooding 产品，已有显式模式切换，优先补齐共享检索服务和工具地基，收益更直接、风险更可控。

**[建议]** 第一阶段不增加 LLM Router。只保留两类轻量策略：

1. 用户选择模式，作为 coarse routing；
2. 对完备性声明执行代码级 guard，而不是让模型仅凭提示词保证。

---

## 3. 目标与非目标

### 3.1 目标

1. 让 Chat、Grounded RAG、Agent 三种模式具有清晰、可测试的产品契约。
2. 统一 Agent 和 Grounded RAG 的 query preparation、检索、readiness、trace、citation 与降级策略。
3. 让 Agent 能根据任务类型选择不同知识工具，而不是只依赖一次语义 Top-K。
4. 将“证据充分”与“结果完备”作为两个独立状态表达和验收。
5. 将工具调用次数、底层检索次数、时间、token、重复调用与数据范围约束写入代码。
6. 保留当前笔记写入“只生成提案、用户确认后执行”的安全边界。
7. 为后续稳定节点引用、点击定位和结构化枚举留下明确演进路径。

### 3.2 非目标

1. 本阶段不引入全局 LLM Router。
2. 本阶段不引入 LangGraph、多智能体或新的工作流框架。
3. 不用 Agent tool loop 替代所有确定性检索路径。
4. 不在没有节点表、`total/truncated` 或完整扫描证明时宣称“已找全”。
5. 不直接照搬设计稿中的固定绝对分数阈值。
6. 不取消用户对笔记写入提案的确认步骤。
7. 本文不定义 UI 视觉重构，仅定义模式语义、服务边界和必要的状态展示。

---

## 4. 当前行为与差距

| 模式/能力 | 当前行为（已验证） | 主要差距 |
|---|---|---|
| Chat / `no-rag` | 发送聊天历史和当前问题；不提供检索工具或 evidence | 产品边界基本清晰；需用测试防止未来误接知识工具 |
| forced-rag | 每轮固定 rewrite、expand、Top-5 RAG、grounded prompt | 未复用 Agent 的 adaptive readiness/repair；与 Agent 证据协议可能漂移 |
| Agent / `agentic` | 模型决定是否调用 `searchNotes`；外层默认最多 6 steps | 主检索强，但 exact/context 默认关闭；无文档枚举和节点查询；缺少完整的收益递减与总 token 预算 |
| `searchNotes` | hybrid + multi-query + readiness + 最多一次 adaptive repair | readiness 后会在工具内部固定选择 second-search 或 cross-rerank；这适合 direct Grounded policy，但不应原样成为目标 Agent policy；内部检索次数尚未统一计入全局预算 |
| `keywordSearchNotes` | BM25 Top-K，支持 terms、pathPrefix、noteId | 不是完整字面扫描；无 `total_hits/truncated`；不能承担完备性承诺 |
| `readNote` | 授权 noteId 后返回 TOC、section 或分页正文 | 默认关闭；引用入口仍以 noteId/sectionId 为主；缺稳定 node/chunk 定位统一协议 |
| `listDocuments` | 未实现为 Agent 工具 | 缺少文档级封闭世界入口；renderer Dexie 与 main tool 的数据所有权需设计 |
| `queryNodes` | 未实现 | 缺稳定块级 UUID、结构化序列化器和节点表 |
| 引用 | 当前 evidence 有 `citationId/noteId/chunkId/headingPath`，UI 可展示 trace | `chunkId` 含 `chunkIndex + contentHash`，编辑后不等价于稳定 node 引用；尚不能点击定位到稳定块 |

### 4.1 当前检索分数不能直接采用设计稿阈值

**[已验证]** 当前检索链中同时存在 distance、RRF、heuristic rerank 与 cross-encoder score。readiness 阈值是 strategy-specific，并通过脚本校准。设计稿中的 `> 0.7`、`0.4–0.7` 仅能作为产品表达示意，不能未经校准直接写入当前实现。

**[建议]** 对 Agent 暴露统一的 `readiness`、`answerPolicy` 和经过定义的 confidence，而不是要求模型自行解释不同 retriever 的原始 score。

---

## 5. 目标架构

```mermaid
flowchart TB
    U["用户显式选择模式"] --> C["Chat Orchestrator"]
    U --> G["Grounded RAG Orchestrator（direct path）"]
    U --> A["Agent Orchestrator（ReAct loop）"]

    C --> LLM["文本生成模型"]

    A --> TL["受预算约束的 Tool Loop"]
    TL --> SK["searchKnowledge adapter"]
    TL --> SE["searchExact adapter"]
    TL --> GC["getContext adapter"]
    TL --> LD["listDocuments adapter"]
    TL --> QN["queryNodes adapter（后续）"]
    TL --> AS["assessEvidence（可选、只读）"]
    TL --> PA["Proposal Action Tools"]

    G --> RP["Retrieval Primitives"]
    SK --> RP
    SE --> RP
    GC --> RP
    LD --> KR["Knowledge Repository"]
    QN --> NI["Node Index（后续）"]

    RP --> EL["Evidence Ledger / Session"]
    KR --> EL
    NI --> EL
    EL --> AE["Evidence Assessment Engine（权威内核）"]
    AS --> AE
    AE --> ES["自动 evidenceState"]
    ES --> TL

    ES --> GB["Grounded Answer Builder"]
    ES --> AB["Agent Answer Generation"]
    GB --> FG["代码级 Final Guard"]
    AB --> FG
    FG --> LLM
```

### 5.1 一级分流：用户选择，不新增全局 Router

三种模式由用户明确选择。系统不额外调用一个模型来决定整轮进入哪条产品路径。

**[建议]** 只有以下场景可以使用确定性 policy：

- 请求包含“所有 / 哪些 / 一共几个”等完备性意图，且最终回答试图作完整性声明；
- 请求涉及 task、table、code block、link、mention 等结构节点；
- 当前工具结果带 `truncated: true` 或缺少 `total`。

此 policy 不负责生成答案，只负责阻止错误的完备性承诺或要求使用封闭世界工具。

### 5.2 Retrieval Primitives：共享检索基础能力

**[建议]** 在 Electron 主进程抽取共享的原子检索能力。概念接口如下：

```ts
retrieve({
  question,
  history,
  scope,
  strategy,      // semantic | hybrid | exact | context | enumerate
  options,
  budget,
  signal,
}) => {
  evidence,
  rewrittenQuery,
  expandedQueries,
  trace,
  attempts,
  scope,
  total,
  returned,
  truncated,
}
```

Retrieval Primitives 负责：

1. query preparation；
2. hybrid / multi-query retrieval；
3. rerank 与 context expansion；
4. exact、document、node 等未来检索实现；
5. trace、耗时、retrieval attempts 和降级原因；
6. abort、deadline 与 scope enforcement。

它不负责：

- 判断跨工具累计证据是否足以回答；
- 根据 readiness 自动替 Agent 选择另一个工具；
- 决定用户选择哪种聊天模式；
- 直接写入笔记；
- 在没有穷举证据时宣称结果完整；
- 将检索工具事件伪装为 Agent 行动事件。

`searchKnowledge`、`searchExact`、`getContext`、`listDocuments` 和 `queryNodes` 都是这些原子能力之上的 adapter。它们可以由 Agent 以任意有效顺序组合，不构成固定的 `searchKnowledge → searchExact → getContext` 串行流水线。

### 5.3 Evidence Assessment Engine：权威评估内核

**[建议]** 将 readiness / sufficiency 从具体 tool adapter 中抽成唯一权威实现：

```ts
assessEvidenceState({
  question,
  subgoals,
  ledger,
  policy,        // agent-search | adaptive-grounded | single-pass
  budget,
  signal,
}) => {
  status,        // sufficient | partial | no_evidence
  aspectCoverage,
  missingAspects,
  completeness,
  answerPolicy,
  suggestedNextActions,
  stopReason,
  confidence,
  assessmentTrace,
}
```

评估内核负责：

- 复用当前 strategy-specific readiness heuristic；
- 在确定性 fast path 无法判断时，选择性调用有界 LLM judge；
- 按问题或子目标给出证据覆盖与缺口；
- 区分 sufficiency 与 completeness；
- 给出 `answerPolicy`、停止原因和候选下一动作；
- 将 judge 次数、token、deadline 与配置 fingerprint 计入 trace。

评估内核只描述证据状态，不执行检索工具。`suggestedNextActions` 是 Agent 的决策输入，不是固定控制流。

**[建议]** LLM judge 不能证明完备性。完备性只能由 scope 匹配且带有 `total/returned/truncated` 的穷举型工具结果，经代码确定性计算得出。

### 5.4 Evidence Ledger / Session

**[已验证]** 当前 `corpusAccessSession` 已提供授权 noteId、全局 citation counter 和 follow-up budget，但尚未保存跨工具累计 evidence 或 aggregate readiness，可作为演进基础。

**[建议]** 目标 session 至少记录：

- 用户选定的知识库范围；
- 已授权的 doc/note/node 引用；
- 全局 `citationId`；
- 外层工具调用数；
- 工具内部实际 retrieval attempts；
- 累计 token、wall-clock、单工具超时；
- 已执行 query/filters 的规范化 hash；
- 每轮新增文档、节点、实体与候选池变化；
- `total/returned/truncated`；
- 是否具备作完备性声明的依据。

Ledger 是一次用户请求内的可信状态源。模型不能自行提交 evidence、citation 或 completeness proof；所有内容必须来自受控 adapter 的执行结果。

### 5.5 自动 `evidenceState` 更新

**[建议]** 每个会改变证据集合的知识工具完成后，host 必须自动执行：

```text
工具执行
  → evidence/trace 写入 Ledger
  → Assessment Engine 基于最新 Ledger 评估
  → 工具结果附带统一 evidenceState
  → 返回 ReAct loop
```

因此 Agent 不调用额外评估工具，也能得到可信的当前状态。自动评估不得自行调用下一个知识工具；Agent 可以根据 `missingAspects`、`completeness` 和 `suggestedNextActions` 自主选择 `searchExact`、`getContext`、`listDocuments`、`queryNodes`、改写后的 `searchKnowledge`，或停止作答。

建议的 `evidenceState` 至少包含：

- `sessionVersion`；
- `status` 与 `answerPolicy`；
- `aspectCoverage[]` 及其 `citationIds`；
- `missingAspects[]`；
- `completeness.required/proven/proof/truncated`；
- `suggestedNextActions[]`；
- `stopReason`；
- 剩余工具、retrieval、judge、token 与时间预算。

### 5.6 `assessEvidence`：可选、只读的 Agent 工具

**[建议]** 提供 `assessEvidence` 作为 Agent 可见的一等能力，但不把它设为每次检索后必须调用的固定步骤。

适用场景：

- 多个工具结果需要汇总；
- 问题被拆成多个子目标；
- Agent 改变了回答目标或希望复核仍缺哪些证据；
- 最终回答前需要查看聚合状态。

约束：

- 只读取当前 session Ledger，不接受模型传入的原始 evidence；
- 可接受 `goal/subgoals/focus`，不能修改 scope；
- 不检索、不读文档、不自动执行下一工具；
- 不消耗语料访问次数，但 LLM judge 消耗必须计入 token、judge 和 deadline 预算；
- 按 `sessionVersion + goal hash` 缓存，避免重复评估；
- 返回 `evidenceState`，不生成最终事实答案。

将评估完全依赖为显式工具存在两个风险：模型可能跳过，也可能反复调用。因此它是自动状态更新的补充，不是安全边界的唯一实现。

### 5.7 代码级 Final Guard

**[建议]** 最终回答生成前或生成后必须由代码执行独立校验，即使 Agent 从未调用 `assessEvidence`：

- 引用 ID 必须来自当前 Ledger，且 scope 合法；
- Grounded RAG 的事实回答必须符合 `answerPolicy`；
- “所有 / 全部 / 一共 / 没有任何 / 只有这些”等完整性声明必须有匹配范围的 exhaustive proof，且 `truncated=false`；
- 达到预算或连续无新增证据时，不得继续隐式检索；
- 校验失败时降级为 supported-parts-only、明确不完整，或拒答。

Final Guard 不是 Router，也不替 Agent 规划工具；它只阻止违反产品契约的输出。

### 5.8 Adapter 与单一事实源

**[建议]** 以下逻辑必须只存在一个权威实现：

- query preparation；
- retrieval primitives；
- evidence schema；
- Ledger mutation；
- readiness、sufficiency 与 answerPolicy；
- completeness proof；
- citation 映射；
- trace schema；
- scope 与预算统计。

Agent tool adapter 只负责参数校验、调用原子能力、登记 Ledger 和返回标准结果；不得各自复制 assessment 或擅自串联其他工具。Grounded RAG 是 direct orchestrator，可以在其模式 policy 内组合同一套能力。

---

## 6. 三种模式的产品边界

### 6.1 Chat

产品承诺：快速、普通的模型对话。

- 不读取本地知识库；
- 不初始化或调用知识工具作为回答的一部分；
- 使用模型自身知识与当前聊天上下文；
- 不展示 RAG、Agent 或 citation 标记；
- 不得暗示答案来自用户笔记。

适用：闲聊、翻译、通用知识、通用编程问题。

### 6.2 Grounded RAG（当前 `forced-rag`）

产品承诺：每轮都先在选定知识范围中检索，并只基于获得的证据回答。

- 每轮必调用共享 Retrieval Primitives、Ledger 与 Assessment Engine；
- 默认使用 adaptive-grounded policy，可有最多一次有界补救；
- 不进入开放 tool loop；
- 不开放 proposal action tools；
- 无证据时明确回答未知或未找到；
- 关键事实必须有 citation；
- 仍兼容只支持普通文本生成、不能可靠 tool calling 的模型；
- UI 可展示 retrieval trace，但事件类型应是 retrieval progress/trace，而不是 Agent tool-call。

适用：明确要从笔记取证、总结、核对、追溯来源的查询。

**[待决策]** 产品名称是否从“强制 RAG”调整为“基于笔记”或“Grounded”，以突出证据约束而不是内部技术名。

### 6.3 Agent

产品承诺：在用户授权范围和硬预算内，自主选择工具完成知识检索与受审行动。

- 知识库相关任务由模型选择适当工具；
- 每个证据工具返回自动更新的 `evidenceState`；
- 可以根据 `evidenceState` 任意组合知识工具、展开上下文或限定范围，adapter 不预设固定顺序；
- 多工具或多子目标场景可选调用只读 `assessEvidence`；
- 能区分语义充分性与封闭世界完备性；
- 可以提出创建、追加、编辑笔记的结构化提案；
- 所有写操作仍需用户确认；
- 达到预算或收益递减条件时必须停止；
- 未找到证据时不能把通用知识伪装成笔记内容。

适用：多跳、比较、综合、时间线、跨文档分析、检索后整理或提出笔记变更。

### 6.4 模式契约矩阵

| 契约 | Chat | Grounded RAG | Agent |
|---|---:|---:|---:|
| 每轮必检索 | 否 | 是 | 否，由任务与工具规则决定 |
| 开放多步工具循环 | 否 | 否 | 是 |
| 可使用语义检索 | 否 | 是 | 是 |
| 可使用穷举型工具 | 否 | 由 direct policy 调用 | 是 |
| 可阅读全文/章节 | 否 | 仅由服务内部受控展开或后续阶段支持 | 是，需授权与预算 |
| 可提出笔记写入 | 否 | 否 | 是，必须人审 |
| 可用通用知识补答 | 是 | 否 | 仅在明确区分“非笔记信息”时允许 |
| 要求 citation | 否 | 是 | 使用知识证据时是 |
| 依赖模型 tool calling | 否 | 否 | 是 |
| readiness 后自动选择下一工具 | direct policy 可做一次有界补救 | direct policy 可做一次有界补救 | 否，由 ReAct loop 选择 |

---

## 7. Agentic RAG 工具组合

### 7.1 `searchKnowledge`：主语义检索

当前映射：由 `searchNotes` 演进。

职责：

- 处理“是什么 / 为什么 / 怎么做 / 比较 / 总结”等开放式知识问题；
- 返回 Top-K evidence、trace，以及 host 自动生成的 `evidenceState`；
- 明确 `sampled: true` 或等价字段，声明不保证穷举；
- 支持固定的服务端 scope 与可选 doc 集合过滤；
- 在 `agent-search` policy 下默认不依据 readiness 自动执行 second-search，也不自动跨到其他 adapter；下一动作由 ReAct loop 决定。

**[建议]** 模型可以提供 query，但不能覆盖 UI 授权的 scope。`k` 和过滤器应有服务端上限。

### 7.2 `getContext`：上下文展开

当前映射：由 `readNote` 演进。

目标模式：

- `outline`：标题树；
- `section`：目标章节；
- `full_doc`：分页全文。

安全要求：

- 只能访问本次 session 已授权的 doc/note，或用户明确选定的范围；
- 返回 `truncated/hasMore/nextCursor`；
- 工具结果继续进入统一 citation namespace；
- 不允许无目的遍历大量全文。

**[已验证]** 当前 `readNote` 已有 TOC、section、cursor、授权 noteId 和分页基础，可优先复用。

### 7.3 `searchExact`：真正的字面穷举

当前映射：不能直接等同于 `keywordSearchNotes`，需扩展实现。

目标职责：

- 字符串、大小写敏感与可选正则匹配；
- 支持范围过滤；
- 返回所有命中或明确截断；
- 输出 `totalHits/returned/truncated`；
- 对“该字面词的所有命中”提供可验证的封闭世界语义。

**[待验证]** 当前 BM25 index 是否适合承担完整字面扫描，或应建立独立全文/倒排接口。若不能保证遍历全部语料，不得复用 `searchExact` 名称。

### 7.4 `listDocuments`：文档级封闭世界入口

目标职责：

- 按标题、标签、日期、类型、知识库状态等列出文档；
- 返回 `total/returned/truncated`；
- 支持后续将 doc 集合交给 `searchKnowledge`；
- 默认排除垃圾箱和未加入知识库的笔记。

**[待决策]** 当前 note metadata 主要由 renderer 的 Dexie 管理。需要定义主进程可用的只读 repository/IPC，而不是让工具绕过现有数据所有权边界。

### 7.5 `queryNodes`：结构节点查询

目标职责：对 taskItem、table、codeBlock、heading、link、mention、image 等结构节点做可枚举查询。

前置条件：

1. Tiptap 块级稳定 UUID；
2. 未知自定义 node 的序列化告警；
3. 节点表及增量更新；
4. `total/returned/truncated`；
5. node citation 到编辑器定位的协议。

**[已验证]** 当前 chunk metadata 包含 `noteId/chunkId/chunkIndex/headingPath/blockType/contentHash`，但没有稳定 `node_ids[]`。因此 `queryNodes` 应晚于地基迁移。

### 7.6 Proposal Action Tools

保留当前：

- `proposeCreateNote`；
- `proposeAppendToNote`；
- `proposeEditNote`。

边界不变：只生成结构化提案，不直接写入；用户确认后才执行。

**[建议]** 将“知识工具预算”和“行动工具预算”分开统计，避免多轮检索耗尽后无法提交提案，或行动工具挤占必要的取证预算。

---

## 8. 充分性与完备性原则

### 8.1 充分性

问题：现有 evidence 是否足够支持当前回答？

可使用：

- semantic/hybrid Top-K；
- readiness heuristic；
- 有界 LLM judge；
- 一次 query repair 或 cross-rerank；
- `getContext(section)` 补足残缺上下文。

允许的 answerPolicy：

- `answer_from_evidence`；
- `answer_supported_parts_only`；
- `abstain_no_evidence`。

### 8.2 完备性

问题：是否已经找到范围内的全部结果？

只有满足以下条件之一才能作完备性声明：

- `listDocuments` 对明确范围完整枚举且 `truncated=false`；
- `searchExact` 完整扫描且 `truncated=false`；
- `queryNodes` 对明确 node 类型与过滤条件完整枚举且 `truncated=false`；
- 其他未来工具能提供等价的闭集证明。

`searchKnowledge` 无论分数多高，都只能证明相关性和回答充分性，不能单独证明完备性。

### 8.3 代码级完备性 guard

**[建议]** 当问题或答案包含“所有 / 全部 / 一共 / 没有任何 / 只有这些”等强完备性断言时：

1. 检查 session 是否存在 exhaustive evidence；
2. 检查对应工具范围是否覆盖用户问题；
3. 检查 `truncated=false`；
4. 不满足时，强制改为“基于当前检索到的内容”或拒绝完整性结论。

该 guard 是最终生成前或生成后的验证器，不是一个新的全局 Router。

---

## 9. Agent 编排与硬约束

### 9.1 预算所有权

设计稿提出 Agent loop 最多 6 次调用。当前 Agent 已有默认 `stepCountIs(6)`，但还需要统一统计工具内部的 adaptive retrieval 与 judge 成本。

**[建议]** 同时设置：

- 最大外层 Agent steps；
- 最大语料工具调用数；
- 最大底层 retrieval attempts；
- 最大全文/章节展开次数；
- 总 wall-clock deadline；
- 单工具 timeout；
- 总 token budget；
- 最大 evidence 字符/token 数；
- proposal tools 单独的行动预算。

具体数值应基于评测和 dogfooding 决定，不能只从设计稿复制。

### 9.2 停止条件

满足任一条件应停止继续检索：

1. `answerPolicy=answer_from_evidence` 且无完备性缺口；
2. 达到硬预算；
3. 同一规范化 query + filters 被重复提交；
4. 连续两次没有新增文档、节点、实体或有效 evidence；
5. exhaustive 工具已经完整覆盖请求范围；
6. 用户取消或请求超时。

### 9.3 模式策略边界与“双重自治”

当前 `searchNotes` 内部已有 adaptive repair，未来外层 Agent 也能换工具。若不统一预算，可能出现：

```text
Agent 重试 searchKnowledge
  × 每次 searchKnowledge 内部又做 initial + fallback
  × readiness judge
  × getContext / searchExact
```

**[建议]**：

- `agent-search`：`searchKnowledge` 完成本次语义检索并触发自动 assessment，默认不依据 readiness 自动执行 second-search 或调用其他 adapter；下一动作由 ReAct loop 决定；
- `adaptive-grounded`：没有开放 tool loop，可在 direct orchestrator 内保留最多一次有界 auto-repair；
- multi-query、hybrid 和基础 rerank 可作为一次原子检索的内部实现，但其实际 attempts 仍须写入 Ledger 并计入总预算；
- 每个工具返回自动 `evidenceState`；`suggestedNextActions` 只提供候选，不直接执行；
- 外层对同一问题优先换工具或改变 query，不得原样重复检索。

### 9.4 数据范围与授权

- UI 选择的 note/doc scope 是服务端硬边界；
- 模型不能通过工具参数扩大 scope；
- `getContext` 只能读取搜索已授权或用户明确选中的文档；
- 垃圾箱、未加入知识库内容默认不可检索；
- 所有写工具继续走提案协议。

---

## 10. 为什么不以受限 Agent 直接替代 forced-rag

“只开放 `searchNotes`，并强制调用一次”技术上可实现，但不适合作为当前 forced-rag 的直接替换方案。

### 10.1 产品语义不完全等价

当前 forced-rag 的承诺是应用确定性地先检索，再让模型回答。受限 Agent 则需要模型先生成工具调用和参数，控制权部分转移给模型。

### 10.2 增加一次模型 round trip

受限 Agent 至少包含：

```text
模型生成 searchNotes tool call
  → 执行 searchNotes
  → 模型基于 tool result 生成答案
```

当前 direct Grounded RAG 不需要“为了决定工具参数而调用模型”的额外 Agent step。query rewrite/expand 本身是否调用模型是另一层成本。

### 10.3 provider 兼容性下降

当前产品支持 OpenAI-compatible 与 Anthropic BYOK endpoint。普通 Grounded RAG 只要求文本生成；受限 Agent 要求模型和兼容 endpoint 正确实现 forced tool choice 与多步 tool result 协议。

**[待验证]** 不同 BYOK provider 对强制工具调用的兼容性与错误行为。

### 10.4 检索参数会发生漂移

当前 `searchNotes` schema 允许模型提供 `query`、`k`、`noteId`。而 forced-rag 当前固定 `k=5`，scope 来自 UI。若直接替换，必须额外移除或覆盖模型对范围和参数的控制，否则无法保持产品契约。

### 10.5 “一次工具调用”不等于“一次检索”

`searchNotes` 默认 adaptive path 可能执行 initial retrieval 和一次 fallback。强制一次 `searchNotes` 只能限制外层 tool call 数，不能自然限制底层检索次数。

### 10.6 事件与 UI 含义变化

受限 Agent 会产生 `tool-call/tool-result`，用户会把它理解为 Agent 主动行动。Grounded RAG 的检索是产品固定步骤，更适合独立的 retrieval trace/progress，而不是伪装成 Agent 事件。

### 10.7 推荐替代方案

共享核心，不共享外层编排：

- Grounded RAG → direct `KnowledgeRetrievalService`；
- Agent → `searchKnowledge` tool adapter → 同一 `KnowledgeRetrievalService`。

---

## 11. 分阶段迁移路径与验收标准

### Phase 0：模式契约与评测基线

目标：在重构前固定行为边界和可比较基线。

工作项：

- 为 Chat、Grounded RAG、Agent 增加模式契约测试；
- 固定当前 retrieval、agentic answer、citation、negative/holdout 报告；
- 增加完备性问题分组：文档枚举、字面命中、结构节点、知识库确实没有；
- 记录每轮外层 steps、底层 retrieval attempts、judge calls、token 和延迟。

验收标准：

- Chat 测试证明不触发知识检索；
- Grounded RAG 测试证明每轮必检索且不产生 Agent tool-call；
- Agent 测试证明搜索由工具路径触发；
- negative 样本在无证据时不以通用知识伪装成笔记内容；
- 形成可重复运行的基线报告。

### Phase 1：抽取共享 Evidence 基础设施，升级 Grounded RAG

目标：消除两套检索编排的核心分叉。

工作项：

- 从 `searchNotes/adaptiveRagController` 抽取 Retrieval Primitives 与权威 Assessment Engine；
- 将 `corpusAccessSession` 扩展为 Evidence Ledger / Session；
- 定义稳定的 evidence、`evidenceState`、trace、attempts 和 citation schema；
- 保留 `searchNotes` 作为 tool adapter；
- 新增 direct IPC，供 Grounded RAG 调用共享基础设施；
- Grounded RAG 继续用 grounded answer builder，禁止开放 tool loop；
- 为 direct path 定义 retrieval trace/progress 事件。

验收标准：

- adapter 与 direct caller 在相同输入、scope、policy 下得到同构 evidence 与 `evidenceState`；
- 每次 evidence 变化后自动更新 Ledger 与 `evidenceState`；
- Grounded RAG 使用 adaptive evidence-gated 流程，最多一次有界补救；
- Grounded RAG 不产生 Agent tool-call/tool-result；
- 即使没有显式调用 `assessEvidence`，final guard 仍能阻止无依据引用和完备性声明；
- citation validation、取消、超时和无证据路径可测试；
- 现有核心 retrieval 指标不低于重构前基线。具体允许波动阈值在实施前确定。

### Phase 2：扩展 Agent 工具组合

目标：让 Agent 能处理语义检索失配、长文上下文和文档级枚举。

工作项：

- 将 `readNote` 收敛为 `getContext` 协议的第一版；
- 将现有 keyword 能力重构为可报告 `total/truncated` 的 `searchExact`，或建立新的完整字面检索实现；
- 建立只读 `listDocuments` repository/tool；
- 注册可选、只读的 `assessEvidence`，只读取当前 Ledger；
- 更新 Agent prompt、tool description 与 session policy；
- 增加 duplicate query、scope、收益递减和总预算约束；
- 按工具逐个通过 holdout 后再默认开放。

验收标准：

- `getContext` 只能读取授权文档，能正确报告分页与截断；
- `searchExact` 的 `totalHits/returned/truncated` 与确定性扫描结果一致；
- `listDocuments` 正确排除垃圾箱和未加入知识库内容；
- Agent 在分层测试中能区分概念、精确词、上下文展开和文档枚举；
- `agent-search` 下 `searchKnowledge` 不会依据 readiness 在内部自动选择下一工具；Agent 可按任务任意合法组合 adapter；
- Agent 不调用 `assessEvidence` 时仍能从每个知识工具结果获得自动 `evidenceState`；调用时能聚合多工具、子目标证据且不会触发检索；
- 同一 query 原样重发被代码拦截；
- 达到预算后停止，并基于已有证据保守回答。

**[待决策]** 每类工具调用正确率、faithfulness、延迟和 token 的上线阈值。

### Phase 3：稳定节点地基与 `queryNodes`

目标：获得 Tiptap 结构化数据的封闭世界查询与稳定引用。

工作项：

- 为块级节点增加稳定 UUID；
- 建立按 node 类型序列化与未知 node 告警；
- 建立 node table 与增量更新；
- 实现 `queryNodes`；
- citation 增加 `node_ids[]`；
- 前端支持点击引用定位与临时高亮；
- 设计旧 chunk citation 的迁移/兼容策略。

验收标准：

- 普通文本编辑、段落插入和相邻块变化后，未被删除节点的 ID 保持稳定；
- task/table/code/link 等节点查询结果与 Tiptap 文档确定性遍历一致；
- `total/returned/truncated` 正确；
- citation 可定位到当前文档中的对应节点；
- 自定义未知 node 不静默丢失，必须被记录或明确标为未索引。

### Phase 4：dogfooding、观测与是否需要 Router 的复评

目标：基于真实数据验证成本与模式选择，而不是提前引入复杂编排。

工作项：

- 记录匿名化的工具选择、attempts、停止原因、readiness、citation 与用户反馈；
- 回看 badcase，区分索引、工具描述、编排、模型和 UI 问题；
- 评估 Agent 平均工具调用数、p50/p95 延迟、token 与失败率；
- 只有当用户频繁选错模式或成本明显不可控，才重新评估轻量 Router。

验收标准：

- 三种模式的实际行为与产品契约一致；
- Agent 成本与延迟在预先确定的预算范围内；
- 完备性问题没有仅凭 semantic Top-K 作完整性结论；
- Router 复评基于真实数据，而非架构偏好。

---

## 12. 验收指标框架

### 12.1 正确性

- retrieval Hit@K、Recall@K、MRR；
- answer faithfulness；
- citation valid rate 与 citation coverage；
- negative abstention；
- 多部分问题覆盖率；
- exact/node/document 枚举的 completeness recall。

### 12.2 Agent 行为

- 应调用工具时的调用率；
- 不应调用时的克制率；
- 工具选择正确率；
- duplicate query 拦截次数；
- 每轮新增 evidence 比率；
- 预算终止、收益递减终止与正常充分性终止的分布。

### 12.3 性能与成本

- query preparation、retrieval、rerank、judge、generation 分阶段耗时；
- 总 wall-clock p50/p95；
- 外层 model steps；
- 内部 retrieval attempts；
- prompt/completion/total tokens；
- 本地模型冷启动与索引状态影响。

### 12.4 产品体验

- 用户模式切换率；
- 用户对答案来源的理解；
- citation 点击率；
- 无证据回答后的后续行为；
- proposal 接受、拒绝与执行失败情况。

具体数值门槛应在 Phase 0 根据现有基线和真实设备性能确定。

---

## 13. 风险与缓解

| 风险 | 说明 | 缓解 |
|---|---|---|
| 工具选择失败 | 工具越多，模型越可能不用、误用或重复调用 | 分阶段开放；精简 description；分层 holdout；代码级 completeness guard |
| 双重重试导致成本放大 | 当前 tool 内 adaptive repair 与目标 Agent 外层换工具叠加 | Agent policy 默认关闭 readiness 驱动的内部 second-search；Grounded 才保留有界 repair；所有 attempts 计入统一预算 |
| 完备性幻觉 | semantic Top-K 被误当成全量结果 | exhaustive schema；`total/truncated`；最终完整性验证器 |
| provider 工具兼容性 | BYOK endpoint 对 tool calling 支持不一致 | Grounded RAG 保持 direct path；Agent 做能力检测与清晰报错 |
| 引用不稳定 | 当前 chunk ID 随 chunkIndex/contentHash 变化 | Phase 3 稳定 node ID；迁移期保留 chunk citation 兼容 |
| 索引陈旧 | 编辑后索引未更新导致引用旧内容 | 明确 freshness；增量更新；回答/trace 暴露索引状态 |
| 数据所有权越界 | renderer Dexie 与 main tool 对文档元数据访问边界不清 | 只读 repository/IPC；scope enforcement；禁止工具直接写数据库 |
| Prompt 不是硬约束 | 模型可能忽略停止或引用规则 | 预算、重复拦截、scope、完备性和引用验证写入编排层 |
| Grounded/Agent 再次漂移 | 两个入口长期产生不同 evidence/readiness | 共享 Retrieval Primitives、Assessment Engine、Ledger schema 和阈值版本；增加契约测试 |
| UI 认知混乱 | RAG trace 与 Agent tool-call 含义混用 | 使用不同事件与标识；明确“固定检索”和“Agent 行动” |
| 节点迁移风险 | 为现有 Tiptap 内容补 UUID 可能影响存储和编辑 | 版本化 migration、备份、幂等测试、旧数据兼容与回滚方案 |

---

## 14. 待决策项

1. `forced-rag` 的用户名称是否改为 Grounded / 基于笔记。
2. Grounded RAG 默认使用 adaptive-grounded，还是保留 single-pass 性能档。
3. `agent-search` 是否把同 query 的 cross-rerank 视为原子检索内部实现；Grounded auto-repair 次数及所有 attempts 如何折算总预算。
4. Agent 是否允许对纯通用问题直接回答，还是应严格定位为知识库任务模式。
5. `getContext` 第一版是否只接受 noteId/sectionId，还是同步支持 chunkId。
6. `searchExact` 使用现有 keyword index 扩展，还是建立独立完整字面索引。
7. `listDocuments` 的主数据源与 main/renderer repository 边界。
8. 块级 UUID 的覆盖 node 类型、迁移时机与旧引用兼容周期。
9. citation validation 是仅记录、自动重试，还是在关键事实无引用时阻断输出。
10. 工具调用、retrieval attempts、token、字符数和 wall-clock 的默认预算。
11. 何种评测结果足以将 `readNote/searchExact/listDocuments` 默认开放。
12. 是否需要向用户展示 readiness、截断状态与“结果可能不完整”的显式 UI。
13. 在什么真实指标触发条件下重新考虑轻量 Router。

---

## 15. 已验证事实与待验证假设清单

### 15.1 已验证事实

- UI 已有 Agent、RAG、纯聊天三种模式。
- forced-rag 直接调用独立 RAG 函数，不调用 `searchNotes` 工具。
- forced-rag 最终生成没有 Agent tools，因此不产生 Agent tool-call/tool-result。
- `searchNotes` 默认使用 adaptive evidence-gated path，除非设置 `AIDOC_RAG_ADAPTIVE_DISABLE=1`。
- adaptive path 最多有一次 fallback，并有默认 deadline。
- Agent 外层默认最多 6 steps。
- 当前 Agent 始终注册 `searchNotes` 与三个 proposal tools；`readNote/keywordSearchNotes` 由环境开关决定。
- `readNote/keywordSearchNotes` 当前默认关闭，并有失败 holdout 证据。
- `keywordSearchNotes` 是 BM25 Top-K，不是完整字面枚举。
- 当前 chunk metadata 没有稳定 `node_ids[]`。
- 当前 proposal tools 只生成提案，用户确认后才写入。

### 15.2 架构推断与待验证项

- **[推断]** 共享 Retrieval Primitives、Assessment Engine 与 Ledger 能降低 Agent/Grounded RAG 行为漂移和测试重复，但需要通过重构前后对照验证。
- **[推断]** 不引入全局 Router 更符合当前显式模式产品形态；是否长期足够需看 dogfooding 数据。
- **[待验证]** Agent 在改进 tool description 与硬编排后是否会稳定调用 context/exact/list 工具。
- **[待验证]** adaptive Grounded RAG 相比当前 forced-rag 的准确率收益、延迟和 token 成本。
- **[待验证]** 任意 OpenAI-compatible endpoint 对完整 Agent 工具组合的兼容性。
- **[待验证]** 当前 keyword index 是否能经济地扩展为穷举型 exact 查询。
- **[待验证]** 稳定节点 UUID 对现有编辑、同步、导入与索引流程的迁移成本。
- **[待验证]** citation 自动阻断/重试是否提升可靠性且不会显著损害延迟和可用性。

---

## 16. 最终建议

本轮升级应采用以下顺序：

1. **先统一证据核心**：让 Grounded RAG 和 Agent 共享 Retrieval Primitives、权威 Assessment Engine、Evidence Ledger、自动 `evidenceState` 与 Final Guard。
2. **再扩展 Agent 工具**：优先复用 `readNote`，重做 exact 语义，补文档枚举；所有新工具经评测后逐步开放。
3. **最后建设结构地基**：稳定 node ID、节点表、`queryNodes` 和点击引用。
4. **暂不引入全局 Router**：用用户模式选择完成一级分流，用代码级完备性 guard 保证高风险问题不被错误回答。

最终产品形态应是：

- Chat 是无知识库的普通助手；
- Grounded RAG 是确定性的证据回答器；
- Agent 是受预算、受范围、写入需人审的多工具知识执行器。

这三种模式共享知识与证据基础设施，但不混淆各自的控制权和用户承诺。
