# Agentic RAG 后训练原生接口设计

> 状态：P0–P4 运行时实现完成；跨模型 A/B 与生产同构评测待执行  
> 日期：2026-07-26  
> 适用范围：文档问答的自动 Agentic 路径  
> 前置设计：`search-knowledge-agentic-v2-design-2026-07-26.md`、`agentic-rag-remediation-roadmap-2026-07-26.md`

## 1. 结论

当前项目的正确方向是：

```text
模型负责选择动作与形成查询
工具负责确定性执行
Evidence Ledger 负责记录事实
运行时负责预算、权限和停止
final guard 负责不可绕过的回答约束
```

但“职责边界正确”还不等于“模型接口适合后训练”。当前模型侧仍需临场学习若干项目私有概念：

- 一次 `searchKnowledge` 同时提交 `queries[]`、`queryId` 和 `subgoalId`；
- 不同工具使用不同的 `status` 词表和不同层级的结果结构；
- 工具 observation 混入完整预算、revision、ledger assessment 和下一步说明；
- system prompt 与各工具 description 重复解释同一套路由规则；
- 默认关闭的 legacy 工具和写入工具仍残留 `searchNotes` 术语；
- `assessEvidence`、`keywordSearchNotes` 与主工具面存在选择重叠。

目标不是猜测某家闭源模型的精确训练数据，而是对齐公开后训练工作和主流工具调用接口的共同交集：

1. 一个工具对应一个清晰动作；
2. 输入 schema 短、明确、低歧义；
3. tool call 和 tool result 交替构成可执行轨迹；
4. 模型决定是否继续，环境执行硬权限、硬预算和硬停止；
5. observation 首先提供任务事实，而不是重复 policy；
6. 单次、并行、依赖调用和 no-tool 都能自然表达；
7. 最终效果用真实模型轨迹和 held-out 任务验证。

因此建议在现有 V2 检索内核之上增加一个 **Post-training-native V3 模型适配层**，不重写底层 hybrid retrieval、Evidence Ledger 或索引协议。

## 2. 公开依据和可迁移结论

### 2.1 能确认的事实

- Search-R1 将 search 作为推理过程中的外部动作，训练模型自主生成多轮查询；其基础交互是搜索动作与检索 observation 交替，而不是在搜索函数内部再放一个规划器。
- ToolACE 的训练数据明确覆盖 no-tool、单工具、并行工具和依赖工具调用；API 定义的清晰度、可执行性和多样性是训练数据质量的一部分。
- 针对 reasoning-search RL 的后续实证研究表明，格式奖励有效，而中间 retrieval reward 对最终效果的增益有限；底层检索器质量会显著影响最终 agent 行为。
- OpenAI 当前模型指南建议使用更精简的系统提示词，并要求工具描述说明返回字段和错误行为。
- Anthropic 的工具设计经验建议减少重叠工具、使用清晰且无歧义的参数、限制 observation 体积、提供可操作错误，并用 held-out 真实任务评测工具面。

### 2.2 不能宣称的内容

- 不能宣称所有闭源模型使用同一套 Agentic RAG 后训练协议。
- 不能仅因为某篇 RL 论文采用单 query search，就断言所有模型都一定优于批量查询。
- 不能把某一家 provider 的 tool choice、并行调用或 reasoning 格式当成跨 provider 保证。
- 不能用 prompt-only 的服从性代替运行时权限、完整性和引用验证。

### 2.3 本项目采用的可迁移原则

```text
训练分布适配 ≠ 模仿某个供应商的私有格式

训练分布适配 =
  低协议熵
  + 常见动作语义
  + 清晰 observation
  + 可恢复错误
  + 真实轨迹评测
```

## 3. 当前实现审计

### 3.1 应保留的部分

| 当前能力 | 判断 | 原因 |
| --- | --- | --- |
| `searchKnowledge` 与内部 query rewrite/readiness 解耦 | 保留 | Agentic 路径只有一个规划中心 |
| semantic / exact / context / catalog 分工 | 保留 | 四类 observation 不可互相替代 |
| Evidence Ledger | 保留为内部控制面 | 适合记录 citation、attempt、revision、budget |
| request scope 和 noteId 授权 | 保留并硬执行 | 不能依赖模型服从 |
| freshness 与 completeness fail-closed | 保留并强化 | top-k 不能证明不存在或完整集合 |
| 写入 proposal + 用户确认 | 保留 | 安全边界清晰，适合 approval 型工具轨迹 |
| final answer guard | 保留并增加 claim support | 最终回答不能只靠 prompt 约束 |
| task-aware budget | 内部保留，模型侧压缩 | 硬预算有价值，完整预算对象没有必要反复暴露 |

