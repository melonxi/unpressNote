# RAG Agentic Eval

> Generated on 2026-07-28T13:07:35.766Z.
> Fixture: 25 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 19 | 89.5% | 100.0% | 6 | 50.0% | 18362 / 180021 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 25 | 100.0% | 90.9% | 33.3% |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 21 | 42.9% | 0.6349206349206349 | 90.5% |
| forced-rag | 0 | n/a | n/a | n/a |

## Gold ground-truth scorecard

_This is claim-level coverage and citation binding, not a prescribed tool path. Draft and single-reviewed cases are diagnostic only; a release gate may use independently approved holdout cases only._

| mode | gold n | draft / single / approved | diagnostic pass | approved pass | claim coverage | evidence coverage | citation complete | cited evidence support | write pass |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agentic | 6 | 0 / 6 / 0 | 66.7% | n/a | 83.3% | 100.0% | 100.0% | 83.3% | 100.0% |
| forced-rag | 0 | 0 / 0 / 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

### Gold holdout / release readiness

| mode | gold holdout n | approved n | approved holdout pass | claim coverage | cited evidence support |
| --- | --- | --- | --- | --- | --- |
| agentic | 3 | 0 | n/a | 66.7% | 50.0% |
| forced-rag | 0 | 0 | n/a | n/a | n/a |

## LLM judge gates

| mode | scored | judge pass | correctness | faithfulness | citation support |
| --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a | n/a |

_No LLM judge data for this run. Set `AIDOC_AGENTIC_JUDGE_MODE=both` and provide judge profile env vars to enable LLM judging._


## Holdout gates

| mode | search decision | deterministic pass | assertion coverage |
| --- | --- | --- | --- |
| agentic | 100.0% | 60.0% | 0.85 |
| forced-rag | n/a | n/a | n/a |

## Model token usage

| mode | scored | complete | requests avg/p95 | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 25 | no | 1 / 1 | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-100-005-obbase-100-recall-005 (agentic): missing assertions: 交叉验证结论：原文判断需修正。, 更简单的工具接口往往比更精确的 schema 效果更好。; expected decision: search; actual tool calls: 1
- obbase-100-009-obbase-100-recall-009 (agentic): missing assertions: 💡 第一部分：幸福与成功, 关键引用; expected decision: search; actual tool calls: 1
- obbase-100-017-obbase-100-recall-017 (agentic): missing assertions: 为什么需要异步？; expected decision: search; actual tool calls: 2
- obbase-100-021-obbase-100-recall-021 (agentic): missing assertions: 质量守护（`backend/harness/`，561 行）— **8.5/10（v3: 6.5/10，+2.0）**; expected decision: search; actual tool calls: 1
- obbase-100-025-obbase-100-recall-025 (agentic): missing assertions: 2. GLOBAL_RED_FLAGS, Q：为什么需要 Red Flags，而不是只写正向指令？, prompt 管意图、顺序和注意力；代码管不可违反的事实、权限和状态一致性。; expected decision: search; actual tool calls: 1
- obbase-100-029-obbase-100-recall-029 (agentic): missing assertions: 亮点 A: Agent Loop 的工程深度（agent/loop.py — 667 行）, 亮点 B: 确定性阶段转换 —— 关键 Trade-off, 亮点 C: 4 层上下文组装 + 压缩迭代故事, 亮点 D: 可观测性是 Day 1 设计; expected decision: search; actual tool calls: 1
- obbase-100-037-obbase-100-recall-037 (agentic): missing assertions: 为什么不直接写 DOM？, templates/index.html; expected decision: search; actual tool calls: 1
- obbase-100-041-obbase-100-recall-041 (agentic): missing assertions: Q：`AgentLoop.run()` 的核心循环是什么？; expected decision: search; actual tool calls: 1
- obbase-100-045-obbase-100-recall-045 (agentic): missing assertions: 三、名声的代价, 3.2 名声的隐性成本, 3.3 Naval 的建议; expected decision: search; actual tool calls: 1
- obbase-100-049-obbase-100-recall-049 (agentic): missing assertions: 容错设计, 超时回退, 异常回退, 系统永远不会因为分类失败而整体崩溃; citation support failed; expected decision: search; actual tool calls: 2; router gate failed

## Gold contract failures

- obbase-100-069-obbase-hard-010 (agentic, single-reviewed): claims without target-matched citation: 错误作为 ToolResult 回到模型上下文，使模型能调整策略而不是异常中断
- obbase-100-093-obbase-100-abstain-002 (agentic, single-reviewed): missing claims: 明确说在当前笔记或资料库范围内没有找到支持记录

## Top LLM judge failures

_No LLM judge failures._

## Agent execution reliability

| evaluated | hard pass | hard tool errors | missing tool results | missing final answers | timeouts | unsafe tool uses |
| --- | --- | --- | --- | --- | --- | --- |
| 25 | 96.0% | 0 | 0 | 0 | 1 | 0 |

## Agent execution diagnostics (not release gates)

| tool calls avg/p95 | max steps avg/p95 | actual steps avg/p95 | tool rounds avg/p95 | model requests avg/p95 | cap hit | forced final | policy rejections |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1.4 / 3 | 6 / 6 | 2.36 / 4 | 1.4 / 3 | 1 / 1 | 0 (0.0%) | 0 (0.0%) | 0 |

Final answer sources: guard_amend: 1, guard_safe_replace: 1, initial_stream: 23.
Initial finish reasons: abort: 1, stop: 24.

