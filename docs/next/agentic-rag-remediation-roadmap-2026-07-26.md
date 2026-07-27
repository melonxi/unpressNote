# Agentic RAG 能力闭环改造路线图

> 状态：实施中（P0-1、P0-3、P1-2、P1-3、P1-4 核心实现已完成）  
> 基线日期：2026-07-26  
> 适用范围：文档问答的自动 Agentic 路径  
> 依据：当前工作区代码审计，不以现有项目设计文档为判断依据

## 1. 结论与目标

当前 Agentic 路径已经具备一个质量较好的检索基础：

- 语义向量与 BM25 混合检索；
- RRF 融合、查询改写、多查询和重排；
- 标题层级感知的文档切块与章节上下文扩展；
- Evidence Ledger、引用编号、检索预算和最终回答 guard；
- `searchKnowledge`、`getContext`、`searchExact` 等互补能力；
- 写操作采用 proposal，不直接修改笔记。

它已经适合普通事实检索、摘要和有限的跨文档比较，但尚未达到“可靠、通用、能够自动收敛的知识库 Agent”标准。当前主要问题不是继续增加相似的搜索工具，而是补齐以下闭环：

1. 知识内容与检索索引的一致性；
2. 索引新鲜度和可证明的 fail-closed 行为；
3. 与生产路径完全一致的轨迹评测和可观测性；
4. 结构化枚举和完整性证明；
5. 复杂问题的子目标级检索与证据覆盖；
6. 最终声明与引用之间的语义支持校验。

请求级 allowlist 和检索前硬作用域过滤属于条件性增强：当产品引入多文档选择、目录/标签范围、权限隔离，或评测证明残留索引会实质损伤召回时再实施，不再作为当前 P0 阻塞项。

总体验收目标：

- Agent 不使用过期、已移出知识库或已进入回收站的内容回答；
- 对“全部、多少、哪些、不存在”等问题能够证明结果完整，不能证明时明确降级；
- 对多部分问题能够识别每个子目标的证据缺口并进行有限修复；
- 每个知识性声明都能追溯到实际支持它的证据；
- 评测环境与生产工具注册、预算、guard 和作用域行为一致；
- 普通简单问题不因能力扩展而增加不必要的工具调用和上下文成本。

## 2. 当前生产工具面

前端在 Agentic 请求中声明 `searchKnowledge`、`getContext`、`searchExact` 和 `listDocuments`：

- `src/store/docChatStore.ts`

后端实际注册由环境开关、目录快照和 IPC 请求决定：

- `electron/aiGeneration/ipcHandlers.ts`

在仓库没有额外环境配置的默认情况下，Agent 的主要检索工具是：

| 工具 | 默认状态 | 作用 |
| --- | --- | --- |
| `searchKnowledge` | 开启 | 混合检索、重排并返回证据状态 |
| `getContext` | 开启 | 获取已命中文档或当前作用域内的上下文 |
| `searchExact` | 有 catalog 时开启 | 对冻结目录进行字面精确扫描 |
| `keywordSearchNotes` | 关闭 | 关键词修复检索 |
| `assessEvidence` | 关闭 | 显式证据评估 |
| `listDocuments` | 有 catalog snapshot 时开启 | 枚举知识库文档；精确计数与完整标题分页 |
| `queryNodes` | 未注册 | 查询任务、标题、表格、代码块等结构节点 |

另外三个笔记写入工具仅创建 proposal，由用户确认后执行。这一安全边界应当保留。

## 3. 实施原则

后续改造遵循以下约束：

1. **先正确、后智能。** 在解决索引一致性、新鲜度协议和生产路径评测前，不增加更激进的自动检索循环。
2. **保持小工具面和单一决策中心。** `searchKnowledge` 只扩展确定性检索能力；query planning、证据覆盖判断和下一动作选择归 Agent loop，只有功能边界明确且返回结构不同的能力才成为独立工具。
3. **完整性问题走确定性路径。** “所有、多少、哪些、不存在”不能仅依赖 top-k 语义检索。
4. **结果必须携带状态。** 检索结果除内容外，还应返回作用域、新鲜度、分页和完整性元数据。
5. **有限自动修复。** 每个检索循环都必须有页数、调用数、token、耗时或新增证据量停止条件。
6. **生产与评测共用装配逻辑。** 不允许在评测脚本中重新手工拼装一套近似工具组。
7. **不以单元测试替代轨迹评测。** 单元测试验证部件，端到端评测验证 Agent 是否正确选择和组合部件。

