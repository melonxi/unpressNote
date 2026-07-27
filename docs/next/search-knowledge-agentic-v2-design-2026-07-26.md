# `searchKnowledge` Agentic V2 最终设计方案

> 状态：核心实现完成；V1 兼容删除和真实轨迹基线验收待后续  
> 日期：2026-07-26  
> 适用范围：文档问答的自动 Agentic 路径  
> 不适用范围：强制 RAG pipeline、完全不用工具的直答路径

如本方案与此前的 Agentic RAG 规划文档存在冲突，以本方案对 `searchKnowledge` 的职责和协议定义为准。

## 1. 最终结论

Agentic 路径中的 `searchKnowledge` 是一个**检索执行工具**，不是查询规划器、证据裁判或下一动作控制器。

它只负责：

1. 严格执行 Agent 提供的一个或多个聚焦查询；
2. 完成 hybrid retrieval、rerank、合并和去重；
3. 返回可引用 evidence；
4. 返回实际执行过程的客观元数据；
5. 从已返回 evidence 投影出可供 `getContext` 使用的导航锚点；
6. 将 evidence、检索尝试、revision 和预算事实写入 Evidence Ledger。

它不负责：

1. 使用 LLM 改写、扩展或拆解 Agent 提供的查询；
2. 使用 LLM 判断 evidence 是否充分；
3. 生成 `answerPolicy`；
4. 建议或强制 Agent 调用下一工具；
5. 判断是否应该回答、部分回答或拒答；
6. 在内部执行第二次检索、cross-rerank 修复或 `getContext`。

最终边界是：

```text
Agent 是查询规划和动作选择中心
searchKnowledge 是确定性的检索执行器
Evidence Ledger 是请求级事实账本
final guard 是不可绕过的安全约束
```

## 2. 三条问答路径必须使用不同抽象

### 2.1 直答路径

直答路径不使用知识工具，适用于闲聊、通用知识和与用户笔记无关的问题。

### 2.2 强制 RAG 路径

强制 RAG 路径没有 Agent loop，因此 pipeline 必须保留：

- conversational standalone query；
- query rewrite；
- query expansion；
- bounded retrieval repair；
- evidence readiness；
- answer policy。

该路径可以继续使用现有 `groundedRetrieval` / adaptive pipeline，不受本设计影响。

### 2.3 Agentic 路径

Agentic 路径已经由模型读取完整对话、规划查询并选择工具，因此不能再次在 `searchKnowledge` 内部用 LLM 重写查询或裁决下一动作。

复杂问题的拆解、失败后的换词和补充查询统一归 P1-3 的 Agent query plan；`searchKnowledge` 只执行该计划。

## 3. 当前实现的问题

当前 `searchKnowledge` 是 `buildSearchNotesTool` 的薄封装：

```text
searchKnowledge
  -> buildSearchNotesTool
  -> runAdaptiveSearch
  -> runEvidenceGatedSearch(allowFallback=false)
```

`allowFallback=false` 只关闭了内部 second-search 和 cross-rerank 动作，但仍保留：

- `prepareQueries` 的 LLM query rewrite / expansion；
- `evaluateEvidenceReadiness` 的确定性判断和可选 LLM judge；
- `deriveAnswerPolicy`；
- `evidenceState.suggestedNextActions`；
- `contextHandoff.required/recommended`。

这会造成以下问题：

1. Agent 传入的 query 与实际检索 query 不一致；
2. 同一个生成模型在工具内部和 Agent loop 中重复判断；
3. 检索事实、证据评价和动作策略混在同一个返回结构；
4. legacy pipeline 的修改可能无意改变 Agentic 工具语义；
5. trace 无法清楚区分“Agent 计划”和“工具内部计划”。

## 4. 目标架构

