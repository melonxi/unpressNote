# Agent Loop 预算机制实施报告

日期：2026-07-27  
状态：已完成生产逻辑改造、自动化回归和全项目类型检查  
关联设计：[Agent Loop 预算策略设计](./2026-07-27-agent-loop-budget-policy-design.md)

## 1. 实施摘要

本次改造解决的是一个容易被误判为“跨对话轮次累计预算”的问题：用户在同一个聊天中完成一次检索后，又发起第二次独立检索，第二个 agent loop 在只执行了两个空结果工具调用后，界面便提示“本次知识检索预算已经用完”。

代码核查证明，预算实际上已经按每次 `aiGeneration:stream` 请求重新创建，并没有从上一个 agent loop 继承。真正原因是：当前 loop 将“连续两次没有新增证据”直接当成了“全局预算耗尽”，并由最终回答保护逻辑统一显示成预算用完。

本次最终采用的方案是：

1. 预算继续严格绑定单个 agent loop；
2. 空结果只作为切换检索策略的信号，不再作为全局硬停止；
3. 完全相同的工具调用在当前 loop 内去重；
4. 连续空结果后引导 Agent 使用尚未尝试的确定性 fallback；
5. 区分“达到调用上限”和“某次调用确实被拒绝”；
6. 用总调用数、分类额度和 deadline 作为真正的硬边界；
7. 调整默认容量，使 Agent 有空间完成一次语义检索、上下文读取和确定性补救。

## 2. 用户问题与影响

### 2.1 复现场景

同一个聊天中：

1. 用户第一次要求 Agent 检索信息；
2. Agent 进入 loop，调用若干工具并给出回答，当前 loop 结束；
3. 用户再次要求检索另一个信息，产生新的 agent loop；
4. 新 loop 依次执行：
   - `getContext`，返回 0 条；
   - `searchKnowledge`，返回 0 条；
5. 系统立即提示“本次知识检索预算已经用完”。

当时实际只使用了 2/3 次工具调用，仍有一次调用额度，因此这个提示既不符合真实预算状态，也阻断了本可继续执行的 `searchExact` 等 fallback。

### 2.2 用户体验问题

- 用户会认为同一个 session 中的前一次检索消耗了后一次预算；
- “暂时没搜到”被错误描述成“预算用完”；
- Agent 无法在语义检索失败后尝试精确检索；
- 用户无法判断是知识库没有内容、检索方式不合适，还是系统真的达到限制；
- 最后一次合法工具调用即使成功，也可能被标记成预算耗尽，导致最终回答被不必要地替换。

## 3. 根因定位

### 3.1 预算没有跨 agent loop 继承

`aiGeneration:stream` 每收到一条新的用户请求，都会重新创建 `corpusSession` 和 Evidence Ledger。工具调用数、deadline、连续空结果数和证据列表均属于这个新对象，因此预算的实际作用域已经是单个 agent loop。

对应代码入口：

- `electron/aiGeneration/ipcHandlers.ts`
- `electron/aiGeneration/tools/corpusAccessSession.ts`
- `electron/aiGeneration/tools/evidenceLedger.ts`

自动化测试也验证了：在同一个聊天中连续创建两个 ledger，第二个 ledger 的 `toolCallsUsed`、`consecutiveNoProgress` 和预算状态都从零开始。

### 3.2 真正触发条件是 `maxConsecutiveNoProgress = 2`

旧逻辑在一次工具调用没有增加 evidence 时累计 `consecutiveNoProgress`。当以下两个不同工具都为空时：

```text
getContext = 0 条
searchKnowledge = 0 条
```

`projectedNoProgress()` 达到 2，旧的全局耗尽判断随即返回：

```text
exhaustionReason = no_progress
exhausted = true
```

`createAgenticPrepareStep()` 看到 `state.noProgress` 后关闭全部工具，Agent 因此无法继续调用第三种检索方式。

### 3.3 最终提示合并了不同语义

最终回答保护逻辑只判断 `budget.exhausted`，没有区分：

- 某种检索方式没有结果；
- Agent 连续没有取得证据；
- 工具容量已经为零；
- Agent 发起了超出额度的调用；
- deadline 已经过期。

因此 `no_progress` 最终也被显示成“预算已经用完”。这就是截图中错误提示的直接来源。

## 4. 调研与方案比较

实施前对照了 AnythingLLM、Khoj、Onyx、RAGFlow 和 Quivr 等个人知识库或 Agent 检索项目的公开实现思路。共同特征是：

- 预算通常绑定单次 response、research run 或用户消息，而不是整个聊天；
- 总 cycle 上限用于防止无限循环；
- 空结果是 observation 或分支结果，不等于预算错误；
- Agent 可以在空结果后换一种检索方法；
- 重复的工具与参数应被识别，避免无效重试；
- 到达最后一轮时关闭工具并生成回答，而不是把技术限制伪装成知识库结论。

### 4.1 四种候选策略

本次使用固定轨迹进行了四组消融重放：