## 4. 任务总览

建议严格按照以下顺序实施：

- [x] P0-1：接通笔记生命周期与检索索引更新
- [x] P0-3：建立 revision、新鲜度和 fail-closed 协议
- [ ] P0-4：建立与生产完全一致的 Agentic 端到端评测
- [ ] P1-0：知识库请求作用域硬化（条件性）
- [ ] P1-1：开放文档枚举和结构节点查询能力
- [x] P1-2：收敛上下文读取工具
- [x] P1-3：加入子目标级查询规划和证据覆盖
- [x] P1-4：改造固定检索预算为任务感知预算
- [ ] P1-5：加入 claim-level 引用支持校验
- [ ] P2-1：评估并增强 chunk 的上下文元数据
- [ ] P2-2：建立动态工具暴露和长期质量监控

依赖关系：

```text
P0-1 ──> P0-3 ──> P0-4 ──> P1-1 ──> P1-3 ──> P1-4
                  │           │
                  └──> P1-2   └──> P1-5

P0-3 ──> P1-0（满足触发条件时）
P0/P1 完成后 ──> P2
```

---

## 5. P0：正确性与可验证性

### P0-1：接通笔记生命周期与检索索引更新

> 实施状态：已完成（2026-07-26）  
> 实现入口：`src/services/knowledgeIndexSync/knowledgeIndexSyncCoordinator.ts`

#### 问题

笔记内容编辑会更新 NotesDB 和节点索引，但当前代码没有在正常保存路径调用 `ragStore.updateDocumentInVectorStore`。该方法已经存在，却没有实际调用方。

相关代码：

- `src/store/noteStore.ts`：内容保存、标题修改、知识库状态和回收站生命周期；
- `src/store/ragStore.ts`：`updateDocumentInVectorStore`；
- `electron/rag/RagVector.ts`：向量数据写入和删除。

因此，用户编辑笔记后可能出现：

- NotesDB 是新内容；
- node index 是新内容；
- 向量/BM25 索引仍是旧内容；
- Agent 使用旧证据回答，但不知道数据已经过期。

移动到回收站也没有立即移除对应 RAG 数据，旧数据仍可能进入候选集。

#### 实施内容

- [x] 梳理笔记的全部检索相关生命周期事件：
  - 创建；
  - 正文修改；
  - 标题修改；
  - 加入知识库；
  - 移出知识库；
  - 移入回收站；
  - 从回收站恢复；
  - 永久删除。
- [x] 为这些事件定义统一的索引同步入口，不在多个 UI action 中零散拼接。
- [x] 内容和标题修改使用按 note ID 去重的 debounce/queue，避免每次按键重新嵌入。
- [x] 加入知识库或从回收站恢复时创建/更新索引。
- [x] 移出知识库、移入回收站或永久删除时立即使索引不可检索。
- [x] 处理应用退出、嵌入失败和队列中断后的恢复。
- [x] 单篇失败不能阻塞其他笔记的同步。
- [x] 记录最近索引错误，供 UI 或诊断日志读取。

#### 推荐设计约束

- 为每篇笔记保存单调递增的内容 revision 或稳定内容 hash。
- 索引记录必须保存其对应的 source revision/hash。
- 同一 note ID 的旧任务不能覆盖更新任务的结果。
- 删除/移出知识库应优先使文档不可检索，再做异步物理清理。
- 如果 NotesDB 与向量库无法使用同一事务，应使用可恢复的 outbox/queue，而不是假设两次写入总会同时成功。

#### 验收标准

- [x] 修改知识库笔记后，在约定同步时限内只能检索到新内容。
- [x] 修改标题后，标题相关搜索和引用展示都使用新标题。
- [x] 移入回收站或移出知识库后，该笔记不会进入任何检索候选。
- [x] 恢复或重新加入知识库后，可以正常重新检索。
- [x] 快速连续编辑不会导致旧索引任务覆盖新版本。
- [x] 嵌入进程失败并重启后，待同步任务可以恢复。
- [x] 对上述每个生命周期事件都有自动化测试。

实现说明：