```text
用户问题与对话历史
        │
        ▼
Agent query plan
  - 是否需要知识工具
  - 子目标
  - 聚焦查询
  - 下一工具
        │
        ▼
searchKnowledge V2
  - 校验参数、权限和预算
  - 按原样执行 queries
  - hybrid retrieve
  - rerank
  - merge / dedupe
  - evidence + retrievalMeta + contextTargets
        │
        ├──────────────► Evidence Ledger
        │                 - attempts
        │                 - citations
        │                 - revisions
        │                 - budgets
        ▼
Agent 检查子目标覆盖
  ├─ 需要更多语义证据 → 新的 searchKnowledge 查询
  ├─ 需要局部上下文   → getContext
  ├─ 需要字面/完整枚举 → searchExact / 结构化工具
  └─ 证据足够         → 生成回答
        │
        ▼
final guard
  - citation 合法性
  - freshness
  - completeness
  - unsupported claim
```

## 5. 工具输入协议

V2 使用结构化查询数组，为 P1-3 的子目标计划提供稳定接口。

```ts
interface SearchKnowledgeArgsV2 {
  queries: Array<{
    queryId?: string
    subgoalId?: string
    text: string
  }>
  kPerQuery?: number
  noteId?: string
}
```

### 5.1 `queries`

`queries` 是 Agent 已经规划好的检索查询，最少 1 条、最多 4 条。

`searchKnowledge` 必须逐字保留 `text`，不能调用 LLM 改写、扩展或增加新查询。

### 5.2 `queryId`

`queryId` 用于把返回 evidence 关联到具体查询；Agent 未提供时，服务端按输入顺序生成 `q1`、`q2`。

该 ID 只在本次工具调用内有效。

### 5.3 `subgoalId`

`subgoalId` 用于关联 P1-3 中的 Agent 子目标；简单问题可以省略。

工具只透传该 ID，不判断子目标是否满足。

### 5.4 `kPerQuery`

`kPerQuery` 是每条查询最多进入合并阶段的证据数量，默认 5，允许范围 1–10。

它是资源限制，不代表完整性或全库总数。

### 5.5 `noteId`

`noteId` 是可选的单笔记硬过滤，只允许当前请求 scope 或已有授权范围内的真实 ID。

非法或越界 ID 必须返回操作错误，不能退化成全库检索。

### 5.6 V1 兼容

迁移期允许旧参数：

```ts
{ query: string, k?: number, noteId?: string }
```

适配器只把它转换为：

```ts
{
  queries: [{ queryId: 'q1', text: query }],
  kPerQuery: k,
  noteId
}
```

兼容层不得执行旧的 rewrite、expansion、readiness 或 fallback。

## 6. 工具输出协议

```ts
interface SearchKnowledgeResultV2 {
  schemaVersion: 2
  execution: {
    status: 'ok' | 'partial' | 'error'
    errors: Array<{
      queryId?: string
      code: string
      message: string
    }>
  }
  queryExecution: {
    strategy: 'hybrid'
    kPerQuery: number
    queries: Array<{
      queryId: string
      subgoalId?: string
      inputQuery: string
      executedQuery: string
      returned: number
      candidateCount: number | null
      truncation: 'yes' | 'no' | 'unknown'
      durationMs: number
    }>
  }
  evidence: EvidenceItemV2[]
  retrievalMeta: {
    returned: number
    corpusRevision: string | null
    scopeFreshness: FreshnessStatus
    evidenceFreshness: FreshnessStatus
    documents: DocumentRevisionState[]
  }
  contextTargets: ContextTargetV2[]
  budget: {
    toolCallsRemaining: number
    retrievalAttemptsRemaining: number
    contextReadsRemaining: number
  }
}
```

### 6.1 `execution`

`execution.status` 只描述工具是否完成运行，不评价 evidence 是否足以回答问题。

- `ok`：所有输入查询都完成；
- `partial`：至少一条查询完成，至少一条查询失败；
- `error`：没有查询成功完成。

### 6.2 `queryExecution`

