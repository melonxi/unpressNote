# Agentic RAG 分阶段施工文档

版本：v0.1  
日期：2026-07-24  
状态：Implementation Plan，尚未开始实现  
上游方案：[Chat / Grounded RAG / Agentic RAG 升级方案](./agentic-rag-upgrade-plan.md)  
相关设计：[基于 Tiptap 的个人知识库 Agent —— 检索系统设计方案](./tiptap-knowledge-agent-design.md)

---

## 0. 文档目的与使用方式

本文把上游产品/架构方案拆成可顺序执行、可单独验收、可回滚的施工阶段。后续实施任务应以“一个阶段或一个明确子阶段”为单位，不应一次跨越多个未验收阶段。

每个阶段均给出：

- 目标；
- 前置条件；
- 涉及模块、文件与职责；
- 数据模型、API、IPC 或工具契约变更；
- 详细实施步骤；
- 测试与评估；
- 验收条件；
- 回滚或兼容策略；
- 风险与未决问题。

### 0.1 标记约定

- **[已验证]**：已通过当前仓库代码或现有文档确认。
- **[建议]**：本施工计划推荐的实现方式，当前尚未实现。
- **[待验证]**：必须通过实验、评测、代码 spike 或产品决策确认。
- **[决策门]**：未作出决定前，不应进入依赖该决定的实施步骤。

### 0.2 施工纪律

1. 每阶段先补测试或冻结基线，再改生产路径。
2. 新契约先以版本化字段旁路接入，旧字段在兼容窗口内保留。
3. Agent 与 Grounded RAG 可以采用不同编排 policy，但必须共享证据 schema、Ledger、Assessment Engine、citation 与预算口径。
4. `assessEvidence` 是可选只读工具；自动 `evidenceState` 和代码级 Final Guard 不得依赖模型是否调用它。
5. Agent adapter 是原子能力，不得在内部固定串联其他 adapter。
6. 只有具备 scope、`total/returned/truncated` 和语料版本证明的穷举结果才能声明完备。
7. 任何写入笔记的能力继续使用 proposal + 用户确认，不纳入本轮只读知识工具的授权范围。

---

## 1. 已验证施工基线

### 1.1 当前模式与调用链

**[已验证]** 当前 UI 和 store 已有三种模式：

- `no-rag`：纯 Chat；
- `forced-rag`：renderer 内执行 rewrite、expand、`performRAG(k=5)`、grounded prompt；
- `agentic`：Electron 主进程注册工具并通过 AI SDK 多步生成。

主要入口：

- [`DocChatContent.vue`](../../src/components/AiAreaSubcomponents/AiBarSubcomponents/DocChatContent.vue)
- [`docChatStore.js`](../../src/store/docChatStore.js)
- [`ipcClient.js`](../../src/services/aiGeneration/ipcClient.js)
- [`ipcHandlers.js`](../../electron/aiGeneration/ipcHandlers.js)
- [`generationClient.js`](../../electron/aiGeneration/generationClient.js)
- [`preload.js`](../../electron/preload.js)

### 1.2 当前检索与证据能力

**[已验证]**：

- [`RagVector.js`](../../electron/RagVector.js) 提供 `performRAG()`、`performKeywordRAG()`、`readNoteRows()`；
- [`adaptiveRagController.js`](../../electron/aiGeneration/tools/adaptiveRagController.js) 负责 query preparation、初次检索、readiness、最多一次 fallback 与 deadline；
- [`evidenceReadiness.js`](../../electron/aiGeneration/tools/evidenceReadiness.js) 已有确定性 fast path、可选 LLM judge、strategy-specific thresholds 和 `answerPolicy`；
- [`corpusAccessSession.js`](../../electron/aiGeneration/tools/corpusAccessSession.js) 已有授权 noteId、全局 citation counter 和 follow-up budget，但尚无跨工具 Evidence Ledger；
- [`grounding.js`](../../src/rag/citation/grounding.js) 已有 evidence 规范化、grounded message 和 citation validation 基础；
- `searchNotes` 会把 readiness 与 adaptive trace 返回给 Agent；`readNote`、`keywordSearchNotes` 尚不做跨工具聚合评估。

### 1.3 当前数据边界

**[已验证]**：

- 笔记主数据位于 renderer 的 Dexie `NotesDB`，schema 定义在 [`noteStore.js`](../../src/store/noteStore.js)；
- 向量/关键词索引位于 Electron 主进程，索引写入由 [`ragStore.js`](../../src/store/ragStore.js) 从 renderer 发起；
- 当前 chunk metadata 包含 `noteId/chunkId/chunkIndex/headingPath/blockType/tokenEstimate/contentHash/source/timestamp`；
- [`tiptapChunker.js`](../../src/rag/chunking/tiptapChunker.js) 生成的 `chunkId` 由 `noteId + chunkIndex + contentHash` 构成，不是稳定 node ID；
- [`noteRetrievalService.js`](../../electron/knowledge/noteRetrievalService.js) 已为 MCP 提供 search/read 封装，但尚未承载本文的 Ledger、Assessment 或完备性契约。

### 1.4 当前测试与评测入口

**[已验证]** `package.json` 已提供：

```text
npm run test:ai-generation
npm run test:rag
npm run test:rag-retrieval
npm run test:security
npm run test:mcp
npm run test:metrics
npm run test:ci
npm run lint:core
npm run eval:rag:baseline
npm run eval:rag:retrieval
npm run eval:rag:agentic
npm run eval:rag:agentic-rollup
npm run eval:rag:fallback
npm run eval:rag:corpus-access
npm run eval:perf
```

这些入口是后续阶段的最低回归集合，不应另起一套无法与现有报告比较的评测体系。

---

## 2. 总体施工顺序与依赖

```mermaid
flowchart LR
    P0["阶段 0：基线与契约冻结"] --> P1["阶段 1：Evidence Ledger 与共享契约"]
    P1 --> P2["阶段 2：Assessment Engine 与自动 evidenceState"]
    P2 --> P3["阶段 3：Grounded RAG direct 接入"]
    P2 --> P4["阶段 4：Agent adapter 与 ReAct 控制"]
    P4 --> P5["阶段 5：assessEvidence 与 Final Guard"]
    P5 --> P6["阶段 6：getContext / searchExact / listDocuments"]
    P6 --> P7["阶段 7：稳定节点、queryNodes 与可定位引用"]
    P3 --> P8["阶段 8：可观测性、灰度与收口"]
    P4 --> P8
    P5 --> P8
    P6 --> P8
    P7 --> P8
```

### 2.1 阶段合并限制

- 阶段 1 与阶段 2 可以在同一开发分支连续实施，但必须分别验收 Ledger 与 Assessment。
- 阶段 3 和阶段 4可并行开发，前提是阶段 2 的 schema 已冻结；上线顺序仍建议 Grounded 先于 Agent。
- 阶段 6 中 `getContext` 可先行；`searchExact/listDocuments` 依赖语料目录和完备性证明，不能因工具名已存在就提前宣称 exhaustive。
- 阶段 7涉及存储迁移和索引重建，必须独立发布，不与 Agent loop 大改捆绑。
- 阶段 8 贯穿收集数据，但“默认开启”必须在前置阶段全部通过后进行。

---

## 3. 跨阶段核心契约

本节先冻结目标形状。阶段实施可以从最小字段开始，但不得引入含义相同、名称不同的平行 schema。

### 3.1 `KnowledgeScopeV1`

**[建议]**：

```ts
type KnowledgeScopeV1 = {
  schemaVersion: 1
  kind: 'knowledge_base' | 'note' | 'document_set'
  noteId?: string
  documentIds?: string[]
  excludeTrash: true
  requireKnowledgeBase: true
  corpusRevision?: string
}
```

约束：

- scope 由 UI/host 固定，模型参数只能缩小，不能扩大；
- `documentIds` 必须去重、排序并设置服务端上限；
- `corpusRevision` 缺失或不匹配时，完备性只能是 `unknown/false`。

### 3.2 `EvidenceItemV2`

**[建议]** 在兼容当前 evidence 字段的基础上增加来源与证明信息：

```ts
type EvidenceItemV2 = {
  schemaVersion: 2
  citationId: number
  noteId: string
  noteTitle: string
  chunkId: string
  nodeIds?: string[]
  headingPath: string[]
  blockType?: string
  contentHash?: string
  content: string
  preview?: string
  sourceTool: 'searchKnowledge' | 'getContext' | 'searchExact' | 'listDocuments' | 'queryNodes'
  attemptId: string
  sampled: boolean
  exhaustive?: boolean
  scopeHash: string
}
```