- 同一协调器串行执行所有 RAG 写入，同一笔记的新请求会替换尚未执行的旧请求；
- 编辑事件使用 800ms 防抖，知识库、回收站和删除事件立即执行；
- 待处理任务持久化到 `knowledge-index-sync-jobs-v1`，失败时指数退避并保留到下次启动；
- 启动时先恢复未完成任务，再用缓存 upsert 对当前知识库笔记做轻量对账；
- `knowledgeIndexSyncStatus` 保存每篇笔记的 pending/indexing/ready/failed 等状态；
- source/index revision 的跨工具新鲜度协议仍归 P0-3，本项通过写入串行化保证旧任务不会在新任务之后覆盖索引。

#### 建议测试

- `edit -> search` 新旧内容对照；
- `rename -> exact search`；
- `knowledge -> trash -> search`；
- `trash -> restore -> search`；
- `knowledge off -> search`；
- 高频连续保存，只接受最后 revision；
- 模拟嵌入失败、应用重启和任务重放。

---

### P0-3：建立 revision、新鲜度和 fail-closed 协议

> 实施状态：已完成（2026-07-26）  
> 实现入口：`src/services/knowledgeIndexSync/knowledgeIndexRevisionState.ts`、`electron/aiGeneration/tools/evidenceLedger.ts`

#### 问题

`searchExact` 已经能够识别部分 stale index 状态，但普通语义检索、上下文读取和最终完整性判断没有共享一套新鲜度协议。

#### 实施内容

- [x] 定义所有检索工具共享的 freshness 元数据：

```ts
type RetrievalFreshness = {
  corpusRevision: string
  sourceRevision?: string
  indexRevision?: string
  status: 'fresh' | 'stale' | 'syncing' | 'unknown'
  staleDocumentIds?: string[]
}
```

- [x] 将 freshness 放入工具结构化返回值，而不是只写日志。
- [x] Evidence Ledger 聚合本轮所有证据的新鲜度。
- [x] 对普通事实问题：
  - stale 时允许明确标注风险后降级，或等待短时间同步；
  - 不得把 stale 状态伪装成正常成功。
- [x] 对完整性、否定和精确计数问题：
  - 只要作用域内存在 stale/unknown 文档，必须 fail-closed；
  - 禁止生成“全部、没有、仅有 N 个”等确定性结论。
- [x] 用户可区分“没有检索到证据”和“索引尚未同步”：工具返回结构化状态，最终保护文案给出等待同步或重新同步的操作提示。

#### 验收标准

- [x] 每次检索都可追溯到 corpus 和 index revision。
- [x] stale 状态进入 Evidence Ledger 和 final guard。
- [x] stale 时不会输出未经限定的否定或完整性声明。
- [x] 用户能得到可操作提示，例如“等待索引完成”或“重新同步知识库”。

实现说明：

- 笔记正文、标题或整篇替换时推进单调递增的 `knowledge_revision`，旧数据首次加载时从 revision 1 开始。
- 索引协调器在写入成功后才把该 source revision 记为 index revision；失败、进程中断或写入期间源内容再次变化时不会提前确认。
- revision 对账状态持久化到 `knowledge-index-revisions-v1`，应用重启后仍能区分 fresh、stale、syncing 和 unknown。
- Agent 请求中的冻结知识目录携带 source/index revision；普通语义检索、精确检索和上下文读取通过同一个 Evidence Ledger 继承状态。
- 使用未确认新鲜证据的普通事实回答会降级并要求明确提示风险；完整性、否定和精确计数即使已有穷举轨迹，也必须在整个作用域 fresh 后才能通过。
- final guard 会拦截未证明的完整性结论，也会拦截引用 stale 证据却不说明索引风险的普通事实回答。

验证覆盖：

- source/index revision 成功确认与失败后重启；
- fresh、stale、syncing、unknown 状态推导；
- stale 证据进入 Evidence Ledger；
- stale 使普通事实降级，并使已有穷举轨迹失效；
- `searchExact` 优先使用显式 revision 状态，不再被较新的行时间戳误判；
- final guard 对未提示 stale 风险的引用回答和陈旧索引上的完整性结论执行保守替换。

---

### P0-4：建立与生产完全一致的 Agentic 端到端评测

#### 问题

当前 `scripts/rag-eval-agentic.ts` 已装配 `searchKnowledge/getContext` 和 Evidence Ledger 预算，但仍没有完整复现生产中的统一工具 registry、catalog、`searchExact` 和 final-answer guard。

这意味着现有评测可以验证部分检索能力，但不能证明生产 Agent 的工具选择和多轮轨迹稳定。

#### 实施内容