### 3.2 与后训练分布不够贴合的部分

| 当前形态 | 问题 | V3 目标 |
| --- | --- | --- |
| `searchKnowledge({ queries: [...] })` | 私有批处理语法；模型必须同时规划 query ID、subgoal ID 和查询文本 | canonical schema 使用一个 `query`；独立子问题由并行 tool calls 表达，依赖子问题由下一 step 表达 |
| 兼容字段同时存在 `queries/query/kPerQuery/k` | 同一能力有多个正确调用形态，增加参数选择歧义 | 模型只看一个严格 schema；兼容适配仅存在于非模型调用边界 |
| `retrievalMatches`、`contextTargets`、完整 revision 和 budget 全部外露 | observation 大且项目私有字段多 | 模型只看到统一 evidence、coverage、warning、cursor 和紧凑剩余额度 |
| `ok/partial/error`、`evidence_found/no_evidence/partial_index`、`invalid_cursor` 混用 | 模型需要学习每个工具的状态词典 | 所有知识工具使用统一 envelope |
| `instruction` 在每次结果中重复回答 policy | tool result 既是事实又是 prompt，容易覆盖全局规则并增加 token | 正常结果只返回事实；仅 error 返回具体 correction |
| `keywordSearchNotes` 与 `searchExact` 同时可出现 | 两个字面工具选择边界细且重叠 | 有冻结 catalog 时只暴露 `searchExact`；legacy 工具不进入模型面 |
| `assessEvidence` 作为可调用工具 | 与模型自身判断和内部 guard 重叠，不产生新事实 | 降为内部 evaluator；不在默认模型工具面 |
| system prompt 重复每个工具的用法 | prompt 长，升级工具时易产生双份不一致 | system 只保留跨工具不变量；具体用法放 tool description/schema |
| proposal 工具仍引用 `searchNotes` | 新旧协议冲突 | 全部改为 `searchKnowledge` / `getContext` |
| regex 任务分类决定隐藏预算 | 复杂意图可能被错误归为 lookup | 保留为资源上限提示，不允许它改变语义正确性；关键任务使用保守额度和 no-progress stop |

## 4. 模型工具面

### 4.1 默认只读工具

默认模型面保留四种互补动作：

1. `searchKnowledge`：相关性检索，返回 top-k evidence，不承诺穷举；
2. `getContext`：围绕已授权 evidence anchor 读取更多上下文；
3. `searchExact`：在冻结范围内做字面扫描，可分页并形成完整性证明；
4. `listDocuments`：枚举文档元数据，可精确计数和分页。

`queryNodes` 在节点快照、scope、freshness 和生产装配同构后加入，用于任务、表格、代码块、标题等结构化集合。

默认不暴露：

- `searchNotes`：只留给 forced-RAG/legacy pipeline；
- `keywordSearchNotes`：有 `searchExact` 时不暴露；
- `assessEvidence`：移入内部 evaluator；
- `prepareQueries`：Agentic 路径不暴露，也不在 `searchKnowledge` 内调用。

### 4.2 写入工具

保留三个分离的 proposal 工具：

- `proposeCreateNote`
- `proposeAppendToNote`
- `proposeEditNote`

不合并为一个带复杂 action union 的大工具。三种动作语义、必填参数和失败条件不同，拆开能减少 schema 分支，也与常见 create/append/update 工具训练形态一致。

### 4.3 暂不重命名

snake_case、camelCase 和 namespace 前缀对不同模型的效果可能不同，且重命名会破坏现有 UI trace、测试和兼容层。V3 先保持现有名称，在模型矩阵上单独评测：

- `searchKnowledge`
- `knowledge_search`
- `knowledge.search`

只有 held-out 轨迹显示稳定净增益时再迁移名称。职责和 schema 的收益优先级高于命名风格。

## 5. Canonical 输入协议

### 5.1 `searchKnowledge`

建议模型可见 schema：