兼容要求：旧 consumer 继续读取 `citationId/noteId/chunkId/content`；新字段不得改变现有引用编号语义。

### 3.3 `RetrievalAttemptV1`

```ts
type RetrievalAttemptV1 = {
  attemptId: string
  toolName: string
  strategy: string
  queryHash: string
  filtersHash: string
  startedAt: number
  elapsedMs: number
  status: 'ok' | 'no_evidence' | 'error' | 'aborted' | 'budget_exceeded'
  returned: number
  total?: number
  truncated?: boolean
  exhaustive?: boolean
  newCitationIds: number[]
  traceRef?: string
}
```

原始 query 可以存在 request-local trace 中，但匿名指标默认只保留规范化 hash。

### 3.4 `EvidenceStateV1`

```ts
type EvidenceStateV1 = {
  schemaVersion: 1
  sessionId: string
  sessionVersion: number
  status: 'sufficient' | 'partial' | 'no_evidence'
  answerPolicy:
    | 'answer_from_evidence'
    | 'answer_supported_parts_only'
    | 'abstain_no_evidence'
  confidence: number
  aspectCoverage: Array<{
    aspectId: string
    status: 'covered' | 'partial' | 'missing'
    citationIds: number[]
  }>
  missingAspects: string[]
  completeness: {
    required: boolean
    proven: boolean
    proofAttemptIds: string[]
    scopeHash?: string
    truncated: boolean
    reason: string
  }
  suggestedNextActions: Array<{
    toolName: string
    reason: string
    queryHint?: string
    noteId?: string
  }>
  stopReason:
    | 'sufficient'
    | 'exhaustive_complete'
    | 'budget_exhausted'
    | 'no_new_evidence'
    | 'aborted'
    | null
  budget: {
    toolCallsRemaining: number
    retrievalAttemptsRemaining: number
    judgeCallsRemaining: number
    contextReadsRemaining: number
    tokenRemaining?: number
    deadlineRemainingMs: number
  }
  assessmentTrace: {
    judgeUsed: boolean
    strategy: string
    configFingerprint?: string
    warnings: string[]
  }
}
```

规则：

- readiness/confidence 只能说明充分性，不能自动把 `completeness.proven` 设为 true；
- `suggestedNextActions` 不执行工具；
- `sessionVersion` 只在 Ledger 状态发生变化时递增；
- 无 evidence 时 `answerPolicy` 必须为 `abstain_no_evidence`；
- budget 数据由 host 计算，模型不可覆盖。

### 3.5 统一知识工具返回包络

```ts
type KnowledgeToolResultV1<T> = {
  schemaVersion: 1
  status: 'ok' | 'no_evidence' | 'partial' | 'error' | 'forbidden' | 'budget_exceeded'
  data: T
  evidence: EvidenceItemV2[]
  evidenceState: EvidenceStateV1
  attempt: RetrievalAttemptV1 | null
  instruction: string
}
```

**[建议]** 兼容期同时保留旧顶层 `count/evidence/readiness/trace`，新代码只依赖包络字段；移除旧字段需单独决策。

### 3.6 policy 定义

| policy | 调用者 | readiness 后行为 | 工具事件 |
|---|---|---|---|
| `single-pass` | 测试、低延迟档 | 只评估，不补救 | 无 Agent 事件 |
| `adaptive-grounded` | Grounded direct path | orchestrator 可做最多一次有界 auto-repair | retrieval progress，不发 Agent tool-call |
| `agent-search` | `searchKnowledge` adapter | 只返回自动 `evidenceState`，不依据 readiness 自动 second-search，不调用其他 adapter | 正常 Agent tool-call/result |

**[待验证]** 同 query 的 cross-rerank 是否算 `agent-search` 的原子检索内部策略。进入阶段 4 前必须以延迟、收益和可解释性评测决定；无决定时默认关闭自动 cross-rerank。

---

## 4. 阶段 0：冻结基线、评测集与变更门禁

### 4.1 目标

在重构前形成可复现基线，防止“结构更干净但质量、延迟或安全性退化”无法被发现。

### 4.2 前置条件

- 无代码依赖前置条件。
- **[决策门]** 确认用于开发与 holdout 的数据隔离规则；holdout 不能在调阈值时被反复查看。

### 4.3 涉及模块、文件与职责

现有文件：

- [`package.json`](../../package.json)：统一测试和评测命令；
- [`scripts/rag-eval-agentic.ts`](../../scripts/rag-eval-agentic.ts)：Agent 回答评测；
- [`scripts/rag-eval-retrieval.ts`](../../scripts/rag-eval-retrieval.ts)：检索指标；
- [`scripts/rag-eval-agentic-lib.ts`](../../scripts/rag-eval-agentic-lib.ts)：question fixture、citation、abstention 等评分；
- [`scripts/rag-eval-retrieval-lib.ts`](../../scripts/rag-eval-retrieval-lib.ts)：检索 fixture 与 objective 校验；
- [`scripts/eval-perf-baseline.ts`](../../scripts/eval-perf-baseline.ts)：性能基线；
- [`scripts/rag-calibrate-readiness-thresholds.ts`](../../scripts/rag-calibrate-readiness-thresholds.ts)：readiness 阈值校准。

**[建议新增]**：

- `scripts/rag-eval-evidence-state.js`：评估 `status/answerPolicy/missingAspects/completeness`；
- `scripts/rag-eval-tool-sequences.js`：评估 Agent 工具选择与序列；
- `fixtures/rag/evidence-state-questions.json`：充分性、多部分、无证据、完备性样本；
- `fixtures/rag/tool-sequence-questions.json`：exact/context/enumeration 期望工具轨迹。

具体 fixture 根目录应沿用仓库现有评测数据布局；实施时先用 `rg --files` 确认，不新建平行目录。

### 4.4 数据模型/API/IPC/工具契约变更

本阶段不改变生产契约，只冻结报告 schema：

```ts
type UpgradeBaselineReportV1 = {
  gitCommit: string
  generatedAt: string
  environmentFingerprint: string
  modelProfileFingerprint: string
  indexProfileFingerprint: string
  datasetVersion: string
  split: 'dev' | 'holdout'
  metrics: {
    retrieval: object
    answer: object
    citation: object
    abstention: object
    adaptive: object
    latency: object
    cost: object
  }
}
```

报告不得保存 API key、原始 profile 密钥或未脱敏用户笔记正文。

### 4.5 详细实施步骤

1. 运行 `npm run test:ci` 与 `npm run lint:core`，记录当前失败项，不把既有失败误算为本轮回归。
2. 运行现有 baseline、retrieval、agentic、fallback、corpus-access、perf 评测。
3. 固定运行环境指纹：Node/Electron 版本、模型接口类型、模型名、embedding/index profile、语料 revision。
4. 将样本按 objective 分类：
   - 普通事实/概念；
   - 多部分问题；
   - query mismatch；
   - ranking uncertain；
   - no evidence；
   - 精确字符串/编号；
   - 长文上下文；
   - “所有/哪些/一共/没有任何”等完备性问题；
   - 工具不应调用的通用问题。
5. 增加 tool sequence 评分，但阶段 0仅标记期望，不要求当前实现通过未来能力样本。
6. 冻结 dev/holdout manifest 和报告模板；阈值只用 dev 校准。
7. 在上游方案的待决策项中填入阶段 0 能确定的初始门槛；不能确定的保持 `[待验证]`。

### 4.6 测试与评估

- 单元测试：fixture schema、split manifest、报告 schema、指标聚合。
- 回归命令：`npm run test:ci`、`npm run lint:core`。
- 评测至少输出：Hit@K/Recall@K/MRR、faithfulness、citation valid/coverage、negative abstention、p50/p95、tool calls、retrieval attempts、judge calls、tokens。
- 为 completeness 单独输出：是否错误使用 semantic Top-K 宣称“全部”。

### 4.7 验收条件

- 同一环境重复运行两次，非模型随机指标一致；模型指标波动可解释并记录。
- dev/holdout 物理或清单隔离通过自动校验。
- 所有报告含环境、模型、索引和数据集版本。
- 未来能力样本有明确 `expected/unsupported-current` 标记，不污染当前基线。
- 形成阶段 1—8 共用的通过/阻断门槛表。

### 4.8 回滚或兼容策略

- 本阶段不改运行时，无运行时回滚。
- 新评测脚本失败不得阻塞既有 `test:ci`，直到其 schema 和样本稳定；稳定后再纳入 CI。

### 4.9 风险与未决问题

- **[待验证]** 本地不同模型/provider 的随机性是否需要分别建基线。
- **[待验证]** 真实语料是否足以覆盖 exhaustive 问题；不足时需加入合成但可人工核验的小语料。
- 风险：调参时污染 holdout；缓解：manifest 校验与只在里程碑运行 holdout。