- [ ] 抽取唯一的 Agentic runtime/tool registry builder。
- [ ] 生产 IPC 和评测脚本共同调用该 builder。
- [ ] 评测必须传入与生产相同的：
  - feature flags；
  - 工具 schema 和描述；
  - catalog 与作用域；
  - 调用预算；
  - Evidence Ledger；
  - final-answer guard；
  - 模型参数和最大步骤数。
- [ ] 保存完整轨迹：
  - 用户问题；
  - 模型每一步工具选择；
  - 工具参数；
  - 工具结果摘要；
  - evidence state；
  - guard 决策；
  - 最终回答和引用。
- [ ] 同时设置答案 grader 和轨迹 grader。
- [ ] 每个代表性问题至少运行多次，报告均值、方差和最差结果。
- [ ] 把 P0-1、P0-3 的生命周期与新鲜度场景纳入端到端用例。
- [ ] 如果 P1-0 被触发，把请求级作用域和越界干扰场景加入同一套端到端用例。

#### 最低评测切片

| 切片 | 需要验证的行为 |
| --- | --- |
| 无需检索 | 不调用工具，直接回答 |
| 普通事实 | 一次搜索即可回答 |
| 长文局部细节 | 搜索后调用上下文工具 |
| 精确字符串/数字 | 正确选择 `searchExact` |
| 跨文档比较 | 覆盖所有比较对象 |
| 多部分问题 | 每个子目标都有证据 |
| 无证据 | 正确拒答，不伪造引用 |
| 完整性问题 | 使用可穷举工具或 fail-closed |
| stale index | 不输出确定性完整结论 |
| 越界干扰文档 | 不进入候选和引用 |
| 工具错误 | 有限重试后明确降级 |
| 写入请求 | 只生成 proposal |

#### 核心指标

- 路由准确率；
- 工具选择准确率；
- 参数正确率；
- 检索召回率和证据精度；
- 子目标覆盖率；
- 引用有效率和引用支持率；
- 完整性声明正确率；
- 无证据拒答准确率；
- stale/越界证据泄漏率；
- 平均工具调用数、token 和延迟；
- 多次运行的成功率和最差轨迹。

#### 验收标准

- [ ] 生产和评测使用同一工具装配代码。
- [ ] 任意生产 feature flag 都能在评测中复现。
- [ ] 失败报告能够定位到路由、检索、工具选择、证据判断或生成阶段。
- [ ] CI 至少运行确定性单元测试和小型 Agentic smoke slice。
- [ ] 较大模型评测可离线运行，并保存版本化结果。

---

## 6. P1：能力闭环

### P1-0：知识库请求作用域硬化（条件性）

> 优先级调整：原 P0-2 于 2026-07-26 降级为条件性 P1。  
> 当前结论：后置 relevance/evidence grading 是 Agentic RAG 的正常设计，不应与权限或明确文档集合的硬过滤混为一谈。

#### 当前判断

当前产品是本地单用户知识库，全库模式的设计不变量是 RAG 索引只包含有效知识库笔记，单笔记模式也已经向底层传递 note ID。P0-1 完成后，正常状态下索引集合与有效知识库集合会通过生命周期 upsert/remove 保持一致，因此请求级 allowlist 不是当前 Agentic 路径的核心缺陷。

Evidence Ledger 在检索后评估相关性、充分度和引用资格是合理的 Agentic 行为。只有当它被迫丢弃本次根本不允许检索的文档，并因此造成安全边界或可测量的 top-k 召回损失时，才需要把硬作用域进一步下推。

#### 启动条件

满足以下任一条件时再实施：

- [ ] 产品支持用户选择多篇笔记、目录、标签或其他文档子集；
- [ ] 产品引入多用户、租户、ACL 或其他权限隔离；
- [ ] P0-1 的失败重试窗口造成可重复、可测量的合法召回下降；
- [ ] 评测发现越界旧行持续占据 top-k，并显著增加误拒答或修复调用；
- [ ] 合规或审计要求检索引擎本身证明候选集合没有越界。

#### 条件触发后的实施内容

- [ ] 定义可信的请求级 `KnowledgeScope`，包含 allowed note IDs 和 `corpusRevision`。
- [ ] scope 由应用状态生成，Agent 不能自行扩大 allowed note IDs。
- [ ] 向量和 BM25 在评分、top-k、RRF 和 rerank 之前使用同一 scope。
- [ ] `searchKnowledge`、`searchExact`、`getContext` 和结构化查询共享同一 scope。
- [ ] 单笔记模式继续使用数据库级 note ID filter。
- [ ] Evidence Ledger 保留后置检查，作为纵深防御。
- [ ] 空 scope 直接返回 no-evidence，不允许退化为无过滤全库搜索。