`queryExecution` 是实际检索行为的审计记录。

V2 中 `executedQuery` 必须等于 `inputQuery`；测试必须将这一点作为不变量。

### 6.3 `candidateCount`

`candidateCount` 是检索器在进入最终截断前可观察到的候选数。

底层无法可靠提供时必须返回 `null`，不能用 `returned` 冒充候选总数。

### 6.4 `truncation`

`truncation` 只描述当前检索窗口是否截断了可观察候选：

- `yes`：已知候选数大于返回数；
- `no`：底层明确证明没有更多候选；
- `unknown`：top-k 语义检索无法证明是否还有结果。

Agentic semantic retrieval 默认通常为 `unknown`，不能据此证明“不存在、全部、只有 N 个”。

### 6.5 `evidence`

```ts
interface EvidenceItemV2 {
  citationId: number
  noteId: string
  noteTitle: string
  chunkId: string
  chunkIndex: number
  headingPath: string[]
  headingLabel: string
  blockType: string
  contentHash: string
  content: string
  preview: string
  retrievalMatches: Array<{
    queryId: string
    subgoalId?: string
    rank: number
    score: number | null
  }>
  corpusRevision: string | null
  sourceRevision: string | null
  indexRevision: string | null
  freshnessStatus: FreshnessStatus
}
```

Evidence 字段来源：

| 字段 | 来源 |
| --- | --- |
| `noteId/chunkId/chunkIndex` | 向量索引行 |
| `headingPath/blockType` | TipTap 结构化切块元数据 |
| `content/contentHash` | 索引正文和内容指纹 |
| `score/rank` | 实际 retriever / reranker 结果 |
| `citationId` | Evidence Ledger 请求级引用注册表 |
| `sourceRevision/indexRevision` | 请求 catalog 与索引同步状态 |
| `freshnessStatus` | revision 比较和同步状态的确定性派生 |

同一个 chunk 被多条查询命中时只返回一个 evidence 项，通过 `retrievalMatches` 保留所有查询归属。

### 6.6 `retrievalMeta`

`retrievalMeta` 只包含请求级客观事实：

- 去重后的 evidence 数量；
- corpus revision；
- 整个查询 scope 的 freshness；
- 实际 evidence 涉及文档的 freshness；
- 相关文档的 source/index revision。

`scopeFreshness` 与 `evidenceFreshness` 必须分开：命中证据为 fresh，不代表整个知识范围能够支持完整性或否定性结论。

### 6.7 `contextTargets`

```ts
interface ContextTargetV2 {
  noteId: string
  anchorChunkId: string
  headingPath: string[]
  citationIds: number[]
  rank: number
}
```

`contextTargets` 是 evidence 的导航投影，不是下一动作建议。

生成规则：

1. 按 `noteId + headingPath` 对 evidence 分组；
2. 每组选择排名最高的 evidence 作为 `anchorChunkId`；
3. 聚合该组的 citation ID；
4. 按最佳 evidence rank、score 和命中数稳定排序；
5. 最多返回 3 个 target。

输出中不允许出现：

- `required`；
- `recommended`；
- `reason`；
- `toolName`；
- “下一步调用 getContext”一类 instruction。

## 7. 明确删除的字段

V2 的 `searchKnowledge` 不再返回：

```ts
readiness
evidenceState
answerPolicy
suggestedNextActions
contextHandoff
readHint
instruction
rewrittenQuery
expandedQueries
mustPreserveTerms
adaptiveTrace
```

处理方式：

| 旧字段 | V2 去向 |
| --- | --- |
| `rewrittenQuery/expandedQueries` | Agent query plan；工具只返回原样执行记录 |
| `readiness` | Agent loop 的证据检查或显式 evaluator |
| `evidenceState` | 拆为 Evidence Ledger 事实与 Agent 子目标状态 |
| `answerPolicy` | final guard 的确定性安全策略 |
| `suggestedNextActions` | Agent loop |
| `contextHandoff/readHint` | `contextTargets` + Agent 自主选择 |
| `instruction` | Agent system prompt 中的稳定规则 |
| `mustPreserveTerms` | 如仍需要，移动到回答合成/claim guard，不属于检索结果 |
| `adaptiveTrace` | V2 的 `queryExecution` 和系统 tracing |

