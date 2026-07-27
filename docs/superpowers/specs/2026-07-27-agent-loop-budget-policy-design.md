# Agent Loop 预算策略设计

日期：2026-07-27  
状态：第一阶段生产逻辑已落地并通过回归；后续根据真实遥测微调档位。

## 1. 问题定义

同一个聊天中，每条用户消息会启动一个新的 agent loop。预算应绑定当前 loop，而不是整个聊天。

当前实现已经为每个请求创建新的 Evidence Ledger，但一次 `getContext` 空结果加一次
`searchKnowledge` 空结果，就会达到 `maxConsecutiveNoProgress = 2`。系统随后把
`no_progress` 统一呈现成“本次知识检索预算已经用完”。

这导致三个语义被混在一起：

1. 当前检索方式没有结果；
2. Agent 没有取得进展；
3. Agent 的硬预算已经耗尽。

截图对应的是第 1 种，却被呈现成第 3 种。

## 2. 已复现事实

自动化测试已经固定以下行为：

- `getContext` 返回 0 条；
- `searchKnowledge` 返回 0 条；
- 此时只使用了 2/3 次工具调用；
- 仍然得到 `exhaustionReason = no_progress`；
- 新建下一个 agent loop 后，工具调用、连续空结果和 exhaustion 状态均从零开始。

因此问题不是跨 loop 继承预算，而是单个 loop 内的停止策略过早。

## 3. 外部项目对照

### AnythingLLM

- 工具调用上限绑定单次 response，默认 10 次；
- 达到上限后关闭工具，让模型基于已有结果生成最终回答；
- 不把两个不同工具的空结果直接解释成预算耗尽。

### Khoj

- Research run 默认最多 5 个 iteration；
- 空结果作为 warning 返回给 Agent，允许下一轮换方法；
- 使用“工具名 + 参数”识别重复调用，而不是把所有空结果放进同一个计数器。

### Onyx

- 普通 Agent loop 默认 6 个 cycle；
- 最后一个 cycle 关闭工具并生成最终回答；
- cycle 上限是循环保险丝，不是知识库是否存在内容的证据。

### RAGFlow

- 先用对话历史把追问改写成独立问题；
- 一个检索工具为空时，按策略优先级尝试其他检索工具；
- 最终区分充分、部分充分、不可回答，而不是统一返回预算耗尽。

### Quivr

- 自适应扩大检索范围，但有独立的最大迭代数；
- 空结果结束当前检索分支，不包装成预算错误。

## 4. 策略重放结果

固定轨迹：

1. `getContext`：0 条；
2. `searchKnowledge`：0 条；
3. `searchExact`：命中 2 条。

| 策略 | 实际执行 | 结果 |
|---|---:|---|
| 当前“两次空结果”策略 | 2 次 | 在第三种策略前停止，没有证据 |
| 只使用总轮次上限 | 3 次 | 第三次命中 |
| 重复去重 + fallback + 总轮次上限 | 3 次 | 第三次命中 |

固定轨迹：连续三次完全相同的语义检索为空，之后精确检索命中。

| 策略 | 实际执行 | 结果 |
|---|---:|---|
| 当前“两次空结果”策略 | 2 次 | 过早停止 |
| 只使用总轮次上限 | 4 次 | 命中，但浪费两次重复调用 |
| 重复去重 + fallback + 总轮次上限 | 2 次 | 跳过两次重复调用后命中 |

## 5. 建议的预算模型

### 5.1 作用域

每条用户消息创建一个新的 `AgentRunBudget`：

```text
Chat Session
  ├── Agent Run 1 -> Budget 1
  ├── Agent Run 2 -> Budget 2
  └── Agent Run 3 -> Budget 3
```

聊天历史可以跨 run 使用，但预算用量、空结果计数、deadline 和重复调用集合不得跨 run。

### 5.2 三类状态分离

```ts
interface AgentRunBudgetState {
  canContinue: boolean
  limitReached: boolean
  rejectionOccurred: boolean
  terminalReason:
    | 'sufficient'
    | 'no_evidence_after_fallbacks'
    | 'repeated_action'
    | 'tool_cap'
    | 'deadline'
    | null
}
```