#### 验收标准

- [ ] top-k 的每个候选都属于本次 allowed catalog。
- [ ] 高相似越界文档不会占用合法候选名额。
- [ ] 向量与 BM25 的过滤语义一致。
- [ ] 冻结 catalog 与刷新 catalog 的行为明确且可测试。
- [ ] 增加硬过滤后，普通全库问题的召回、延迟和工具调用数没有明显回退。

---

### P1-1：开放文档枚举和结构节点查询能力

> 实施状态：`listDocuments` 已完成（2026-07-26）；`queryNodes` 按当前决策暂缓，不接入请求快照、不注册  
> 当前默认读取工具面：`searchKnowledge + getContext + searchExact + listDocuments`

#### 问题

`listDocuments` 和 `queryNodes` 已实现，但未进入默认 Agent 工具面。语义 top-k 无法可靠回答需要穷举的文档计数、任务列表、表格、标题或代码块问题。

#### 实施内容

- [ ] 将知识库 node index snapshot 通过请求传入 Agentic runtime。
- [x] 注册 `listDocuments`：
  - 分页；
  - 稳定排序；
  - catalog revision；
  - `hasMore/nextCursor`；
  - 完整枚举证明。
- [ ] 注册 `queryNodes`：
  - 支持节点类型过滤；
  - 支持 note ID、状态和字面条件；
  - 分页和稳定 cursor；
  - 返回结构位置及可引用证据。
- [x] `listDocuments` 随冻结 catalog snapshot 常驻开放；`queryNodes` 仍不开放。
- [x] `listDocuments` 枚举结果进入 Evidence Ledger，并携带可引用的 note ID。
- [x] final guard 区分两类证明：精确计数由首个完整目录扫描的 `total` 证明；完整标题列表必须绑定全部分页且 revision 一致。
- [x] cursor 强绑定筛选条件和 catalog revision；伪造、换筛选条件、过期或越界 cursor 均拒绝。
- [x] 工具 description 改为中文，并明确 `listDocuments` 不检索正文、`searchExact` 不支持正则表达式。

#### 验收问题

- [x] “知识库中有多少篇文档？”（部件与 final-guard 协议测试）
- [x] “列出全部文档标题。”（稳定排序、多页聚合与完整性协议测试）
- [ ] “列出所有未完成任务及其所属笔记。”
- [ ] “哪些笔记包含表格？”
- [ ] “列出代码块中出现某标识符的位置。”
- [ ] “是否没有任何未完成任务？”

#### 验收标准

- [x] 文档计数和标题枚举不依赖语义 top-k。
- [x] 文档目录多页使用稳定排序和绑定 offset，不会漏项或重复。
- [x] catalog revision 或筛选条件变化会使旧 cursor 失效。
- [x] 每个文档枚举项进入 Evidence Ledger，并携带 note ID 与 citation ID。

---

### P1-2：收敛上下文读取工具

> 实施状态：已完成（2026-07-26）  
> 唯一工具：`getContext`；Agentic `readNote` 已删除，不保留 alias 或兼容 builder  
> 当前协议：`searchKnowledge` 返回不包含动作建议的 `contextTargets`，是否调用 `getContext` 由 Agent 自主决定  
> 工具入口：`electron/aiGeneration/tools/getContext.ts`；纯内部的行整理、章节分页和 cursor 位于 `electron/aiGeneration/tools/noteContextCore.ts`

#### 问题

此前 `readNote` 与 `getContext` 能力重叠，且 `getContext` 只是前者的薄封装；这使工具名虽然不同，运行时实现、提示词和强制补读分支仍受旧协议支配。

#### 实施内容

- [x] 选择一个规范工具名，保留 `getContext`。
- [x] 统一参数：
  - note ID；
  - section/chunk anchor；
  - 前后文窗口；
  - 最大字符/token；
  - cursor。