---

## 5. 阶段 1：共享契约与 Evidence Ledger / Session

### 5.1 目标

把当前仅负责授权、citation 和 follow-up budget 的 session 演进为跨工具可信 Ledger，同时不改变现有工具的外部行为。

### 5.2 前置条件

- 阶段 0基线报告已保存且可重复运行。
- `EvidenceItemV2/RetrievalAttemptV1/EvidenceStateV1` 字段完成工程评审。

### 5.3 涉及模块、文件与职责

现有文件：

- [`corpusAccessSession.js`](../../electron/aiGeneration/tools/corpusAccessSession.js)：兼容入口；
- [`searchNotes.js`](../../electron/aiGeneration/tools/searchNotes.js)、[`readNote.js`](../../electron/aiGeneration/tools/readNote.js)、[`keywordSearchNotes.js`](../../electron/aiGeneration/tools/keywordSearchNotes.js)：Ledger 写入调用点；
- [`grounding.js`](../../src/rag/citation/grounding.js)：当前 evidence/citation 格式。

**[建议新增]**：

- `electron/aiGeneration/evidence/contracts.js`：版本、枚举、规范化和运行时校验；
- `electron/aiGeneration/evidence/evidenceLedger.js`：session 状态、写入、快照、预算与重复检测；
- `electron/aiGeneration/evidence/evidenceLedger.test.js`；
- `electron/aiGeneration/evidence/scope.js`：scope normalization/hash/containment；
- `electron/aiGeneration/evidence/evidenceMapper.js`：旧 evidence 到 `EvidenceItemV2` 的唯一映射。

### 5.4 数据模型/API/IPC/工具契约变更

**[建议]** Ledger 内部接口：

```ts
createEvidenceLedger({ sessionId, question, scope, budgets, noteIdHint })

ledger.beginAttempt({ toolName, strategy, query, filters })
ledger.commitAttempt(attemptId, { evidence, trace, total, returned, truncated, exhaustive })
ledger.failAttempt(attemptId, { error, status })
ledger.mapEvidence(items, { sourceTool, attemptId, sampled, exhaustive })
ledger.authorizeNoteId(noteId)
ledger.assertScope(candidateScope)
ledger.consumeBudget(kind, amount)
ledger.snapshot()
ledger.getVersion()
```

兼容层：

- `createCorpusAccessSession()` 暂时返回兼容 façade；
- 现有 `consumeAccess/mapEvidence/isAuthorized` 继续可用；
- 旧 `followUpsUsed/maxFollowUps` 从新 budget 派生；
- citation counter 单调递增，不因重复 evidence 重新分配 ID；建议按 `noteId + chunkId + excerpt range + contentHash` 去重。

### 5.5 详细实施步骤

1. 建立 `contracts.js`，只包含纯函数和常量，不依赖 Electron、模型或数据库。
2. 实现 `KnowledgeScopeV1` 规范化、稳定排序、hash 和“只能缩小不能扩大”检查。
3. 实现 Ledger 的 attempt 生命周期和预算账户，所有 mutation 增加 `sessionVersion`。
4. 实现 evidence 去重与 citation namespace；相同证据重复出现时复用 citationId，同时记录新的 attempt 来源。
5. 把当前 `authorizedNoteIds`、initial access、follow-up budget 迁入 Ledger，保留 façade API。
6. 先在工具单元测试中使用 Ledger，不改变工具返回结构。
7. 再让 `searchNotes/readNote/keywordSearchNotes` 写 attempt 和 evidence；新 Ledger 字段只放在不可见 trace 或测试快照中。
8. 增加 snapshot 红action：匿名指标不含正文、query、标题；调试 trace 是否保留正文由明确的本地 debug policy 决定。
9. 对异常、abort、budget exceeded 都关闭 attempt，禁止留下 `running` 状态。

### 5.6 测试与评估

- `evidenceLedger.test.js`：
  - citation 单调、去重与跨工具复用；
  - scope 扩大被拒绝；
  - note 授权继承；
  - tool/retrieval/judge/context 预算分别计数；
  - duplicate query + filters hash；
  - abort/error attempt 正确收口；
  - snapshot 不泄露未允许字段。
- 更新现有 `corpusAccessSession.test.js`，证明旧 API 行为未变。
- 更新三类工具测试，证明写 Ledger 不改变旧结果和 citation。
- 跑 `npm run test:ai-generation`、`npm run test:security`、`npm run test:ci`。

### 5.7 验收条件

- 现有工具测试全部通过，旧 consumer 无需修改。
- 一次 session 内所有知识工具共享 citation namespace、scope 和预算。
- 任意 attempt 都有终态；预算和 `sessionVersion` 可重复计算。
- 模型无法通过工具参数扩大 scope 或伪造 citation/evidence。
- 关闭新 Ledger 路径后可恢复旧 session 行为。

### 5.8 回滚或兼容策略

- 保留 `createCorpusAccessSession` façade 和旧返回字段至少两个后续阶段。
- **[建议]** 通过构造参数 `ledgerMode: 'legacy' | 'v1'` 切换，不在业务代码散布多个环境变量。
- 回滚时只切回 legacy façade；不得回退已生成的 citation ID 或复用不同语义的 schema version。

### 5.9 风险与未决问题

- 风险：跨工具 evidence 去重错误导致引用丢失；需以 excerpt range/contentHash 辅助识别。
- 风险：Ledger 保存全文导致内存增长；应设置 evidence 字符/token 上限，原始 trace 可只保留引用。
- **[待验证]** `citationId` 是否需要跨一次 assistant turn 持久化；本阶段默认只保证单次请求。

---

## 6. 阶段 2：权威 Assessment Engine 与自动 `evidenceState`

### 6.1 目标

把 readiness/sufficiency 从 `searchNotes` 的内部流程抽成唯一权威内核，并在每次 Ledger evidence 变化后自动产出 `EvidenceStateV1`。

### 6.2 前置条件

- 阶段 1 Ledger 已通过并能记录 attempt/evidence/budget。
- 阶段 0 有 readiness 与 adaptive outcome 基线。

### 6.3 涉及模块、文件与职责

现有文件：

- [`evidenceReadiness.js`](../../electron/aiGeneration/tools/evidenceReadiness.js)：复用 deterministic classifier、judge prompt/parser；
- [`readinessThresholds.js`](../../electron/aiGeneration/tools/readinessThresholds.js)：阈值和校准指纹；
- [`adaptiveRagController.js`](../../electron/aiGeneration/tools/adaptiveRagController.js)：当前评估调用者，后续降为 policy orchestrator；
- [`prepareQueries.js`](../../electron/aiGeneration/tools/prepareQueries.js)：query preparation。

**[建议新增]**：

- `electron/aiGeneration/evidence/assessmentEngine.js`；
- `electron/aiGeneration/evidence/evidenceState.js`；
- `electron/aiGeneration/evidence/completenessProof.js`；
- `electron/aiGeneration/evidence/assessmentCache.js`；
- 对应 `.test.js`。

### 6.4 数据模型/API/IPC/工具契约变更

```ts
assessEvidenceState({
  question,
  subgoals,
  ledgerSnapshot,
  policy,
  generate,
  signal,
}) => EvidenceStateV1
```

自动更新入口：

```ts
commitKnowledgeResult({ ledger, result })
  -> ledger.commitAttempt(...)
  -> assessEvidenceState(...)
  -> ledger.attachAssessment(evidenceState)
  -> { ...result, evidenceState }
```

`assessmentCache` key：`sessionId + sessionVersion + normalized goal/subgoals hash + assessment config fingerprint`。

### 6.5 详细实施步骤

1. 将 `evaluateEvidenceReadiness()` 作为旧适配层保留，先把纯判定逻辑移到 Assessment Engine 使用。
2. 建立 aggregate evidence view：按 citation 去重、按子目标归组、保留 tool/attempt/scope 来源。
3. 实现充分性：
   - 空 evidence → `no_evidence/abstain`；
   - strategy-specific 确定性 fast path；
   - 模糊时才调用有界 LLM judge；
   - judge 失败时使用保守 deterministic fallback。
4. 实现 aspect coverage：第一版允许一个默认 aspect；多部分问题通过显式 subgoals 或受限分解器形成多个 aspect。
5. 实现 completeness proof：只读取 exhaustive attempt 的 `scopeHash/total/returned/truncated/corpusRevision`；semantic evidence 永远不能单独证明完备。
6. 实现 suggested action mapper：
   - exact term 缺口 → `searchExact`；
   - 片段/章节缺口 → `getContext`；
   - 文档集合/计数缺口 → `listDocuments/queryNodes`；
   - query mismatch → 改写后的 `searchKnowledge`；
   - budget/no-new-evidence → stop。