## 8. `searchKnowledge` 内部执行流程

```ts
async function executeSearchKnowledgeV2(args, context) {
  const request = normalizeAndValidate(args)
  authorizeScope(request, context.ledger)
  consumeRetrievalBudget(context.ledger)

  const attempts = await Promise.allSettled(
    request.queries.map(query =>
      runSingleHybridRetrieval({
        query: query.text,
        k: request.kPerQuery,
        noteId: request.noteId,
        rerankStrategy: context.config.rerankStrategy,
      })
    )
  )

  const merged = mergeAndDedupeByEvidenceKey(attempts)
  const evidence = context.ledger.mapEvidence(merged)
  const contextTargets = projectContextTargets(evidence)

  return buildV2Result({
    request,
    attempts,
    evidence,
    contextTargets,
    ledgerSnapshot: context.ledger.getSnapshot(),
  })
}
```

硬性约束：

1. `executeSearchKnowledgeV2` 内不能调用 `generate`；
2. 不能调用 `standaloneQuery`；
3. 不能调用 `expandQuery`；
4. 不能调用 `evaluateEvidenceReadiness`；
5. 不能调用其他模型可见工具；
6. 不能因某条查询结果差而自动增加查询；
7. 每条输入 query 最多执行一次检索。

## 9. Agent loop 的职责

Agent system prompt 应明确：

1. 简单问题生成一条聚焦 query；
2. 复合问题先拆成子目标，再在一次 `searchKnowledge` 调用中提交最多 4 条 query；
3. 检查每个子目标实际获得的 evidence；
4. 需要章节上下文时，从 `contextTargets` 选择目标调用 `getContext`；
5. 需要文件名、配置 key、固定短语或完整扫描时使用 `searchExact`；
6. 只有产生新的、不同的聚焦 query 时才能再次调用 `searchKnowledge`；
7. semantic top-k 结果不能证明“全部、不存在、只有 N 个”；
8. 没有证据支持的事实不能写入最终回答。

Agent 的子目标状态属于 Agent loop：

```ts
interface AgentSubgoalState {
  subgoalId: string
  question: string
  status: 'unsearched' | 'supported' | 'partial' | 'unsupported'
  citationIds: number[]
  missingEvidence: string[]
}
```

该状态不能伪装成 `searchKnowledge` 的客观输出。

## 10. Evidence Ledger 与 final guard

### 10.1 Evidence Ledger

Evidence Ledger 继续自动记录：

- 原始查询；
- 实际查询；
- filters；
- strategy；
- returned/candidate/truncation；
- evidence 和 provenance；
- citation ID；
- scope 和 revision；
- 工具预算与耗时。

Ledger 不再缓存由 `searchKnowledge` 产生的 LLM readiness。

### 10.2 Final guard

Final guard 必须独立于 Agent 自觉性，继续强制：

- 引用 ID 必须来自本次 Ledger；
- 知识性断言必须有 evidence 支撑；
- stale/syncing/unknown 证据必须降级；
- semantic top-k 不能支持完整性、精确计数或否定性结论；
- 没有 exhaustive proof 时不能声称“全部、没有任何、只有 N 个”；
- 无 evidence 时不能用通用知识冒充用户笔记事实。

`answerPolicy` 如果仍保留，只能由 final guard 根据 Ledger 事实确定性派生，不能由 `searchKnowledge` 的内部 LLM 生成。

## 11. 显式 evaluator 的位置

V2 默认不向模型暴露 `assessEvidence`。