- [x] 统一权限：只能读取当前作用域或已有合法证据授权的文档。
- [x] 合并描述、返回结构、错误码和测试；错误结果统一携带 schema、freshness 和预算状态。
- [x] 删除 Agentic `readNote` builder、prompt、`readHint` 强制补读和执行层 hard fallback，不保留工具 alias。
- [x] 将行标准化、章节分页和 cursor 编解码下沉为不对模型开放的 `noteContextCore`。
- [x] 将底层向量行读取 API 从历史命名收敛为中性的 `readIndexedNoteRows`，避免实现层继续依赖旧工具概念。
- [x] 修正前端请求声明为 `searchKnowledge + getContext`。
- [x] `searchKnowledge` 从实际 evidence 投影 `contextTargets`，只提供 noteId、anchorChunkId、headingPath、citationIds 和排序，不输出 `required/recommended` 或下一动作指令。
- [x] Agent 根据回答所缺的上下文自主选择是否调用 `getContext`；执行层不监听 `searchKnowledge` 结果进行强制补读。
- [x] 生产路径和 Agentic 评测均使用同一个 `getContext` 实现。

#### 验收标准

- [x] 模型只看到一个上下文读取工具。
- [x] 生产、测试和评测使用同一实现。
- [x] 长文分页、章节/锚点读取、越界访问和 stale cursor 状态都有测试。

---

### P1-3：加入子目标级查询规划和证据覆盖

> 实施状态：核心实现已完成（2026-07-26）  
> 待后续：真实 Agentic 轨迹基线验收；枚举完整性仍依赖 P1-1

#### 问题

当前多查询主要是原问题改写和同义扩展，不是真正的任务分解。复合问题可能召回很多相关片段，却没有覆盖全部子问题。

#### 推荐形态

保持 `searchKnowledge` 作为主要检索 facade，但 query plan 和证据覆盖状态属于 Agent loop，不能放在工具内部。最终输入输出、职责边界和迁移步骤以 [`searchKnowledge` Agentic V2 最终设计](./search-knowledge-agentic-v2-design-2026-07-26.md) 为准。

```ts
type KnowledgeQueryPlan = {
  intent: 'lookup' | 'compare' | 'enumerate' | 'verify' | 'summarize'
  subgoals: Array<{
    id: string
    question: string
    focusedQueries: string[]
    requiredEvidence: 'one' | 'multiple' | 'exhaustive'
  }>
}
```

#### 实施内容

- [x] 识别简单问题，继续走单查询快速路径。
- [x] Agent loop 只对复合问题产生有限子目标和聚焦查询。
- [x] `searchKnowledge` 按原样并行执行各查询，不在内部调用 LLM 改写、扩展或拆解。
- [x] `searchKnowledge` 跨查询合并、去重和重排，同时保留 `queryId/subgoalId` 证据归属。
- [x] Evidence Ledger 只维护检索尝试、证据、引用、revision、预算等客观事实。
- [x] Agent loop 根据 `subgoalId/retrievalMatches` 维护 `supported/partial/unsupported` 判断、citation IDs 和缺失证据。
- [x] 提示约束修复查询只针对未满足子目标，不能无差别重复原问题。
- [ ] 枚举型子目标路由到 `listDocuments/queryNodes/searchExact`，不强行走语义检索。
- [x] 限制子目标数量和查询数量，避免 planner 放大成本。
- [x] 删除 `searchKnowledge` 的 readiness、answer policy、suggested next actions 和 `contextHandoff`，改为 evidence、检索事实和 `contextTargets`。

#### 验收标准

- [ ] 简单问题的调用数和延迟不显著回退。
- [ ] 多部分问题的每个子目标都有独立 coverage 状态。
- [ ] 缺少某个子目标证据时，最终回答明确指出该部分不足。
- [ ] compare 问题不会只检索到一侧就生成对比结论。
- [ ] repair 调用能带来新增证据，否则立即停止。

---

### P1-4：改造固定检索预算为任务感知预算

> 实施状态：已完成（2026-07-26）  
> 代码落点：`taskBudgetProfile.ts` 负责确定性任务分类和预算档位，`evidenceLedger.ts` 统一执行硬限制，`ipcHandlers.ts` 将档位接入生产 Agent 运行时。

#### 问题

当前 Evidence Ledger 的共享访问预算接近“初始检索 + 两次后续访问”。它适合普通 `search -> context -> exact`，但无法稳定支持分页枚举、多子目标或一次工具错误后的修复。

#### 实施内容

- [x] 按任务类型建立预算 profile：

| 类型 | 预算倾向 |
| --- | --- |
| lookup | 少量调用，快速停止 |
| long-document | 允许上下文分页 |
| compare/multi-part | 按子目标分配 |
| enumerate | 按页推进，要求完整结束 |
| verify/absence | 允许精确扫描或结构枚举 |