7. suggested action 只返回数据，禁止在 Engine 内调用工具。
8. 每次 evidence-changing commit 自动更新状态；无变化的重复结果只更新 attempt/budget，不重复调用 judge，除非 goal 变化。
9. 保留旧 `readiness.finalLabel/answerPolicy` 投影，供当前 prompt 和测试使用。

### 6.6 测试与评估

- 单元测试矩阵：empty、enough、partial、mismatch、uncertain、多文档、多子目标、judge parse failure、timeout、abort。
- completeness 测试：
  - semantic Top-K 高分仍为 `proven=false`；
  - `truncated=true` 必为 false；
  - scope/corpusRevision 不匹配必为 false；
  - exhaustive + 完整返回才为 true。
- cache 测试：相同 version/goal 不重复 judge；Ledger version 变化必须失效。
- 回放阶段 0 readiness fixtures，比较旧/新 label 与 answerPolicy。
- 性能评估：fast path 占比、judge call rate、assessment p50/p95、token 增量。

### 6.7 验收条件

- Assessment Engine 是 readiness、answerPolicy 和 completeness 的唯一权威实现。
- 所有 evidence-changing 工具无需模型额外调用即可获得 `evidenceState`。
- Engine 不执行任何知识工具；测试能证明 suggested action 无副作用。
- holdout 上 no-evidence/faithfulness 不低于阶段 0允许门槛。
- judge 超时或解析失败会保守降级，不会错误升级为 sufficient/completeness proven。

### 6.8 回滚或兼容策略

- 旧 `evaluateEvidenceReadiness` export 保留为 façade，逐个 caller 迁移。
- `assessmentMode: 'legacy' | 'v1-shadow' | 'v1'`：shadow 只记录差异，不影响回答。
- 阈值 bundle 继续版本化；回滚代码时同时恢复匹配的 threshold fingerprint。

### 6.9 风险与未决问题

- **[待验证]** 多子目标拆分由规则、主 Agent 还是专用 judge 完成；第一版应允许 caller 显式传 subgoals。
- 风险：同一模型既作答又 judge 产生自我确认偏差；通过 deterministic fast path、严格 JSON 和 holdout 监控缓解。
- 风险：suggested action 过度具体会重新形成隐式 Router；Engine 只表达缺口和候选，不做唯一动作强制。

---

## 7. 阶段 3：Grounded RAG 接入共享 direct path

### 7.1 目标

把当前 renderer 内的 `forced-rag` 检索链迁入 Electron 主进程共享基础设施，保持“每轮必检索、无 Agent tool loop、只基于证据回答”的产品契约。

### 7.2 前置条件

- 阶段 2 Assessment Engine 和 `adaptive-grounded` policy 可用。
- 阶段 0 有 forced-rag 质量与延迟基线。
- **[决策门]** 确认 Grounded 默认使用 `adaptive-grounded`，或保留可选 `single-pass` 性能档。

### 7.3 涉及模块、文件与职责

现有文件：

- [`docChatStore.js`](../../src/store/docChatStore.js)：移除 renderer 内重复的 rewrite/expand/retrieve 编排；
- [`ragStore.js`](../../src/store/ragStore.js)：保留索引维护职责，不再作为 Grounded chat 的高层 orchestrator；
- [`ipcHandlers.js`](../../electron/aiGeneration/ipcHandlers.js)：可注册 direct retrieval IPC，或拆独立 handler；
- [`preload.js`](../../electron/preload.js)、[`ipcClient.js`](../../src/services/aiGeneration/ipcClient.js)：暴露 direct path；
- [`grounding.js`](../../src/rag/citation/grounding.js)：保留 grounded answer builder/citation validation。

**[建议新增]**：

- `electron/aiGeneration/retrieval/retrievalPrimitives.js`；
- `electron/aiGeneration/grounded/groundedRetrievalOrchestrator.js`；
- `electron/aiGeneration/grounded/groundedRetrievalOrchestrator.test.js`；
- `electron/aiGeneration/grounded/ipcHandlers.js`；
- `src/services/knowledgeRetrieval/ipcClient.js` 及测试。

### 7.4 数据模型/API/IPC/工具契约变更

**[建议]** IPC：

```ts
invoke('knowledgeRetrieval:grounded', {
  requestId,
  question,
  history,
  scope: KnowledgeScopeV1,
  policy: 'adaptive-grounded' | 'single-pass',
  limits?: { k?: number; deadlineMs?: number },
}) => {
  schemaVersion: 1,
  evidence: EvidenceItemV2[],
  evidenceState: EvidenceStateV1,
  rewrittenQuery: string,
  expandedQueries: string[],
  attempts: RetrievalAttemptV1[],
  trace: object,
}
```

事件：

- `knowledgeRetrieval:progress`：`prepare/retrieve/assess/repair/done`；
- 不发送 `aiGeneration:tool-call/tool-result`；
- abort 可复用 requestId，但 channel 应明确属于 retrieval 或使用统一 request registry。

### 7.5 详细实施步骤

1. 抽取 `retrievalPrimitives`，封装 `prepareQueries`、`ragVector.performRAG`、`toEvidenceList` 和 trace 读取；先保持旧行为。
2. 将 `runEvidenceGatedSearch` 改为 Grounded policy orchestrator 的兼容入口：初次 retrieve → 自动 assessment → 最多一次有界 repair → 再评估。
3. repair 规则第一版沿用当前已验证映射，所有内部 retrieval 都写入 Ledger 和 budget。
4. 注册 `knowledgeRetrieval:grounded` IPC、preload API 和 renderer client；所有 payload 经 plain-data 序列化。
5. 在 `docChatStore` 增加 v2 分支：调用 direct retrieval IPC，收到 evidence 后继续使用 grounded message builder 和现有文本生成接口。
6. 将 `assistantMessage` 保存 `evidenceState/attempts/retrievalTrace`；旧 `ragInfo/citations/standaloneQuery/queryExpansion` 继续填充。
7. 为无证据、partial、abort、timeout、索引未初始化分别定义 UI 和错误返回。
8. 先 shadow 对比旧/new evidence；再 opt-in 使用新结果；不要长期在每个真实请求双跑两次昂贵检索。
9. 新路径稳定前保留旧 renderer `performRAG` 分支和 preload API。

### 7.6 测试与评估

- orchestrator 单元测试：single-pass、enough fast path、一次 repair、repair budget 不足、judge timeout、abort。
- IPC 测试：payload 序列化、requestId 过滤、progress 顺序、abort cleanup、错误不泄露 stack/secret。
- store 测试：三种 mode 不串路；Grounded 不产生 Agent tool events；旧 message 可读取。
- contract test：相同输入/scope/policy 下 direct caller 与共享 primitive evidence 同构。
- 运行阶段 0 Grounded、retrieval、citation、perf 报告。

### 7.7 验收条件

- Grounded 每轮必有至少一个 retrieval attempt，除非请求在检索前被 abort/初始化失败。
- 最多一次 policy 允许的 auto-repair；实际 attempts 全部可观测并计入预算。
- 回答无 Agent tool-call/tool-result 事件。
- `answerPolicy=abstain_no_evidence` 时不会生成伪装成笔记事实的答案。
- citation valid/coverage、faithfulness 不低于阶段 0门槛；p95 和 token 增量在已批准预算内。
- 关闭 v2 后旧 forced-rag 路径仍能工作。

### 7.8 回滚或兼容策略

- renderer 保留 `groundedPath: 'legacy' | 'shadow' | 'v2'` 的单点切换，默认值按灰度阶段决定。
- 旧 `performRAG` IPC 在阶段 8收口前不删除。
- 新 message 字段全部可选；历史聊天不迁移也能显示。
- 发生高错误率时切回 legacy，不回滚索引数据。

### 7.9 风险与未决问题

- 风险：renderer → main 后 query generation 的 provider/profile 注入出现差异；需复用 `makeToolGenerate` 的 profile/abort 语义。
- 风险：progress 与 AI generation requestId 冲突；应使用 namespace 或统一 request registry。
- **[待验证]** adaptive-grounded 的质量收益是否值得额外 judge/repair 延迟。

---

## 8. 阶段 4：Agent 原子 adapter、自动 `evidenceState` 与 ReAct 控制

### 8.1 目标

让 Agent 在硬预算内自主组合知识工具；`searchKnowledge` 默认不在内部依据 readiness 自动执行 second-search 或调用其他 adapter。

### 8.2 前置条件