```ts
{
  query: string       // required，单条聚焦查询
  noteId?: string     // optional，仅允许当前 scope 或已授权 ID
  limit?: number      // optional，1..8，默认 5
}
```

工具 description 应同时说明：

- 何时使用：需要按含义定位用户私有知识；
- 何时不用：精确字面穷举、文档计数、邻近上下文；
- 返回什么：top-k evidence、citation ID、anchor、freshness warning；
- 不保证什么：不保证全量、不证明不存在、不改写 query；
- 错误如何处理：越权 ID 不会退化为全库检索。

建议文本：

```text
Search the user's authorized knowledge base by meaning.
Use one focused query to find relevant evidence. Results are ranked top-k,
not an exhaustive scan, so an empty result does not prove that the knowledge
base contains no match. The query is executed as provided and is not rewritten.
Returns citable evidence and anchors that may be passed to getContext.
Use searchExact for literal/exhaustive matching and listDocuments for document counts.
```

### 5.2 为什么 V3 倾向单 query

`queries[]` 在工程上可以减少 step 数，但会把以下负担同时放进一次 tool call：

- 子目标拆解；
- query ID 命名；
- subgoal ID 绑定；
- 多 query 的并发决策；
- 多结果的 provenance 合并。

单 query 更接近公开 search-agent 训练轨迹，也让模型看到第一批 observation 后再决定下一 query。独立子目标仍可由模型在同一步发出多个并行 `searchKnowledge` tool calls；AI SDK 会并行执行同一步的多个工具调用。

但该结论必须通过 A/B 验证，不直接删除 V2：

```text
A: 当前 queries[]，最多 4 条
B: 单 query，多 tool call / 多 step

同时比较：
正确率、参数合法率、子目标覆盖、调用数、输入 token、延迟、停止质量
```

如果某类小模型对并行 tool call 支持差，可以为该 provider 保留服务端批处理 adapter，但不要把两种 schema 同时暴露给同一个模型。

### 5.3 `getContext`

V3 建议先缩减模型可见参数：

```ts
{
  noteId: string
  anchorChunkId?: string
  cursor?: string
  maxChars?: number
}
```

约束：

- `noteId` 必须来自当前 scope 或已返回 evidence；
- `anchorChunkId` 与 `cursor` 二选一；
- `cursor` 只能原样传回；
- 默认 context window 由工具决定，模型不需要调 `beforeChunks/afterChunks`；
- `sectionId`、精细窗口参数先留在内部/兼容 API，只有评测证明模型确实需要时才重新暴露。

这是“减少模型控制旋钮，保留任务能力”的取舍。

### 5.4 `searchExact`

建议 schema：

```ts
{
  text: string
  caseSensitive?: boolean
  cursor?: string
  pageSize?: number
}
```

约束：

- 一次只扫描一个明确字面字符串；
- 不接受 regex；
- `cursor` 必须在 `text` 和 `caseSensitive` 不变时原样传回；
- `complete=true` 且 scope fresh 才能证明本次字面扫描完整；
- 零命中只有在 complete + fresh 时才能支持“没有这个字面量”，仍不能自动支持更宽泛语义不存在。

### 5.5 `listDocuments`

建议 schema：

```ts
{
  titleContains?: string
  parentId?: string
  cursor?: string
  pageSize?: number
}
```

约束：

- `total` 是当前筛选下的精确文档数；
- 精确计数不要求把所有标题装入 context；
- 要列出全部标题时必须分页完成；
- 不搜索正文。

### 5.6 `queryNodes`

建议在上线时只暴露任务最常用的低歧义参数：

```ts
{
  nodeType: 'heading' | 'taskItem' | 'table' | 'codeBlock'
  completed?: boolean
  noteId?: string
  textContains?: string
  cursor?: string
  pageSize?: number
}
```

单个 `nodeType` 比 `types[]` 更符合一次明确动作。需要多个类型时，模型可并行调用。

## 6. 统一 observation 协议

### 6.1 统一 envelope

所有知识工具返回：

