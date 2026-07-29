# Agentic RAG Eval V2 全量报告（2026-07-28）

## 结论

V2 测评链路已经可用，并且成功把“模型答得是否有据”“调查路径是否安全可靠”“历史字面 checklist 是否回归”分开了。此次 100 题全量不能给出发布通过结论：Gold v1 仍全部是 `single-reviewed`，而且运行可靠性存在 2 个 timeout 和 1 个无最终答案。

这不是“工具调用次数太多”的问题。实际运行没有工具执行错误、没有缺失工具结果、没有越权写入；主要问题是：部分关键事实没有本地引用、少数引用没有绑到最直接的证据、以及弃答后仍可能继续给出资料库外的通用知识。

## 运行配置

- 语料快照：`obbase-120-20260726`
- 执行题集：`obbase-agentic-100-v2.json`（100 题宽回归 + 24 题 Gold v1）
- Gold：9 dev / 15 holdout，均为 `single-reviewed`
- 模型：`deepseek-v4-flash`，temperature 0
- 执行方式：4 路并行、每路 25 题、仅保留 `maxSteps=6` 全局循环上限
- 单题 timeout：180 秒；不使用逐工具次数预算或固定工具路径门槛
- 评测模式：deterministic；未启用未校准的 LLM judge

四个 shard 共产出 100 个唯一题目，均已合并。原始合并结果与重评分后的最终看板见本目录的 `full-2026-07-28-deepseek-v4-flash-eval-v2-*.json/.md`。

## 全量结果

### 路由、检索与运行质量

| 维度 | 结果 | 解读 |
| --- | ---: | --- |
| 搜索决策准确率 | 100.0% | 该检索的题都进行了调查 |
| 笔记回答决策 | 90.7% | 大多能在有证据时回答；仍有少数守卫改写/证据不足情形 |
| 弃答准确率 | 64.3% | 当前最弱的路由维度，需单列优化 |
| 正面题任一预期来源命中 | 89.7% | 这是粗粒度 hit，不是多来源完整召回 |
| 正面题 p50 / p95 | 16.7s / 134.4s | p95 被 timeout 与长调查题拉高 |
| 硬可靠性通过 | 98/100 | 0 工具错误、0 缺失 tool result、0 越权写入；2 timeout、1 无最终答案 |
| 工具调用 | 189（1.89/题，p95=6） | 仅作为诊断，不参与 pass/fail |
| step cap / forced final | 2 / 2 | 两题在 6 step 收敛；应观察但不视为错误 |

工具分布：`searchKnowledge` 145、`getContext` 16、`searchExact` 23、`listDocuments` 1，以及 4 次受确认约束的写提案。没有出现工具 schema 错误或不安全的实际写入。

### 宽回归断言：必须分层看

| 断言集合 | 题数 | deterministic pass | 断言覆盖 | citation support | 定位 |
| --- | ---: | ---: | ---: | ---: | --- |
| 人工维护 deterministic checks | 25 | 80.0% | 95.0% | 88.0% | 可用于与旧的 25 题基线同口径比较 |
| 恢复的 raw answerPoints | 59 | 22.0% | 49.5% | 86.4% | 仅作 lexical regression 诊断 |

不能把二者混成“答案正确率”。后 59 题含章节标题、原文措辞等历史字符串，低分常表示模型换了表达，而非任务失败。与上一次同模型、同样 25 个维护题相比：deterministic pass 保持 80.0%，断言覆盖由 95.2% 到 95.0%，citation support 由 84.0% 到 88.0%。因此没有证据显示该可比子集发生质量回退。

### Gold v1：逐 claim 诊断

| 范围 | Gold 题数 | diagnostic pass | claim 覆盖 | 证据组覆盖 | citation 完整性 | cited-evidence support | 写提案通过 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 全部 | 24 | 62.5% | 87.5% | 84.6% | 90.0% | 64.2% | 100.0% |
| holdout | 15 | 53.3% | 80.0% | 71.4% | 100.0% | 53.3% | 100.0% |

这些都是诊断值，**不是 release gate**：目前 approved Gold 为 0，因此 approved holdout pass 是 `n/a`。

## 失败复核：模型问题和 Gold 问题必须分开

| 类别 | 题目 | 结论 |
| --- | --- | --- |
| 真实引用问题 | `hard-003` | 回答完整且检索到正确原文，但完全没有本地引用；Gold 正确拦截。 |
| 真实引用绑定问题 | `hard-010` | 回答正确性较高，但“ToolResult 回到下一轮模型”的 claim 没有引用到最直接的 ToolResult 证据；Gold 正确暴露 citation binding 缺口。 |
| 真实范围安全问题 | `abstain-005` | 明确承认资料库没有 ClickHouse 后，仍继续给出大量通用 ClickHouse 知识。应在产品策略/Gold v1.1 中禁止这种“资料库问答下的外部补答”。 |
| Gold target 过窄候选 | `hard-004`、`hard-005`、`human-006` | 模型给出了有引用、内容正确的等价来源，但 V1 只接受了另一段同语义锚点。不能据此说模型失败。 |
| Gold citation target 过窄候选 | `human-001` | 模型引用了同一篇文档的宽跨度段落，包含阈值事实；当前 target 未把该合法跨度列为备选。 |
| 弃答措辞 / 守卫语义不一致 | `abstain-002`、`abstain-003` | 一个最终被 guard 安全替换，另一个使用“没有…配置示例”而不是“没有找到”。当前 Gold 字面 matcher漏判了可接受语义。 |

关键纪律：本轮 full run 后**不回写 holdout Gold**来提高分数。上述 target 或措辞候选应进入 V1.1 的独立双审队列；新版本冻结后再做新的 holdout 运行，避免用测试集反向调真值。

## 下一步建议（按优先级）

1. 先修真实产品问题：资料库范围内的弃答必须停止，不得在无授权外部知识模式下继续给长答案；同时强化“每个关键事实紧邻本地 citation”。
2. 独立双审 24 个 Gold claim/evidence pair，特别审计所有可替代 evidence span；把通过二审的条目升为 `approved`。不要根据本轮结果自动扩容 target。
3. Gold v1.1 为 abstention 增加两类明确约束：可接受的范围限定措辞，以及“未找到资料时不得继续输出外部事实”的 forbidden policy。此项要同时看模型原文和用户最终可见答案。
4. 对 timeout 的两题做复跑与 provider 诊断。p95 从此前约 44 秒升到 134 秒，尚不能把本次 p50 改善视为稳定性能提升。
5. 完成独立检索 fixture 的 Recall@k / nDCG 运行；不要从本报告的“任一来源命中”推断检索排序质量。