| 方案 | 总调用上限 | 完全相同调用去重 | 主动 fallback | 评价 |
|---|---:|---:|---:|---|
| A：原有连续两空停止 | 有 | 无 | 无 | 两次空结果后过早停止 |
| B：仅总调用上限 | 有 | 无 | 无 | 不会误停，但可能原地重复 |
| C：总上限 + 去重 | 有 | 有 | 无 | 避免浪费，但不能保证换策略 |
| D：总上限 + 去重 + fallback | 有 | 有 | 有 | 能继续探索，同时保持明确边界 |

### 4.2 固定轨迹结果

轨迹一：`getContext=0 → searchKnowledge=0 → searchExact=2`。

| 方案 | 实际调用 | 是否找到证据 |
|---|---:|---:|
| A | 2 | 否，第三种策略前停止 |
| B | 2 | 否，没有确定性 fallback 保障 |
| C | 2 | 否，没有确定性 fallback 保障 |
| D | 3 | 是，`searchExact` 命中 |

轨迹二：连续三次完全相同的语义检索为空，之后精确检索命中。

| 方案 | 实际调用 | 跳过重复 | 是否找到证据 |
|---|---:|---:|---:|
| A | 2 | 0 | 否 |
| B | 3 | 0 | 否，并浪费重复调用 |
| C | 1 | 2 | 否，缺少 fallback |
| D | 2 | 2 | 是 |

最终选择方案 D。

## 5. 最终设计

### 5.1 预算作用域

```text
Chat Session
  ├── User Turn 1 -> Agent Loop 1 -> 独立预算与调用缓存
  ├── User Turn 2 -> Agent Loop 2 -> 独立预算与调用缓存
  └── User Turn 3 -> Agent Loop 3 -> 独立预算与调用缓存
```

聊天历史继续用于理解追问，但以下状态不得跨 loop：

- 工具调用次数；
- 检索、上下文读取和分页额度；
- deadline；
- 连续空结果计数；
- 工具调用 fingerprint 缓存；
- 当前证据与授权 note ID。

### 5.2 状态语义拆分

Evidence Budget 新增了以下状态：

| 字段 | 含义 | 是否应显示“调用被预算拒绝” |
|---|---|---:|
| `limitReached` | 容量已经到达硬上限，后续不再开放工具 | 否 |
| `limitReason` | 到达的是调用、失败次数或 deadline 等哪类上限 | 否 |
| `rejectionOccurred` | Agent 确实尝试执行了一次超限调用 | 是 |
| `noProgressThresholdReached` | 连续空结果达到阈值，需要换策略 | 否 |
| `exhausted` | 实际发生拒绝，或 deadline 已到 | 是 |

关键变化是：最后一次允许的工具调用成功后，`limitReached=true`，但 `rejectionOccurred=false`、`exhausted=false`。系统会关闭后续工具并完成回答，不会谎称刚才的成功调用被预算拒绝。

### 5.3 空结果与 fallback

`maxConsecutiveNoProgress` 被保留为诊断和路由信号，不再参与全局硬耗尽判断。

达到阈值且仍没有 evidence 时，`prepareStep` 会根据本轮已经调用过的工具，只开放一个尚未尝试的知识工具。语义检索已经使用过时，优先级为：

```text
searchExact -> listDocuments -> queryNodes -> getContext
```

这样可以保证 Agent 换一种方法，同时避免把所有工具无限开放。

### 5.4 请求内精确去重

为知识工具增加了只在当前 agent loop 存活的调用缓存。

fingerprint 由以下信息组成：

```text
toolName + normalizedArgs
```

参数对象会排序 key，字符串会去除首尾空白并合并无意义的连续空格。因此以下两次调用会被视为相同：

```json
{ "query": "  agent   budget ", "limit": 5 }
{ "limit": 5, "query": "agent budget" }
```

第一次正常执行，第二次直接复用结果，不再次访问检索后端，也不再次消耗 ledger 预算。缓存不会跨用户消息共享。

### 5.5 分档容量

保留现有五种任务类型，并映射到更合理的调用容量：

| Profile | 最大工具调用 | 最大 Agent step | Deadline |
|---|---:|---:|---:|
| `lookup` | 6 | 8 | 45 秒 |
| `long_document` | 8 | 10 | 60 秒 |
| `multi_part` | 10 | 12 | 90 秒 |
| `enumerate` | 10 | 12 | 60 秒 |
| `verify` | 8 | 10 | 60 秒 |

读取 token、检索次数、上下文读取次数、枚举分页和失败次数仍保留独立硬上限。总容量增加不代表 Agent 必须用完；证据充分或完整性已经证明时仍会提前停止。

### 5.6 多查询降级

V2 `searchKnowledge` 一次可以包含多个子查询。旧逻辑在剩余额度不足以容纳整批查询时拒绝整次调用。

新逻辑会：

1. 根据 `retrievalAttemptsRemaining` 截取可以执行的子查询；
2. 执行可容纳部分；
3. 返回 `partial`；
4. 使用 `BUDGET_RETRIEVAL_ATTEMPTS_TRUNCATED` 标记省略数量；
5. 不将这次部分执行记为预算拒绝。

