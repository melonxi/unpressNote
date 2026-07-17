# Agentic corpus access 纠偏报告

> 2026-07-17。此报告冻结本轮结论；不根据下述 holdout 结果继续调参或修改 oracle。

## 纠偏动作

- 原 13 道失败题已反复用于诊断、改写问题、调整断言和调试检索，统一降级为 dev。
- 删除 `searchNotes` 中全部题目到答案词的硬编码；查询提示只能复制用户原话里的文件名、标识符和数字。
- 删除 `searchNotes` 内部隐藏 keyword 探测；精确检索只能通过公开 `keywordSearchNotes`，并消耗共享跟进预算。
- `obbase-agentic-overrides.json` 标为 `frozen-dev-oracle`；fixture 和 oracle 的 SHA-256 写入 split manifest，哈希不一致时 evaluator 失败。
- 从未参与本轮修复的 46 道 baseline-full 题中按 SHA-256 机械抽 12 题，形成 regression holdout。它只检查回归，不能证明 partial/miss 修复能力。

## GLM-5.2 单次配对结果

| 指标 | 工具 on | 工具 off | 可接受的解释 |
|---|---:|---:|---|
| intended source hit | 12/12 | 11/12 | 无 hit 回归；`obbase-057` on-only |
| citation support | 12/12 | 11/12 | 无引用回归；`obbase-057` on-only |
| deterministic pass | 1/12 | 0/12 | 无 pass 回归；`obbase-003` on-only，但两边都只调用 `searchNotes`，不能归因于新工具 |
| mean raw assertion coverage | 42.36% | 31.94% | 仅作诊断，不作为产品准确率 |
| `readNote` 调用 | 1/12 | 0/12 | 只在 `obbase-057` 调用 |
| `keywordSearchNotes` 调用 | 0/12 | 0/12 | 未滥用 |
| `searchNotes` 调用 | 12 | 13 | off 在 `obbase-056` 重复搜索一次 |
| P50 latency | 42.2s | 52.9s | 两边并行运行，不能作严格成本归因 |
| P95 latency | 133.8s | 122.1s | on 尾延迟更高；样本太小，默认开启 Gate 不通过 |

`obbase-057` 是本轮唯一实际调用 `readNote` 的题。on 命中预期 source 且引用有效，off 虽生成了相关回答，但没有命中预先指定的 source，引用 Gate 失败。这是一个正向信号，不是独立 repair Gate。

## 评分器限制

这 12 题没有使用事后人工 override。原始 `answerPoints` 大量是章节标题或整句原文，例如“2. 工具真正是在什么时机注入的”和“Q：AgentLoop.run() 的核心循环是什么？”。模型即使回答了实质内容，也会因没有复述标题而失败。因此 1/12 与 0/12 不能解释为产品答案准确率；本轮可靠指标是 source hit、引用有效性、工具调用和回归转移。

本次运行时 evaluator 尚未落盘 token usage；纠偏后已补齐每次生成调用的 token 累计、完整性标志和 avg/P50/P95 汇总。遵守一次性 holdout 规则，不为补 token 数据重跑这 12 题。

## 决策

- 回归检查：通过，未观察到 source hit、引用或 deterministic pass 的 on 相对 off 退化。
- 默认开启：不通过。当前没有实现冻结后独立制作、预先冻结 oracle、且包含足量 baseline partial/miss 的 repair holdout。
- 后续只需新增一批独立 repair holdout 后跑一次预注册配对；不再重复原 13 题，也不根据新 holdout 结果现场改规则。

## 后续 repair holdout 执行结果

已按上述要求新增并预先冻结 16 题 repair holdout，来源为旧 59 题未使用的 13 篇笔记。DeepSeek v4 flash 的 off/readNote/keyword/both 四组已完成；`readNote` 和 `keywordSearchNotes` 的实际调用次数均为 0，因此没有可归因修复，产品 Gate 失败。完整结果见 `docs/rag/eval/agentic-corpus-access-repair-holdout-report.md`。