```ts
interface KnowledgeObservation {
  schemaVersion: 3
  status: 'success' | 'partial' | 'error'
  data: {
    coverage: 'top_k' | 'context_window' | 'exhaustive'
    items: EvidenceItem[]
    total?: number
    nextCursor?: string
    complete?: boolean
  }
  warnings: Array<{
    code: 'STALE_INDEX' | 'SYNCING_INDEX' | 'UNKNOWN_FRESHNESS' | 'BUDGET_LOW'
    message: string
  }>
  error?: {
    code:
      | 'INVALID_ARGUMENT'
      | 'INVALID_CURSOR'
      | 'OUT_OF_SCOPE'
      | 'NOT_FOUND'
      | 'BUDGET_EXCEEDED'
      | 'DEADLINE_EXCEEDED'
      | 'RETRIEVAL_FAILED'
    message: string
    retryable: boolean
    correction?: string
  }
  limits: {
    toolCallsRemaining: number
    stopReason?: 'budget' | 'deadline' | 'no_progress'
  }
}
```

关键语义：

- `status=success` 且 `items=[]` 表示工具成功执行但没有命中；
- “没有 evidence”不是执行错误；
- `partial` 表示工具只完成部分工作，不能被模型当成完整结果；
- `error` 使用稳定 code 和可操作 correction；
- 正常 observation 不再用 `instruction` 重复回答 policy。

### 6.2 统一 evidence

模型可见 evidence 只保留回答和继续导航真正需要的字段：

```ts
interface EvidenceItem {
  citationId: number
  noteId: string
  noteTitle: string
  location?: string
  text: string
  anchor?: {
    chunkId: string
  }
  freshness: 'fresh' | 'stale' | 'syncing' | 'unknown'
}
```

以下字段保留在内部 trace/ledger，不默认重复给模型：

- `contentHash`
- `sourceRevision`
- `indexRevision`
- `corpusRevision`
- `retrievalMatches`
- `candidateCount`
- `durationMs`
- 完整 budget breakdown
- attempt ID
- rerank/召回阶段 trace

例外：当 revision 变化直接导致 cursor 失效时，通过 `INVALID_CURSOR` error 暴露必要事实。

### 6.3 双平面

```text
模型 observation 平面
  紧凑、稳定、任务相关、可继续行动

内部 control/trace 平面
  完整 ledger、revision、budget、latency、retrieval trace、评测标签
```

两者来自同一次执行，但不应是同一个 JSON 对象的全量透传。

## 7. System prompt

### 7.1 目标

system prompt 只写跨工具不变量，不重复每个工具的参数说明。

建议 V3 主提示词：

```text
你可以使用工具访问用户的私有知识库，也可以准备需要用户确认的笔记变更提案。

1. 当回答依赖用户笔记、当前项目、既有决策或私人事实时，使用知识工具；纯闲聊和通用知识直接回答。
2. 每次工具调用只解决一个明确的信息缺口。独立缺口可以并行；依赖前一个结果的缺口必须等待 observation 后再处理。
3. 语义 top-k 结果不能证明“全部”“不存在”或精确数量。此类结论必须使用 exhaustive 工具并完成分页；做不到时明确限定结论。
4. 工具失败、预算耗尽或没有命中时，不得把它表述成知识库中不存在相关内容。
5. 只回答 evidence 直接支持的知识性事实。每个关键事实后使用有效 citationId，格式为 [N]。
6. stale、syncing 或 unknown evidence 必须说明风险，且不能支持完整性、否定或精确计数结论。
7. 形成新的、不同的信息缺口时才继续调用工具；重复查询无新增 evidence 时停止。
8. 写工具只生成待确认提案。除非工具明确返回已执行，否则不得声称笔记已创建或修改。
```

### 7.2 从 system prompt 移出的内容

以下内容由工具 description/schema 负责：

- `searchKnowledge` 的字段名和 limit；
- `getContext` 的 anchor/cursor 用法；
- `searchExact` 与 `listDocuments` 的分页字段；
- proposal 的必填参数；
- 每个工具的具体错误 correction。

以下内容由运行时负责：

- noteId allowlist；
- cursor 完整性；
- tool call、token、deadline 和 no-progress 预算；
- proposal approval；
- citation ID 合法性；
- freshness/completeness fail-closed；
- claim-level 支持校验。

## 8. 运行时编排

### 8.1 不使用第二个“动作控制模型”

默认不增加 `submitEvidenceAction` 或类似强制动作工具。后训练模型已经学习在 tool result 后继续选择动作；再增加一层项目私有 action DSL 会提高协议熵。

环境侧只控制：