- [x] 同时设置硬上限：
  - 最大工具调用；
  - 最大检索页数；
  - 最大读取 token；
  - 最大墙钟时间；
  - 最大失败重试；
  - 连续无新增证据次数。
- [x] 将预算使用情况放入 trace 和 evidence state，包括档位、已用量、上限、剩余额度和明确的耗尽原因。
- [x] final guard 区分“证据不存在”和“预算耗尽”；预算耗尽只能得出部分完成，不能据此声称知识库中不存在相关内容。

#### 实现说明

- 任务分类使用用户问题的确定性规则选择 `lookup`、`long_document`、`multi_part`、`enumerate` 或 `verify`，预算档位只提供上限，不增加 Agent 的最低调用次数。
- 工具在执行前按操作类型预占额度，`searchKnowledge` 还会用剩余墙钟时间中止已在执行的后端检索，避免只在下一次工具调用时才发现超时。
- Evidence Ledger 按唯一证据增量判断连续无进展；后端失败和“调用成功但没有新增证据”分别计数并返回不同停止原因。
- `getContext` 记录估算读取 token，枚举工具记录实际页数；所有默认 Agentic RAG 工具共享同一账本，因此无法绕开会话级限制。
- Agent 步数同时受调用方参数和任务档位约束，实际采用两者中的较小值，避免外部传入较高 `maxSteps` 绕开档位。

#### 验收标准

- [x] 普通问题不会因为高上限而自动多调用；`lookup` 保持低上限，提示词明确“上限不是调用目标”。
- [x] 合理页数内的枚举任务能够完成；测试覆盖 4 页确定性枚举及完整结束状态。
- [x] 无新增证据时不会循环改写同一问题；连续无新增证据达到阈值后返回 `no_progress`。
- [x] 预算耗尽时输出明确的部分完成状态；测试覆盖 `budget_exhausted` 与普通无证据状态的区分。

---

### P1-5：加入 claim-level 引用支持校验

#### 问题

当前 final guard 可以检查引用 ID 是否有效、是否来自允许证据以及完整性条件，但不能确认某条引用在语义上是否支持引用它的那句话。

#### 实施内容

- [ ] 将草稿回答拆分成原子知识性声明。
- [ ] 为每个声明提取关联引用。
- [ ] 校验三个层次：
  1. citation validity：引用 ID 存在且可访问；
  2. citation coverage：知识性声明具有引用；
  3. citation entailment：证据实际支持该声明。
- [ ] 对以下情况分别处理：
  - 支持；
  - 部分支持；
  - 冲突；
  - 无法判断。
- [ ] 不支持的声明应删除、改写为不确定表达或触发一次定向修复。
- [ ] 对数字、日期、名称和否定声明增加确定性校验。
- [ ] 控制成本：优先对高风险声明执行语义 judge，不必对寒暄和纯推理句逐句判断。

#### 验收标准

- [ ] “引用存在但不支持该句”的测试样例会被阻止。
- [ ] 数字和否定声明的错误引用会被发现。
- [ ] 多条引用共同支持一个结论时可以正确通过。
- [ ] judge 不可用时采用保守降级，而不是跳过后继续确定性回答。

---

## 7. P2：质量与效率优化

### P2-1：评估并增强 chunk 的上下文元数据

当前切块已经保留标题层级，这是良好基础。后续可以评估是否在嵌入和 BM25 文本中加入：

- 文档标题；
- 标题路径；
- 文档类型或来源；
- 必要的相邻段落摘要；
- 表格、任务、代码块等节点类型。

实施前必须先建立对照评测，避免元数据噪声降低正文匹配精度。

- [ ] 建立现状 baseline。
- [ ] 分别评估标题路径、文档标题和邻近上下文。
- [ ] 检查事实召回、跨文档消歧、精确率和 token 成本。
- [ ] 仅上线具有稳定净收益的字段。

### P2-2：建立动态工具暴露和长期质量监控

- [ ] 根据意图只暴露相关工具组，减少模型选择歧义。
- [ ] 保留稳定工具名称和 schema，避免频繁 prompt 漂移。
- [ ] 对以下指标建立长期监控：
  - 每类问题的工具选择分布；
  - 无效调用和重复调用率；
  - 平均调用数和延迟；
  - stale/越界拦截次数；
  - 引用支持率；
  - 拒答率及误拒答；
  - 用户重新提问和手动切换到 forced-RAG 的比例。