- 阶段 2 schema 与 Engine 已冻结。
- Agent baseline/holdout 和 provider tool-calling smoke test 可运行。
- **[决策门]** 确认 `searchNotes` 是直接改名、提供 alias，还是长期保留外部名称。推荐先 alias。

### 8.3 涉及模块、文件与职责

现有文件：

- [`searchNotes.js`](../../electron/aiGeneration/tools/searchNotes.js)：演进为 `searchKnowledge` adapter；
- [`adaptiveRagController.js`](../../electron/aiGeneration/tools/adaptiveRagController.js)：分离 `agent-search` 与 `adaptive-grounded`；
- [`ipcHandlers.js`](../../electron/aiGeneration/ipcHandlers.js)：构造 Ledger、注册工具、预算和 stop condition；
- [`generationClient.js`](../../electron/aiGeneration/generationClient.js)：多步 loop、事件和硬 fallback；
- [`agenticPrompt.js`](../../electron/aiGeneration/agenticPrompt.js)：改写为 evidenceState 与多工具策略；
- [`docChatStore.js`](../../src/store/docChatStore.js)、[`DocChatContent.vue`](../../src/components/AiAreaSubcomponents/AiBarSubcomponents/DocChatContent.vue)：保存与展示工具结果。

**[建议新增]**：

- `electron/aiGeneration/tools/searchKnowledge.js`；
- `electron/aiGeneration/tools/knowledgeToolAdapter.js`：统一 begin/commit/assess/return 包络；
- `electron/aiGeneration/agent/agentPolicy.js`：硬预算、重复 query、收益递减；
- 对应测试。

### 8.4 数据模型/API/IPC/工具契约变更

`searchKnowledge` input：

```ts
{
  query: string
  k?: number              // 服务端 clamp
  documentIds?: string[]  // 只能是 session scope 子集
}
```

output 使用 `KnowledgeToolResultV1`，并标记：

```ts
data: {
  rewrittenQuery: string
  expandedQueries: string[]
  sampled: true
}
```

事件兼容：

- `aiGeneration:tool-result` 增加可选 `result.evidenceState/sessionVersion/attempt`；
- UI 保存 `toolCalls[].evidenceState`，不要求历史记录存在；
- 请求 `options.tools` 兼容 `searchNotes`，新增工具名不得由 renderer 任意扩大为未授权集合。

### 8.5 详细实施步骤

1. 建立通用 adapter wrapper：schema 校验 → scope/budget → begin attempt → 原子操作 → Ledger commit → 自动 assessment → 标准包络。
2. 从 `searchNotes` 抽出原子 semantic/hybrid retrieve；query preparation、multi-query 和基础 rerank仍可在一次 adapter 内完成。
3. 新增 `policy: agent-search`：初次检索后立即返回 `evidenceState`；不执行 readiness 驱动的 second-search，不自动调用 exact/context/list。
4. 保留 `adaptive-grounded` 旧 fallback 逻辑，只供 direct orchestrator 调用。
5. 建立 `searchNotes` alias：同一 execute 实现、同一 schema，不维护两套算法；tool result 标记 canonical name。
6. 修改 Agent prompt：
   - 读取 `evidenceState` 而不是自行解释 raw score；
   - partial 时根据缺口选工具；
   - completeness required 时必须使用 exhaustive 工具；
   - 不原样重复 query；
   - `suggestedNextActions` 是候选而非命令。
7. 在 orchestrator 代码中执行：最大 steps、工具调用数、retrieval attempts、judge calls、context reads、deadline、duplicate hash、连续无新 evidence。
8. 更新 renderer 保存/展示：展示 tool、证据数、readiness/partial/no evidence、截断与预算终止；不把自动 assessment 伪装成额外 tool-call。
9. 先只开放 `searchKnowledge`，其他工具在阶段 6逐个加入；proposal tools 预算独立且行为不变。

### 8.6 测试与评估

- adapter contract：所有成功/失败路径都返回包络和最新 state。
- 关键测试：一次 `searchKnowledge` 在 `agent-search` 下只产生一次语义 retrieval attempt，不触发 second-search 或其他 adapter。
- Agent loop 测试：partial → Agent 可选择不同工具；duplicate 被 host 拦截；连续无新增 evidence 停止；budget 终止。
- alias 测试：`searchNotes/searchKnowledge` 结果语义一致，citation namespace 一致。
- prompt 测试：不再要求同一问题永远只能一次搜索，而是要求受预算、非重复、由缺口驱动。
- provider smoke：Anthropic 与至少一个 OpenAI-compatible endpoint 的多步 tool result。
- 运行 agentic compare/rollup、tool-sequence、citation、perf。

### 8.7 验收条件

- Agent 能在不同样本上选择 semantic、context、exact 或 enumeration 的预期类别；未上线工具应返回明确 unavailable，而不是幻觉调用。
- `searchKnowledge` 不形成内部跨工具固定链路。
- 每个知识工具结果均含自动 `evidenceState`；Agent 不调用额外评估工具也能继续决策。
- scope、duplicate、预算和 no-new-evidence 都由代码执行，不仅依赖 prompt。
- proposal create/append/edit 的用户确认流程无回归。
- provider 不支持 tool calling 时有清晰错误或回退，不误进入 Grounded。

### 8.8 回滚或兼容策略

- 保留 `searchNotes` 名称和现有 renderer `options.tools` 至少一个兼容周期。
- `agentPolicy: 'legacy-adaptive' | 'react-v1-shadow' | 'react-v1'` 单点切换。
- shadow 模式只记录“v1 会建议什么”，不让模型实际多调用尚未开放的工具。
- 回滚到 legacy 时继续读取新 message 的可选字段，但不依赖它们。

### 8.9 风险与未决问题

- 风险：取消 tool 内 repair 后单次检索质量下降；以工具选择正确率和总任务成功率评估，而不是只看首检索。
- 风险：工具增多造成选择混乱；分阶段开放、精简 description、fixture 约束。
- **[待验证]** cross-rerank 留在原子 retrieve 内还是交给 Agent 作为策略参数。

---

## 9. 阶段 5：可选 `assessEvidence` 与代码级 Final Guard

### 9.1 目标

提供跨工具、跨子目标的显式证据复评能力，同时建立不依赖模型自觉的最终引用、answerPolicy 和完备性防线。

### 9.2 前置条件

- 阶段 4 ReAct loop 能消费 `evidenceState`。
- Ledger 有稳定 `sessionVersion` 和 assessment cache。
- **[决策门]** 确认严格 guard 失败时采用“安全替换”“一次受限重试”还是“阻断并报错”。推荐安全替换为默认，重试受预算控制。

### 9.3 涉及模块、文件与职责

**[建议新增]**：

- `electron/aiGeneration/tools/assessEvidence.js`；
- `electron/aiGeneration/evidence/finalGuard.js`；
- `electron/aiGeneration/evidence/completenessIntent.js`；
- `electron/aiGeneration/evidence/citationValidator.js`；
- 对应测试。

现有修改点：

- [`ipcHandlers.js`](../../electron/aiGeneration/ipcHandlers.js)：注册只读工具；
- [`generationClient.js`](../../electron/aiGeneration/generationClient.js)：严格场景缓冲、验证和降级；
- [`grounding.js`](../../src/rag/citation/grounding.js)：复用/迁移 citation validation；
- [`agenticPrompt.js`](../../electron/aiGeneration/agenticPrompt.js)：说明 assess 适用场景；
- [`docChatStore.js`](../../src/store/docChatStore.js)：保存 guard outcome。

### 9.4 数据模型/API/IPC/工具契约变更

`assessEvidence`：

```ts
input: {
  goal?: string
  subgoals?: Array<{ id: string; question: string }>
  focus?: string
}

output: {
  schemaVersion: 1
  status: 'ok'
  evidenceState: EvidenceStateV1
  assessedSessionVersion: number
  cacheHit: boolean
  instruction: string
}
```

禁止 input 包含 evidence、citationId 列表、scope 或预算覆盖字段。

Final Guard：

```ts
validateFinalAnswer({
  mode,
  question,
  answer,
  ledgerSnapshot,
  evidenceState,
}) => {
  ok: boolean
  violations: Array<'invalid_citation' | 'unsupported_completeness' | 'policy_violation' | 'scope_violation'>
  action: 'pass' | 'safe_replace' | 'retry_once' | 'block'
  safeAnswer?: string
}
```

### 9.5 详细实施步骤