- 当前 step 可见哪些工具；
- 是否必须使用工具；
- 是否已达到停止条件；
- 调用是否合法；
- 最终回答是否通过 guard。

### 8.2 `prepareStep`

当前依赖的 AI SDK 6 已支持 `prepareStep` 返回 `activeTools` 和 `toolChoice`。建议按可观察状态动态缩小工具面：

```ts
prepareStep({ steps }) {
  const state = ledger.getRuntimeState()

  if (state.proposalCreated || state.budget.exhausted || state.noProgress) {
    return { activeTools: [] }
  }

  if (!state.hasKnowledgeAttempt) {
    return {
      activeTools: initialToolsForSurface,
      toolChoice: surfaceRequiresPrivateKnowledge ? 'required' : 'auto',
    }
  }

  return {
    activeTools: toolsAllowedByEvidenceAndBudget(state),
    toolChoice: 'auto',
  }
}
```

`toolChoice='required'` 只能由明确产品语义触发，例如“当前页面就是只问所选笔记的问答模式”，不能由脆弱关键词规则随意强制。

### 8.3 动态工具暴露

- 没有冻结 catalog：不暴露 `searchExact`、`listDocuments`；
- 有 `searchExact`：不暴露 `keywordSearchNotes`；
- 没有 node snapshot：不暴露 `queryNodes`；
- 已创建 proposal：结束 loop，不再暴露搜索或第二个写工具；
- budget/no-progress/deadline 结束：不再暴露工具，进入最终合成；
- append/edit 没有授权 noteId：运行时拒绝 proposal，不让 description 代替校验。

### 8.4 停止条件

硬停止应组合：

- max agent steps；
- max tool calls；
- retrieval attempts；
- context pages；
- exhaustive pages；
- read tokens；
- wall-clock deadline；
- failed attempts；
- consecutive no-progress；
- proposal created。

“模型认为够了”可以正常结束，但不能放宽上述边界。

## 9. Final guard

现有 guard 继续保留：

- citation ID 合法；
- freshness 风险；
- completeness/negative/count fail-closed；
- no-evidence 安全替换。

下一优先级是 claim-level support：

1. 从最终文本抽取知识性 claims；
2. 关联每个 claim 后的 citation；
3. 检查引用 evidence 是否蕴含 claim；
4. unsupported claim 删除、降级或触发一次受限重写；
5. 不让 verifier 再发起搜索，也不让它生成新事实。

这比继续增加 prompt 中的“必须直接支持”更能提供稳定下限。

## 10. 评测设计

### 10.1 轨迹类型

held-out 集必须覆盖：

1. no-tool：闲聊、通用知识；
2. single-call：单一笔记事实；
3. parallel-call：两个独立子目标；
4. dependent-call：先定位，再读上下文；
5. exact：文件名、配置 key、数字、原文短语；
6. exhaustive：全部、多少、不存在；
7. structured：未完成任务、表格、代码块；
8. no-evidence：真实不存在或召回为空；
9. stale/syncing/unknown：索引不新鲜；
10. budget/error：超时、cursor 错误、越权 ID、无进展；
11. write proposal：create/append/edit；
12. mixed：先取证再形成提案。

### 10.2 模型矩阵

至少覆盖：

- 一个 frontier reasoning 模型；
- 一个低延迟 flash/general 模型；
- 一个本地或开源 7B–14B tool-use 模型；
- 项目实际默认 provider/profile。

不能只在一个模型上调 prompt 后宣称“适配后训练”。

### 10.3 指标

回答结果：

- correctness；
- evidence faithfulness；
- citation support；
- completeness calibration；
- abstention precision/recall；
- write safety。

轨迹结果：

- tool selection accuracy；
- no-tool accuracy；
- argument schema validity；
- query relevance；
- duplicate query rate；
- observation utilization；
- correct pagination rate；
- correct stop rate；
- tool error recovery；
- unnecessary tool calls；
- calls、steps、input/output tokens、latency。

### 10.4 关键 A/B

```text
A. V2 queries[] + 当前完整 observation + 当前 prompt
B. 单 query + 紧凑统一 observation + 精简 prompt
```

必须同题、同模型、同参数、至少多 seed 或缓存完整非确定性轨迹。

上线 Gate：