如果后续评测证明主 Agent 无法稳定判断 evidence，可以增加显式的 `gradeEvidence` 节点，但必须满足：

1. 它是 Agent graph 中可观察的独立步骤；
2. 输入包含 query plan、subgoals 和 Ledger evidence；
3. 输出标记为 evaluator opinion，而不是 retrieval fact；
4. 不创建 citation；
5. 不直接执行搜索或上下文读取；
6. 其建议可以被 Agent 使用，但 final guard 仍只信任可验证事实。

## 12. 与 `getContext`、`searchExact` 的关系

### 12.1 `getContext`

`getContext` 继续接受：

- `noteId`；
- `anchorChunkId`；
- `sectionId`；
- `beforeChunks/afterChunks`；
- `maxChars`；
- `cursor`。

Agent 从 `contextTargets` 选择参数，`searchKnowledge` 不再生成 `required/recommended` 或触发硬 fallback。

### 12.2 `searchExact`

`searchExact` 负责字面精确扫描和可分页的完整性证明，适用于：

- 文件名；
- 配置 key；
- 数字；
- 固定短语；
- “是否存在”；
- “全部出现位置”。

它不是 BM25 keyword search；BM25 仍是 `searchKnowledge` 内 hybrid retrieval 的一个召回通道。

## 13. 代码迁移方案

### 阶段 A：建立独立 Agentic 检索执行器

- 新增 `runAgenticRetrievalV2`；
- 从 `runEvidenceGatedSearch` 复用纯检索 primitive，不复用 adaptive controller；
- 增加多 query 并行、合并和 query attribution；
- 保留 `searchNotes` 和 forced RAG 的旧行为。

### 阶段 B：切换 `searchKnowledge`

- `buildSearchKnowledgeTool` 改用 V2 执行器；
- 增加 `schemaVersion: 2`；
- 增加 V1 输入兼容适配；
- 删除 Agentic 路径的 `generate/standaloneQuery/expandQuery` 依赖；
- 删除 readiness、answer policy 和 context handoff 输出。

### 阶段 C：迁移 Agent loop

- 更新 system prompt；
- 增加 P1-3 query plan 和 subgoal state；
- 删除 generation harness 对 `contextHandoff` / `readHint` 的监听；
- 删除 `getContext` 强制补读硬 fallback；
- 由 Agent 显式调用 `getContext`。

### 阶段 D：迁移 guard 和评测

- Final guard 只从 Ledger 事实派生安全结论；
- Agentic eval 使用 V2 schema；
- 增加 query fidelity、子目标覆盖和工具选择指标；
- 删除 Agentic eval 中对旧 readiness 字段的依赖。

### 阶段 E：删除兼容代码

完成一轮开发集和 holdout 评测后删除：

- `searchKnowledge` 的 V1 输入适配；
- Agentic 路径中的 `readHint`；
- `contextHandoff`；
- `readNoteAvailable` 相关 Agentic 兼容分支；
- `allowAutoFallback` 对 `searchKnowledge` 的特殊语义。

## 14. 测试要求

### 14.1 单元测试

- `searchKnowledge` 执行期间 `generate` 调用次数必须为 0；
- `executedQuery === inputQuery`；
- 一条 query 只触发一次 retrieval；
- 多 query 并行执行并稳定合并；
- 相同 chunk 的 `retrievalMatches` 正确聚合；
- citation ID 在请求内单调、去重且可复用；
- 越界 note ID fail closed；
- partial query failure 返回 `execution.status=partial`；
- candidateCount 不可知时返回 `null`；
- truncation 不可知时返回 `unknown`；
- stale/syncing/unknown revision 正确传播；
- `contextTargets` 只来自实际 evidence；
- 输出中不存在 readiness、answerPolicy、suggestedNextActions、contextHandoff 和 instruction。

### 14.2 Agent 轨迹测试