1. 实现 `assessEvidence` adapter：只读 Ledger，使用 cache，不 consume corpus access；judge 成本计入 judge/token/deadline。
2. 对相同 `sessionVersion + goal hash` 重复调用直接 cache hit；连续重复调用由 orchestrator 拦截或不计新 step 收益。
3. 实现 completeness intent 检测，至少覆盖“所有/全部/一共/没有任何/只有这些”等高风险断言，并保留可测试词表。
4. 实现 citation validator：解析 `[N]`，校验 ID 属于当前 Ledger、引用未越 scope、引用内容仍匹配 contentHash。
5. 实现 pre-generation guard：根据 evidenceState 注入强制 answer policy；缺 exhaustive proof 时禁止完整性措辞。
6. 实现 post-generation guard：验证实际文本。高风险请求在输出前缓冲；验证失败时安全替换或一次受限重试。
7. Grounded 和 Agent 共用 guard；Chat 不要求 citation，但不得误带知识库 provenance。
8. 将 `guardOutcome` 写入消息和匿名 metrics，不保存原始违规正文。
9. UI 对安全替换显示简短原因，不暴露内部 prompt 或阈值。

### 9.6 测试与评估

- assess 工具测试：只读、scope 不可覆盖、cache、生效预算、无检索副作用。
- final guard 测试：有效/无效 citation、跨 session citation、semantic-only 完备性断言、truncated exhaustive、answerPolicy violation。
- 流式测试：严格缓冲期间不提前发送违规 token；abort 能释放 buffer/request。
- 评测：误拦截率、漏拦截率、安全替换率、重试成功率、额外延迟。
- 攻击测试：模型在参数中伪造 evidence/scope/citation；工具必须拒绝未知字段或忽略不可信字段。

### 9.7 验收条件

- Agent 不调用 `assessEvidence` 也会经过自动 assessment 和 Final Guard。
- `assessEvidence` 不产生 retrieval attempt，不授权新文档，不改变 citation namespace。
- 没有 exhaustive proof 时，最终输出不能声称“全部/没有任何”等完整结论。
- 无效 citation 不会作为成功回答流出；guard 失败路径可解释、可观测、可 abort。
- 严格 guard 的 p95 延迟在批准门槛内。

### 9.8 回滚或兼容策略

- `assessEvidence` 可从 tool registry 独立关闭，不影响自动 state。
- Final Guard 分 `observe | enforce-high-risk | enforce-all-grounded` 三档；灰度先 observe，再只强制高风险。
- 回滚 guard 不回滚 Ledger/schema；记录的 guardOutcome 为可选字段。

### 9.9 风险与未决问题

- 风险：中文完整性措辞检测漏报或误报；结合问题 intent、输出词表和人工 badcase 迭代。
- 风险：严格缓冲损害流式体验；只对高风险问题启用全缓冲，其余可观察后置验证。
- **[待验证]** citation 与 claim 的语义支撑验证是否进入本阶段；第一版至少保证 ID 有效与完备性安全。

---

## 10. 阶段 6：`getContext`、`searchExact` 与 `listDocuments`

### 10.1 目标

补齐 Agentic RAG 的上下文展开、精确穷举和文档集合能力，使“片段不完整”“精确词”“哪些/多少”分别有正确工具。

### 10.2 前置条件

- 阶段 5 的 Ledger、assessment、guard 可消费 exhaustive metadata。
- **[决策门]** 定义主进程如何取得可信文档目录和 corpus revision。
- **[决策门]** 验证现有 keyword index 能否做完整扫描；不能证明时必须新建 exact scan 实现，现有工具继续叫 `keywordSearchNotes`。

### 10.3 涉及模块、文件与职责

现有文件：

- [`readNote.js`](../../electron/aiGeneration/tools/readNote.js)：`getContext` 基础；
- [`keywordSearchNotes.js`](../../electron/aiGeneration/tools/keywordSearchNotes.js)：Top-K lexical 基础，但不是 exhaustive；
- [`RagVector.js`](../../electron/RagVector.js)：索引行读取、keyword/hybrid；
- [`noteRetrievalService.js`](../../electron/knowledge/noteRetrievalService.js)：MCP search/read 兼容；
- [`noteStore.js`](../../src/store/noteStore.js)：文档目录主数据；
- [`ragStore.js`](../../src/store/ragStore.js)：知识库文档索引输入。

**[建议新增]**：

- `electron/aiGeneration/tools/getContext.js`；
- `electron/aiGeneration/tools/searchExact.js`；
- `electron/aiGeneration/tools/listDocuments.js`；
- `electron/knowledge/knowledgeCatalogRepository.js`；
- `electron/knowledge/exactSearchRepository.js`；
- `src/services/knowledgeCatalog/snapshot.js`；
- 对应测试。

### 10.4 数据模型/API/IPC/工具契约变更

`getContext`：

```ts
input: {
  noteId: string
  mode: 'outline' | 'section' | 'full_doc'
  sectionId?: string
  cursor?: string
  maxChars?: number
}

data: {
  noteId: string
  toc?: object[]
  evidence: EvidenceItemV2[]
  hasMore: boolean
  nextCursor?: string
  truncated: boolean
}
```

`searchExact`：

```ts
input: {
  pattern: string
  match: 'literal' | 'case_sensitive' | 'regex'
  documentIds?: string[]
  cursor?: string
  limit?: number
}

data: {
  matches: EvidenceItemV2[]
  totalHits: number
  returned: number
  truncated: boolean
  scannedDocuments: number
  scopeHash: string
  corpusRevision: string
  exhaustive: boolean
}
```

`listDocuments`：

```ts
input: {
  titleContains?: string
  tagIds?: string[]
  updatedAfter?: string
  updatedBefore?: string
  parentId?: string
  cursor?: string
  limit?: number
}

data: {
  documents: Array<{ id: string; title: string; parentId: string; updatedAt: string; path?: string }>
  total: number
  returned: number
  truncated: boolean
  scopeHash: string
  corpusRevision: string
  exhaustive: boolean
}
```

**[建议]** renderer 在一次请求开始时生成可信 `KnowledgeCatalogSnapshot`，通过 IPC 传给主进程并冻结进 Ledger；模型不可见也不可修改原始 snapshot。若未来建立主进程只读 repository，可替换 snapshot 来源但保持契约。

### 10.5 详细实施步骤

#### A. `getContext`

1. 将 `readNote` 的 TOC、section、cursor、分页逻辑抽到共享 service。
2. 增加显式 `mode`，不再依靠参数缺失隐式推断所有行为。
3. 保留 `readNote` alias；旧无 mode 调用映射为当前默认行为。
4. 读取前检查 Ledger 授权：来自用户 scope 或之前 evidence；禁止任意 noteId 遍历。
5. evidence 写 Ledger，分页读取计入 context budget；cursor 必须绑定 session/note/mode/section。

#### B. `listDocuments`

1. 定义 renderer catalog snapshot，只含必要 metadata，默认排除 trash 和非知识库文档。
2. 计算 `corpusRevision`：至少包含知识库文档 ID、updatedAt/content revision 和索引 profile；算法版本化。
3. 主进程冻结 snapshot、校验 scope、提供稳定排序和 cursor。
4. 所有返回都给出 total/returned/truncated；只有完整 snapshot + scope 匹配才 `exhaustive=true`。

#### C. `searchExact`

1. 对现有 keyword index 做 spike：验证能否遍历 scope 内全部 indexed chunks、报告 total 且不受 Top-K/maxPerNote 截断。
2. 若不能，建立独立 exact scanner/repository；禁止仅把 `k` 调大后改名。
3. literal/case-sensitive 先上线；regex 需设置复杂度、长度、超时与 ReDoS 防护，可后置。
4. 每个 match 返回位置、contentHash、note/chunk/node（若可用）和 citation；分页不影响 total。
5. 只有 index coverage 与 catalog revision 一致才 `exhaustive=true`；否则返回 partial 并由 guard 禁止完备性结论。

#### D. Agent 接入

1. 按 `getContext → listDocuments → searchExact` 的工程可行性逐个注册，但这不是 Agent 的固定调用顺序。
2. 更新 prompt/description，明确每个工具的语义和停止条件。
3. 每个工具经独立 holdout 达标后才默认开放；现有环境开关在迁移期保留。

### 10.6 测试与评估

- `getContext`：授权、outline、section、全文分页、cursor 篡改、截断、citation 连续性。
- `listDocuments`：过滤、稳定排序、cursor、trash/非 KB 排除、total、revision 变化。
- `searchExact`：CJK/ASCII、大小写、特殊字符、跨 chunk、重复命中、分页、total、timeout、regex 安全。
- exhaustive oracle：对小型固定 Tiptap 语料做确定性全扫描，对比 total 和位置。
- Agent sequence：精确编号优先 exact、片段缺失用 context、文档计数先 list；同时允许 Agent 根据任务自由组合。
- 性能：全扫描 p50/p95、内存、最大语料、取消响应时间。