- `limitReached`：剩余额度为零，只表示不能继续调用工具；
- `rejectionOccurred`：Agent 确实请求了一个无法执行的调用；
- `no_evidence_after_fallbacks`：所有合理检索路径都尝试过但没有证据；
- 三者不得统一映射为 `budget_exceeded`。

### 5.3 停止策略

使用以下组合，而不是“连续两个空结果”：

1. **总 cycle 上限**：作为无限循环保险丝；
2. **重复调用去重**：根据 `toolName + normalizedArgs + scope` 生成 fingerprint；
3. **检索 fallback**：上下文读取失败后，仍允许语义检索、精确检索等不同策略；
4. **证据充分时提前停止**；
5. **所有检索策略均为空时正常结束**，结果为 `no_evidence_after_fallbacks`；
6. **最后一轮关闭工具并生成回答**，而不是向用户抛出预算错误。

### 5.4 初始上限

第一阶段建议只设置三档，避免正则分类产生过多脆弱 profile：

| 模式 | 场景 | 最大工具 cycle | deadline |
|---|---|---:|---:|
| direct | 明确的单点读取或精确查找 | 4 | 30 秒 |
| standard | 默认知识问答和上下文追问 | 6 | 45 秒 |
| deep | 多部分比较、枚举或显式深度研究 | 10 | 90 秒 |

读取 token、枚举分页和高风险工具仍保留独立硬上限，但普通检索工具不再因为两个空结果共享一个全局 `no_progress` 计数器。

### 5.5 上下文追问

在选择预算档位和生成检索词之前，先把最新用户消息改写成独立问题。例如：

```text
用户：再查一下另一个
独立问题：在知识库中检索与上一轮所述主题对应的另一个信息……
```

历史只用于理解当前问题，不用于继承上一轮预算。

### 5.6 用户提示

| 内部状态 | 用户提示 |
|---|---|
| `sufficient` | 正常回答，不显示预算信息 |
| `no_evidence_after_fallbacks` | “尝试了上下文、语义和精确检索，暂未找到相关笔记内容。” |
| `tool_cap`，已有证据 | 基于现有证据回答；仅在明显缺少部分时说明未完全覆盖 |
| `tool_cap`，无证据 | “本轮已达到检索上限，尚未获得可用证据。” |
| `deadline` | “本轮检索超时，已基于当前结果停止。” |
| `repeated_action` | 默认不单独展示；内部引导 Agent 换策略 |

## 6. 验收场景

1. 同一聊天的第二个 agent loop 使用全新预算；
2. `getContext=0` 后仍允许 `searchKnowledge` 和一种确定性 fallback；
3. 两个不同工具为空不会产生“预算已用完”；
4. 完全相同的工具参数不会被重复实际执行；
5. 最后一次允许的调用成功时，不标记为预算拒绝；
6. 所有策略为空时，返回“未找到证据”，不是“预算耗尽”；
7. 达到硬 cycle 上限后工具关闭，模型仍能完成最终回答；
8. 显式要求完整枚举但没有覆盖完整范围时，必须说明结果不完整；
9. deadline、读取 token 和枚举分页硬上限继续有效；
10. 旧聊天历史不会携带上一轮的调用计数、空结果计数或重复 fingerprint。

## 7. 实施结果

已完成：

1. `limitReached`、`rejectionOccurred`、`noProgressThresholdReached` 已拆分；
2. `maxConsecutiveNoProgress` 只保留为 fallback 信号，不再作为全局硬停止；
3. 知识工具已增加 Agent run 内的精确调用 fingerprint 和结果缓存；
4. 连续空结果后只开放尚未尝试的确定性 fallback；
5. 总调用上限或 deadline 到达后关闭工具，由模型完成最终回答；
6. V2 多查询超过剩余额度时执行可容纳部分，不再整批拒绝；
7. 五类现有 profile 已映射为 6/8/10 档的调用上限，并保留读取、分页和 deadline 硬限制；
8. 策略重放、截图回归、去重、fallback 和全量 AI generation 测试已接入。

暂不在本阶段引入额外 LLM 独立问题改写。当前 Agent 已获得完整聊天历史，预算本身按每条用户消息重建；后续只有在真实追问检索词质量仍不足时再增加改写步骤，避免为了修复预算语义额外增加延迟和成本。