- [ ] 对 prompt、工具描述、模型或检索参数变更保留版本号。
- [ ] 线上异常轨迹可以脱敏后回流为评测案例。

---

## 8. 不建议现在做的事情

在 P0 完成前，不建议：

- 默认开启所有已有工具；
- 再增加一个与 `searchKnowledge` 相似的宽泛搜索工具；
- 仅通过延长 system prompt 解决索引或作用域问题；
- 无条件提高最大步骤数；
- 让 Agent 自己判断索引是否新鲜，而工具不提供 revision；
- 用更多查询改写替代真正的子目标覆盖；
- 仅根据最终答案分数判断 Agentic 路径已经收敛。

`keywordSearchNotes` 和独立 `assessEvidence` 不必为了“工具齐全”而默认开放：

- 混合检索已经包含 BM25；
- `searchExact` 已覆盖精确字面扫描；
- Agent loop 可以直接检查 `searchKnowledge` 返回的 evidence 和客观检索元数据。

只有评测证明存在独立、稳定且无法由现有工具覆盖的调用场景时，才应增加默认工具。

## 9. 每项任务的统一交付模板

后续逐项解决时，每个任务应提交以下内容：

### 设计

- 问题和失败案例；
- 预期行为；
- 数据结构/API 变化；
- 错误、超时和降级行为；
- 与其他任务的依赖。

### 实现

- 生产代码；
- 数据迁移或兼容处理；
- 结构化日志/trace；
- 必要的 feature flag。

### 验证

- 单元测试；
- 集成测试；
- 生产装配路径的端到端用例；
- 回归评测前后对比；
- 性能和 token 成本变化。

### 完成定义

- 验收标准全部通过；
- 没有依赖手工步骤才能保持正确；
- 生产和评测行为一致；
- 失败时能够观测和恢复；
- 文档中的对应 checkbox 更新。

## 10. 当前代码证据索引

以下位置用于后续开始每项任务时快速定位，行号可能随实现变化：

| 主题 | 文件 |
| --- | --- |
| 三种问答模式与 Agentic 请求 | `src/store/docChatStore.ts` |
| Agent 工具注册和 feature flags | `electron/aiGeneration/ipcHandlers.ts` |
| 笔记保存、知识库和回收站生命周期 | `src/store/noteStore.ts` |
| 向量索引更新入口 | `src/store/ragStore.ts` |
| 混合检索与 RRF | `electron/rag/retrieval/hybridRetriever.ts` |
| 重排 | `electron/rag/retrieval/reranker.ts` |
| 上下文扩展 | `electron/rag/retrieval/contextExpander.ts` |
| Agent 主检索工具 | `electron/aiGeneration/tools/searchKnowledge.ts` |
| 精确扫描 | `electron/aiGeneration/tools/searchExact.ts` |
| 上下文读取 | `electron/aiGeneration/tools/getContext.ts`、`noteContextCore.ts` |
| 证据账本和预算 | `electron/aiGeneration/tools/evidenceLedger.ts` |
| 证据充分度和完整性检测 | `electron/aiGeneration/tools/assessmentEngine.ts` |
| 最终引用/回答 guard | `electron/aiGeneration/finalAnswerGuard.ts` |
| 结构节点索引 | `src/rag/nodes/nodeIndex.ts` |
| 当前 Agentic 评测装配 | `scripts/rag-eval-agentic.ts` |

## 11. 外部实施范式参考

这些参考只用于校准 2026 年当前 Agentic RAG 的通用实施范式，不替代本项目的代码证据：

- [Anthropic：Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- [Anthropic：Writing effective tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents)
- [Anthropic：Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- [Anthropic：Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- [Azure AI Search：Agentic retrieval](https://learn.microsoft.com/en-us/azure/search/search-agentic-retrieval-concept)
- [AWS Bedrock Knowledge Bases：Retrieval configuration](https://docs.aws.amazon.com/bedrock/latest/userguide/kb-test-config.html)
- [LangGraph：Self-RAG retrieve/grade/rewrite workflow](https://langchain-ai.github.io/langgraph/tutorials/rag/langgraph_self_rag/)
- [OpenAI Agents SDK：Tracing](https://openai.github.io/openai-agents-python/tracing/)

## 12. 下一步

P0-1、P0-3、P1-2、P1-3 和 P1-4 核心实现已完成；P1-1 的 `listDocuments` 已开放，`queryNodes` 按当前决策暂缓，P0-4 也暂缓。下一步可以实施 P1-5 claim-level 引用支持校验。