### 10.7 验收条件

- `getContext` 不能读取未授权 note，且所有 evidence 进入同一 citation namespace。
- `listDocuments/searchExact` 的 `total/returned/truncated/exhaustive/corpusRevision` 与 oracle 一致。
- revision 不匹配、索引陈旧或结果截断时 `completeness.proven=false`。
- 当前 `keywordSearchNotes` 在无法证明穷举前不更名、不承担“全部命中”承诺。
- Agent 工具选择正确率、faithfulness、延迟达到阶段 0设定门槛。

### 10.8 回滚或兼容策略

- `readNote` alias 保留，`getContext` 可独立下线。
- `keywordSearchNotes` 与 `searchExact` 并存；回滚 exact 不影响 lexical Top-K。
- catalog snapshot schema 带 version；未知版本拒绝，不静默猜测。
- 每个新工具有独立 registry 开关，关闭后 prompt 同步移除说明。

### 10.9 风险与未决问题

- **[待验证]** catalog snapshot 由 renderer 提供是否满足可信边界；替代方案是主进程维护只读镜像。
- **[待验证]** exact scanner 的存储后端与索引更新成本。
- 风险：完整扫描阻塞主进程；必须分页、可取消，必要时 worker 化。
- 风险：文档目录与向量索引 freshness 不一致；通过 corpus revision 和 guard 降级。

---

## 11. 阶段 7：稳定节点、`queryNodes` 与可定位引用

### 11.1 目标

建立稳定 Tiptap block ID 和结构节点索引，使 task/table/code/link/mention/heading 等查询可枚举，并让引用能定位回当前文档节点。

### 11.2 前置条件

- 阶段 6 已有 catalog revision、exhaustive 契约和 Final Guard。
- **[决策门]** 确认需要稳定 ID 的 node 类型、ID 写入规则、node index 后端和迁移备份方式。
- **[决策门]** 确认协作/导入场景出现 ID 冲突时的解决规则。

### 11.3 涉及模块、文件与职责

现有文件：

- [`tiptapChunker.js`](../../src/rag/chunking/tiptapChunker.js)：序列化、chunk 与 metadata；
- [`EditorCore.vue`](../../src/components/EditorCore/EditorCore.vue)：编辑器读写和定位接入点；
- [`ragStore.js`](../../src/store/ragStore.js)：重建索引与 metadata 写入；
- [`RagVector.js`](../../electron/RagVector.js)：LanceDB schema 和记录读写；
- [`indexRebuild.js`](../../electron/migration/indexRebuild.js)：索引迁移/重建模式参考。

**[建议新增]**：

- `src/rag/nodes/stableNodeIds.js`；
- `src/rag/nodes/structuredSerializer.js`；
- `src/rag/nodes/nodeRecord.js`；
- `electron/knowledge/nodeIndexRepository.js`；
- `electron/aiGeneration/tools/queryNodes.js`；
- `src/rag/citation/nodeLocator.js`；
- `electron/migration/stableNodeIdsMigration.js`；
- 对应测试。

### 11.4 数据模型/API/IPC/工具契约变更

`NodeRecordV1`：

```ts
type NodeRecordV1 = {
  schemaVersion: 1
  nodeId: string
  docId: string
  type: string
  attrs: Record<string, unknown>
  text: string
  breadcrumb: string[]
  position: number
  parentNodeId?: string
  contentHash: string
  docRevision: string
  updatedAt: string
}
```

`queryNodes`：

```ts
input: {
  types: string[]
  filters?: Record<string, unknown>
  documentIds?: string[]
  cursor?: string
  limit?: number
}

data: {
  nodes: NodeRecordV1[]
  total: number
  returned: number
  truncated: boolean
  scopeHash: string
  corpusRevision: string
  exhaustive: boolean
}
```

Chunk metadata 增加 `nodeIds[]`。这会改变 LanceDB schema，需要版本化 rebuild；旧 chunkId/citation 在兼容期继续可用。

### 11.5 详细实施步骤

1. 列出 block-level node allowlist：heading、paragraph、taskItem、listItem、table、codeBlock、blockquote、image、link/mention 的归属策略。
2. 实现稳定 ID 插件/规范化器：新节点创建时生成 UUID；已有合法 ID 保留；复制粘贴导致冲突时重写副本。
3. 实现 dry-run migration：扫描 NotesDB，报告需补 ID 的文档和未知 node，不写入。
4. 实现备份、分批 migration、幂等、失败恢复；每篇文档成功后再提交 revision。
5. 扩展 serializer：未知 node 不静默丢弃，记录 warning；生成 NodeRecord 和 chunk `nodeIds[]`。
6. 选择并实现 node index backend；支持按 doc 增量替换和 corpus revision。
7. 扩展 RAG index schema并触发版本化重建；向量可在 contentHash 未变时复用，但 metadata 必须更新。
8. 实现 `queryNodes` adapter、Ledger 写入、exhaustive proof 和预算。
9. 实现 renderer `nodeLocator`：按 nodeId 找位置、`scrollIntoView`、短暂高亮；找不到时按 chunk/heading 降级。
10. citation UI 同时支持 node 与旧 chunk 引用，记录定位成功率。

### 11.6 测试与评估

- ID 稳定性：普通文字编辑、前后插块、移动块、复制块、删除/撤销、导入导出。
- migration：dry-run、幂等、中断恢复、部分失败、备份恢复、未知 node。
- serializer golden tests：所有支持 node 类型和 attrs。
- node index：增量更新、删除、doc revision、total/truncated、并发重建。
- `queryNodes` oracle：与 Tiptap `doc.descendants` 确定性遍历结果逐项一致。
- citation 定位：成功、节点已删、revision 过期、旧 chunk fallback。
- 全量索引重建与启动性能。

### 11.7 验收条件

- 未删除节点在约定编辑操作后 ID 稳定，复制产生的新语义节点不复用原 ID。
- migration 可 dry-run、可恢复、幂等；用户数据有明确备份与失败提示。
- `queryNodes total/returned/truncated` 与 oracle 一致，且 scope/revision 匹配时才 exhaustive。
- 新 citation 能定位到当前文档节点；旧历史 citation 仍可展示并尽力定位。
- 未知 node 不静默丢失或被错误计入完备结果。

### 11.8 回滚或兼容策略

- 先写 ID 但不依赖 ID；确认稳定后再启用 node index/queryNodes。
- 保留旧 chunk metadata 列与引用解析至少一个发布周期。
- node index 是可重建派生数据，可删除重建；NotesDB migration 必须靠备份恢复而不是删除用户数据。
- 关闭 `queryNodes` 不影响 semantic RAG、exact 或 context。

### 11.9 风险与未决问题

- 风险：Tiptap schema/extension 对自定义 attrs 的保留不一致。
- 风险：大规模 NotesDB migration 失败；必须按文档提交并留恢复日志。
- **[待验证]** node index 使用 LanceDB 独立表、其他本地数据库或主进程镜像的权衡。
- **[待验证]** inline link/mention 是独立 node citation 还是归属最近 block。

---

## 12. 阶段 8：可观测性、灰度发布与旧路径收口

### 12.1 目标

用可回滚的本地灰度方式逐步启用新路径，验证质量、成本、稳定性和用户理解，最后决定是否移除旧路径。

### 12.2 前置条件

- 阶段 3—7 中计划启用的能力均通过各自验收。
- 阶段 0基线和 holdout 门槛可自动比较。
- 所有新路径都有独立关闭手段。

### 12.3 涉及模块、文件与职责

现有文件：

- [`proposalMetrics.js`](../../src/metrics/proposalMetrics.js)：当前匿名 dogfooding snapshot；
- [`DogfoodingMetrics.vue`](../../src/components/SettingsComponents/DogfoodingMetrics.vue)：本地指标展示；
- [`docChatStore.js`](../../src/store/docChatStore.js)：消息、toolCalls、usage 持久化；
- `scripts/rag-eval-*`：离线评测与 rollup。

**[建议新增]**：

- `electron/aiGeneration/observability/retrievalTelemetry.js`；
- `src/metrics/evidenceMetrics.js`；
- `scripts/rag-eval-upgrade-rollup.js`；
- `docs/next/agentic-rag-rollout-checklist.md`（进入发布阶段时再创建）；
- 对应测试。

### 12.4 数据模型/API/IPC/工具契约变更

匿名 telemetry 事件：