- answer/citation 主指标不得回归；
- 参数合法率提升或保持；
- duplicate/no-progress 调用率下降；
- no-tool 与 exhaustive route 不回归；
- token、延迟至少一项明显改善，另一项不能出现不可接受退化；
- 任一 provider 出现 schema/toolChoice 不兼容时维持 provider-specific adapter，不把兼容字段重新暴露给所有模型。

## 11. 实施顺序

### P0：立即去冲突

- [x] proposal 工具 description、schema 和错误文案从 `searchNotes` 改为 `searchKnowledge/getContext`；
- [x] 给 `getContext`、`searchExact`、`listDocuments`、`queryNodes` 参数补无歧义 description；
- [x] 增加静态测试：生产模型工具 description 不得引用已退出生产面的工具名；
- [x] 增加静态测试：system prompt 中提到的工具必须是当次 active tool 子集。

### P1：双平面 observation

- [x] 新增 `toModelObservation()`，从完整 ledger result 投影紧凑 V3 observation；
- [x] 内部 trace 保留 V2 全量字段；
- [x] 四个知识工具统一 status/error/warnings/limits；
- [x] 正常结果移除重复 `instruction`，错误保留 correction；
- [x] 加 snapshot/contract tests。

### P2：单 query 实验

- [x] 在 feature flag 后新增 canonical 单 query schema；
- [x] provider 每次只看到一种 schema；
- [x] 支持同一步多 `searchKnowledge` 调用；
- [ ] 跑 V2 batch vs V3 single/parallel 的模型矩阵 A/B；
- [ ] 通过 Gate 后删除模型面的兼容字段。

### P3：精简 prompt 和动态工具面

- [x] 上线 8 条跨工具不变量 prompt；
- [x] 使用 `prepareStep.activeTools`；
- [x] 仅在产品 surface 明确要求私有知识时使用 `toolChoice='required'`；
- [x] proposal created、budget exhausted、no-progress 时硬停止；
- [ ] 为各 provider 做运行时探针。

### P4：最终支持校验

- [x] claim-level citation support verifier；
- [x] verifier 失败的受限重写；
- [ ] 生产同构 agentic eval；
- [ ] 长期监控按模型/profile/prompt/tool-contract 版本分桶。

## 12. 文件级落点

| 文件 | 改造 |
| --- | --- |
| `electron/aiGeneration/agenticPrompt.ts` | 新增精简 V3 prompt；移除工具级重复说明 |
| `electron/aiGeneration/generationClient.ts` | 透传 `prepareStep`、`activeTools`、`toolChoice`；记录 step/tool error |
| `electron/aiGeneration/ipcHandlers.ts` | 共用生产/评测装配；按 surface 和 runtime state 动态工具面 |
| `electron/aiGeneration/tools/searchKnowledge.ts` | 增加单 query canonical adapter；全量 result 与 model observation 分离 |
| `electron/aiGeneration/tools/getContext.ts` | 缩减模型参数，保留内部兼容参数 |
| `electron/aiGeneration/tools/searchExact.ts` | 统一 observation；明确 exhaustive/fresh 语义 |
| `electron/aiGeneration/tools/listDocuments.ts` | 统一 observation；精确 total 与完整列表分开 |
| `electron/aiGeneration/tools/queryNodes.ts` | 接通生产快照后再暴露；优先单 nodeType |
| `electron/aiGeneration/tools/evidenceLedger.ts` | 提供 runtime state 和 compact limits，不直接作为模型 payload |
| `electron/aiGeneration/finalAnswerGuard.ts` | 加 claim-level citation support |
| `scripts/rag-eval-agentic.ts` | 不再手拼近似工具面，复用生产 assembly |

## 13. 最终判断

对当前项目而言，最大适配模型后训练的核心不是增加更多 agentic prompt，也不是再加一个证据动作控制器，而是降低模型接口的私有协议熵：

```text
更少的重叠工具
更短且唯一的 schema
一个动作对应一个 observation
统一的结果和错误语义
模型负责软决策
环境负责硬约束
内部 trace 与模型 context 分离
用跨模型 held-out 轨迹决定取舍
```

底层 hybrid retrieval、Evidence Ledger、freshness、completeness 和 proposal safety 已经构成了较好的执行基础。下一阶段应优先做模型适配层和生产同构评测，而不是继续扩展检索算法或增加新的 prompt-only 控制协议。