- 简单事实问题只产生一个 query；
- 多部分问题生成有限的子目标 query；
- Agent 不重复提交相同 query；
- Agent 能根据 context target 调用 `getContext`；
- 字面精确和完整性问题选择 `searchExact`；
- semantic no-result 不被解释成全库不存在；
- stale scope 不产生确定性完整结论；
- 最终回答只引用 Ledger 中存在的 citation ID。

### 14.3 回归指标

至少记录：

- query fidelity：目标 100%；
- retrieval recall；
- citation correctness；
- grounded answer rate；
- unsupported claim rate；
- context call precision；
- duplicate query rate；
- 每题工具调用数；
- 每题 LLM 调用数；
- P50/P95 延迟；
- token 成本。

## 15. 验收标准

- [x] Agentic `searchKnowledge` 内部没有任何 LLM 调用。
- [x] Agent 输入 query 与实际执行 query 完全一致。
- [x] forced RAG 仍保留独立的 rewrite/expand/readiness 能力。
- [x] `searchKnowledge` 只返回 evidence、检索事实、revision、预算和 context targets。
- [x] 输出中没有 evidence readiness、answer policy 或下一工具建议。
- [x] Agent 能通过 P1-3 query plan 为复合问题提交带 `subgoalId` 的有限查询。
- [x] `getContext` 完全由 Agent 显式选择，不再由 search tool 或 harness 强制触发。
- [x] final guard 在不依赖 search readiness 的情况下阻止无引用、陈旧证据和未证明的完整性结论。
- [ ] claim-level 引用语义支持校验由 P1-5 后续实施。
- [x] 生产和 Agentic eval 使用同一个 V2 builder 与 schema。
- [ ] V2 相对当前基线不降低简单事实题召回和引用正确率。

当前实现入口：

- `electron/aiGeneration/tools/searchKnowledge.ts`；
- `electron/aiGeneration/agenticPrompt.ts`；
- `electron/aiGeneration/tools/evidenceLedger.ts`；
- `electron/aiGeneration/generationClient.ts`；
- `electron/aiGeneration/ipcHandlers.ts`；
- `scripts/rag-eval-agentic.ts`。

## 16. 外部范式依据

当前实现范式并不只有一种，但已经形成清晰的抽象边界：

- OpenAI File Search 和 Azure Agentic Retrieval 代表“高级知识工具内部规划”模式；
- Azure `minimal` reasoning effort 明确支持“外层应用自己管理 query planning”；
- LangGraph custom RAG 将 query generation、document grading 和 rewrite 作为 Agent graph 的显式节点；
- AWS Bedrock `Retrieve` 返回 chunk、metadata、location 和 relevance score，不替调用方生成通用 answer readiness；
- CRAG 将 retrieval evaluator 设计为 retriever 之后的独立组件；
- Self-RAG 将检索、相关性和支持度判断放入生成/反思循环。

本项目同时拥有 forced RAG 和 Agentic 两条路径，因此不需要让一个工具兼容两种相反抽象：forced RAG 使用高级自治 pipeline，Agentic 使用可审计的检索执行器。

参考：

- [OpenAI：New tools for building agents](https://openai.com/index/new-tools-for-building-agents/)
- [Azure AI Search：Agentic Retrieval Overview](https://learn.microsoft.com/en-us/azure/search/search-agentic-retrieval-concept)
- [Azure AI Search：Retrieval Reasoning Effort](https://learn.microsoft.com/en-us/azure/search/agentic-retrieval-how-to-set-retrieval-reasoning-effort)
- [LangGraph：Build a custom RAG agent](https://langchain-ai.github.io/langgraph/tutorials/rag/langgraph_self_rag/)
- [AWS Bedrock：KnowledgeBaseRetrievalResult](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_agent-runtime_KnowledgeBaseRetrievalResult.html)
- [CRAG：Corrective Retrieval Augmented Generation](https://arxiv.org/abs/2401.15884)
- [Self-RAG](https://arxiv.org/abs/2310.11511)