```ts
type RetrievalTelemetryV1 = {
  schemaVersion: 1
  requestIdHash: string
  mode: 'grounded' | 'agent'
  policy: string
  toolName?: string
  status: string
  elapsedMs: number
  attempts: number
  evidenceCount: number
  newEvidenceCount: number
  readinessStatus: string
  completenessRequired: boolean
  completenessProven: boolean
  judgeCalls: number
  stopReason?: string
  guardOutcome?: string
  promptTokens?: number
  completionTokens?: number
  errorCode?: string
}
```

默认禁止记录 query、answer、evidence 正文、笔记标题、路径和 noteId；调试数据必须由用户本地显式导出。

灰度状态：

```text
off → shadow → opt-in → default-on → legacy-removal-candidate
```

每项能力独立状态：Grounded v2、Agent ReAct v1、assessEvidence、Final Guard、getContext、searchExact、listDocuments、queryNodes。

### 12.5 详细实施步骤

1. 扩展 metrics 计数：工具类别、attempts、judge、evidence 增量、stopReason、guard、completeness、p50/p95。
2. 统一 main/renderer 时间口径；使用 requestId hash 关联事件，不保存原 requestId。
3. 建立 dashboard/本地页面：按 mode/policy/provider 展示质量代理指标和错误。
4. 建立 shadow：
   - Grounded 比较新旧 evidence/state，不双生成答案；
   - Agent 记录新 policy 决策建议，不执行未开放工具；
   - guard observe 只记录违规，不改变输出。
5. opt-in：仅开发者/设置入口开启，收集 badcase；每个 badcase 归因到索引、retrieval、assessment、tool choice、provider、guard、UI。
6. default-on 前运行全量 CI、dev eval、一次冻结 holdout、真实设备性能和 abort/恢复测试。
7. default-on 后保留快速回滚至少一个发布周期；监控 crash/error、p95、token、abstention、guard replace、工具重复率。
8. 只有新路径稳定且历史消息兼容后，才提出删除旧 forced-rag renderer 编排、legacy adaptive Agent 和旧字段的独立变更。
9. 删除前搜索所有 IPC/tool/schema consumer，给 migration note 和用户可恢复方案。

### 12.6 测试与评估

- telemetry schema、脱敏、聚合、percentile、旧 message 缺字段。
- 灰度状态机和每项开关独立性。
- shadow 不影响用户回答、预算和索引状态。
- 发布前矩阵：macOS 开发/打包、Anthropic/OpenAI-compatible、本地索引冷/热、无索引、abort、网络失败。
- 指标对比：阶段 0 vs shadow vs opt-in vs default-on。

### 12.7 验收条件

- 匿名指标不含用户正文、标题、路径、noteId 或密钥。
- 任一能力可独立回滚，不需要降级整个聊天系统。
- 默认开启前：质量/安全指标达到门槛，p95/token 在预算内，无新增高优先级数据损坏或 provider 兼容问题。
- Grounded/Agent 行为与产品模式契约一致，UI 不混淆 retrieval progress 与 Agent tool action。
- 旧路径删除有单独评审、兼容清单和恢复说明。

### 12.8 回滚或兼容策略

- 首选切换灰度状态，不回滚用户数据或索引 schema。
- 稳定 node migration 出现问题时关闭 node tools，使用备份恢复受影响文档，并回到 chunk citation。
- 新 message/telemetry schema 采用可选字段和版本号；旧客户端忽略未知字段。
- 旧 IPC/tool alias 在明确兼容期结束前保留。

### 12.9 风险与未决问题

- 风险：单用户 dogfooding 样本小，指标波动大；同时使用离线固定集与人工 badcase。
- 风险：shadow 双检索增加资源占用；限制采样率，避免双生成。
- **[待验证]** 何种真实指标触发重新考虑轻量 Router；本阶段只收集数据，不默认引入。

---

## 13. 阶段交付物与任务拆分建议

每个实施任务至少提交以下交付物：

1. 代码与相邻单元测试；
2. 契约/schema 变更说明；
3. 受影响调用链图或文字；
4. 运行过的命令与结果；
5. 基线/新结果对比；
6. feature/compat 开关与回滚步骤；
7. 未解决风险与下一任务依赖。

### 13.1 推荐任务粒度

| 任务 | 建议独立提交 | 不应混入 |
|---|---|---|
| Ledger contracts + scope | 是 | Grounded UI、Agent prompt |
| Ledger compatibility façade | 是 | 新工具 |
| Assessment Engine shadow | 是 | 强制 Final Guard |
| Grounded IPC/direct path | 是 | stable node migration |
| Agent `agent-search` policy | 是 | exact scanner |
| `assessEvidence` | 是 | Final Guard enforce-all |
| Final Guard observe/high-risk | 可拆两次 | node index |
| `getContext` alias | 是 | `searchExact` |
| catalog + `listDocuments` | 是 | stable node UUID |
| exact scanner | 是 | queryNodes |
| stable node ID migration | 必须独立 | Agent orchestration大改 |
| node index + queryNodes | 可拆两次 | legacy path 删除 |
| telemetry + rollout | 可拆 | 数据迁移 |

---

## 14. 全局验收矩阵

| 能力 | 必须证明 | 失败时行为 |
|---|---|---|
| Chat | 不访问知识库、不带 citation | 退回普通模型错误 |
| Grounded | 每轮检索、只基于证据、无 Agent tool event | abstain 或明确错误 |
| Agent | 可自主组合 adapter、硬预算、非重复 | 基于已有证据部分回答或 abstain |
| Ledger | scope/citation/budget/attempt 可追溯 | 拒绝工具结果，不猜测 |
| Assessment | deterministic fallback、judge 有界 | 保守 partial/no-evidence |
| evidenceState | 每次证据变化自动更新 | 禁止进入无状态回答 |
| assessEvidence | 只读、无检索副作用 | 返回 error，不改变 Ledger |
| Final Guard | 无效引用和虚假完备性不流出 | safe replace/retry/block |
| getContext | 仅授权文档、分页可恢复 | forbidden/invalid cursor |
| searchExact | total/truncated/revision 可验证 | 标记 partial，不宣称完整 |
| listDocuments | scope 与目录完整性可验证 | 标记 partial/unknown |
| queryNodes | 与文档遍历 oracle 一致 | 关闭 exhaustive 声明 |
| 稳定引用 | 节点 ID 稳定、可定位 | chunk/heading 降级 |
| 可观测性 | 无正文/密钥泄露、指标可关联 | 禁用 telemetry，不影响回答 |

---

## 15. 当前未决问题总表

进入相应阶段前必须处理：

1. Grounded 默认 `adaptive-grounded` 还是保留 `single-pass` 档。
2. Agent 同 query cross-rerank 属于原子检索还是显式下一动作。
3. `searchNotes` → `searchKnowledge` 的命名兼容周期。
4. Evidence Ledger 是否跨 assistant turn 持久化；默认仅 request-local。
5. subgoals 由 caller、主 Agent 或专用 judge 生成。
6. Final Guard 失败默认 safe replace、retry_once 还是 block。
7. renderer catalog snapshot 与主进程只读镜像的长期数据边界。
8. exact scanner 的后端、regex 范围和最大扫描预算。
9. corpus revision 如何同时证明 NotesDB 与索引 freshness。
10. 稳定 node ID 覆盖范围、冲突规则、备份与 migration UX。
11. node index 存储后端。
12. inline node citation 的归属与点击定位语义。
13. 各 provider 的最低 tool-calling 能力与失败降级。
14. 默认开启和旧路径删除的量化阈值。

任何未决问题如果影响数据不可逆迁移、scope 安全或完备性承诺，必须作为阻断项；仅影响命名或 UI 文案的问题可在兼容层下后置。

---

## 16. 完成定义

本施工计划整体完成，不等于“所有新工具代码已存在”，而是同时满足：

1. Chat、Grounded、Agent 三种模式契约均有自动测试和真实评测证明；
2. Grounded 与 Agent 共享 Retrieval Primitives、Evidence Ledger、Assessment Engine、evidence schema、citation 和预算口径；
3. Agent adapter 无固定串行链路，`agent-search` 不在 `searchKnowledge` 内替 Agent 自动选择跨工具 fallback；
4. Grounded direct path 可在明确预算内做有界 auto-repair；
5. 每次 evidence 变化自动生成 `evidenceState`；`assessEvidence` 只读且可选；
6. Final Guard 不依赖 prompt，能阻止无效引用和无证明的完整性断言；
7. exact/document/node 工具只有在可验证 exhaustive 时才作完备性承诺；
8. 稳定 node 引用可迁移、可定位、可回滚；
9. 可观测性不泄露用户内容，所有新能力可独立灰度与回滚；
10. 旧路径仅在兼容窗口、真实数据和独立删除评审完成后移除。

在以上条件满足前，不引入全局 LLM Router，也不以受限 Agent 替代 Grounded RAG。