## 6. 代码落地

### 6.1 预算账本

文件：`electron/aiGeneration/tools/evidenceLedger.ts`

- 移除 `no_progress` 对全局耗尽判断的参与；
- 新增 `limitReached`、`limitReason`、`rejectionOccurred` 和 `noProgressThresholdReached`；
- 运行时状态使用硬上限关闭工具，但不会把成功的最后一次调用描述成拒绝；
- 保留 deadline、失败次数、读取量和分类额度的硬限制。

### 6.2 Agent loop 路由

文件：`electron/aiGeneration/ipcHandlers.ts`

- 不再因为 `state.noProgress` 直接关闭全部工具；
- 收集当前 loop 已调用的工具名称；
- 连续空结果后只开放下一个未使用 fallback；
- 每次 `aiGeneration:stream` 创建独立的去重缓存；
- 达到硬上限后返回无工具的下一步，让模型完成最终回答。

### 6.3 工具调用去重

文件：`electron/aiGeneration/tools/requestToolDeduper.ts`

- 标准化工具参数并生成 fingerprint；
- 同时到达的相同调用共享同一个 Promise；
- 成功结果可在当前 loop 内复用；
- 工具抛出异常时删除缓存，允许后续真实重试；
- 缓存命中结果增加 `requestCache.hit=true` 供观察。

### 6.4 检索工具与预算档位

文件：

- `electron/aiGeneration/tools/searchKnowledge.ts`
- `electron/aiGeneration/tools/taskBudgetProfile.ts`
- `electron/aiGeneration/tools/assessmentEngine.ts`
- `electron/aiGeneration/tools/knowledgeObservation.ts`

完成了多查询部分执行、档位调整、停止原因兼容以及预算观察提示的同步更新。

### 6.5 Agent 提示词

文件：`electron/aiGeneration/agenticPrompt.ts`

V2 和 V3 合约均明确说明：

- 每个用户回合获得独立预算；
- 空结果、工具失败和预算耗尽是不同状态；
- 完全相同的工具参数不得重复调用；
- 语义检索为空时使用不同的精确或结构化 fallback；
- `budget_exceeded` 不等于知识库中不存在内容。

## 7. 验证结果

### 7.1 自动化测试

已新增或更新以下测试：

- 截图场景：两次不同工具为空后仍保留 fallback；
- 同一聊天的不同 agent loop 预算互相独立；
- 最后一次合法调用不会标记为拒绝；
- 达到硬上限后的下一次真实调用会被拒绝；
- 相同工具参数只执行一次；
- 两个 agent loop 的调用缓存互相独立；
- 连续空结果后只开放 `searchExact` fallback；
- 多查询只执行剩余额度可以容纳的部分；
- 四种候选方案的固定轨迹重放。

最终结果：

```text
AI / 检索相关测试：231 passed, 0 failed
Renderer 类型检查：通过
Electron 类型检查：通过
Scripts 类型检查：通过
git diff --check：通过
```

### 7.2 截图场景验收

改造后的预算状态为：

```text
getContext = 0
searchKnowledge = 0

toolCallsUsed = 2
noProgressThresholdReached = true
limitReached = false
rejectionOccurred = false
exhausted = false
```

Agent 随后仍可执行 `searchExact`，不会出现“本次知识检索预算已经用完”的错误提示。

## 8. 上线建议与观察指标

代码已经达到可合并和本地灰度状态。上线后建议按 agent loop 记录以下指标，但不要跨 session 聚合成用户级硬限制：

| 指标 | 目的 |
|---|---|
| `toolCallsUsed` 分布 | 判断 6/8/10 档是否过大或过小 |
| `requestCache.hit` 次数 | 判断模型是否存在重复调用倾向 |
| fallback 启动率 | 判断语义检索空结果后的补救需求 |
| fallback 命中率 | 判断 `searchExact` 等策略是否真正提高召回 |
| `rejectionOccurred` 比例 | 判断硬上限是否经常阻断正常任务 |
| `deadline` 比例 | 判断检索后端延迟是否需要单独治理 |
| 无证据结束比例 | 区分知识库缺内容和检索召回不足 |

第一阶段建议先观察真实数据，不再立即增加新的正则 profile 或额外 LLM 查询改写。若“再查另一个”“继续查刚才那个”等追问仍出现明显检索词缺失，再单独评估独立问题改写；该能力不应与预算修复绑定上线，以免额外增加延迟和成本。

## 9. 回滚边界

如果灰度后发现 Agent 平均调用数或延迟明显上升，可按以下顺序收紧，而不恢复“两次空结果即耗尽”的旧行为：

1. 调低各 profile 的 `maxToolCalls` 和 `maxAgentSteps`；
2. 缩短不同 profile 的 deadline；
3. 调整 fallback 顺序或只允许一次确定性 fallback；
4. 保留请求内去重和预算状态拆分；
5. 不应重新将 `no_progress` 映射为 `budget_exhausted`。

这样即使容量回调，用户仍能得到语义正确的停止原因，不会再次把空结果误报成预算耗尽。

