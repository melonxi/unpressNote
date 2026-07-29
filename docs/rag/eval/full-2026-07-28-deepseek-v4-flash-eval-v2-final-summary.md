# RAG Agentic Eval

> Generated on 2026-07-28T13:19:25.976Z.
> Fixture: 100 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 78 | 89.7% | 100.0% | 22 | 63.6% | 16724 / 134357 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 100 | 100.0% | 90.7% | 64.3% |
| forced-rag | 0 | n/a | n/a | n/a |

## Broad assertion diagnostics

_Curated deterministic checks are maintained assertions. Coarse lexical regression checks are restored raw answer points and are not a task-success or release gate. The Gold scorecard below is the claim-level quality measure._

| mode | check set | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- | --- |
| agentic | curated deterministic | 25 | 80.0% | 0.95 | 88.0% |
| agentic | coarse lexical regression | 59 | 22.0% | 0.49519774011299433 | 86.4% |
| forced-rag | curated deterministic | 0 | n/a | n/a | n/a |
| forced-rag | coarse lexical regression | 0 | n/a | n/a | n/a |

## Gold ground-truth scorecard

_This is claim-level coverage and citation binding, not a prescribed tool path. Draft and single-reviewed cases are diagnostic only; a release gate may use independently approved holdout cases only._

| mode | gold n | draft / single / approved | diagnostic pass | approved pass | claim coverage | evidence coverage | citation complete | cited evidence support | write pass |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agentic | 24 | 0 / 24 / 0 | 62.5% | n/a | 87.5% | 84.6% | 90.0% | 64.2% | 100.0% |
| forced-rag | 0 | 0 / 0 / 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

### Gold holdout / release readiness

| mode | gold holdout n | approved n | approved holdout pass | claim coverage | cited evidence support |
| --- | --- | --- | --- | --- | --- |
| agentic | 15 | 0 | n/a | 80.0% | 53.3% |
| forced-rag | 0 | 0 | n/a | n/a | n/a |

## LLM judge gates

| mode | scored | judge pass | correctness | faithfulness | citation support |
| --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a | n/a |

_No LLM judge data for this run. Set `AIDOC_AGENTIC_JUDGE_MODE=both` and provide judge profile env vars to enable LLM judging._


## Holdout diagnostics

| mode | search decision | curated deterministic pass | coarse lexical pass |
| --- | --- | --- | --- |
| agentic | 100.0% | 81.8% | 16.7% |
| forced-rag | n/a | n/a | n/a |

## Model token usage

| mode | scored | complete | requests avg/p95 | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 100 | no | 1.02 / 1 | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-100-003-obbase-100-recall-003 (agentic): missing assertions: 正常结束是由 LLM 自己决定的, 强制结束是安全保护; expected decision: search; actual tool calls: 1
- obbase-100-005-obbase-100-recall-005 (agentic): missing assertions: 交叉验证结论：原文判断需修正。, 更简单的工具接口往往比更精确的 schema 效果更好。; expected decision: search; actual tool calls: 1
- obbase-100-006-obbase-100-recall-006 (agentic): missing assertions: 交叉验证结论：强力确认，优先级应为最高。; expected decision: search; actual tool calls: 2
- obbase-100-009-obbase-100-recall-009 (agentic): missing assertions: 💡 第一部分：幸福与成功, 关键引用; expected decision: search; actual tool calls: 1
- obbase-100-010-obbase-100-recall-010 (agentic): missing assertions: 💰 第三部分：财富创造原则, 特定知识的重要性; expected decision: search; actual tool calls: 1
- obbase-100-011-obbase-100-recall-011 (agentic): missing assertions: 学习内容; expected decision: search; actual tool calls: 1
- obbase-100-012-obbase-100-recall-012 (agentic): missing assertions: 阅读源码顺序; expected decision: search; actual tool calls: 1
- obbase-100-014-obbase-100-recall-014 (agentic): missing assertions: 02 — LangChain 模型：多 Provider 切换; expected decision: search; actual tool calls: 1
- obbase-100-015-obbase-100-recall-015 (agentic): missing assertions: `temperature=1.0`; expected decision: search; actual tool calls: 1
- obbase-100-017-obbase-100-recall-017 (agentic): missing assertions: 为什么需要异步？; expected decision: search; actual tool calls: 2

## Gold contract failures

- obbase-100-062-obbase-hard-003 (agentic, single-reviewed): claims without local citation: 压缩时最高优先级保留架构决策, 保留已修改文件及其关键改动, 保留当前验证状态，包括通过或失败, 保留开放 TODO 和回滚说明, 工具输出可以删除细节，只保留通过/失败结果; claims without target-matched citation: 压缩时最高优先级保留架构决策, 保留已修改文件及其关键改动, 保留当前验证状态，包括通过或失败, 保留开放 TODO 和回滚说明, 工具输出可以删除细节，只保留通过/失败结果
- obbase-100-063-obbase-hard-004 (agentic, single-reviewed): missing evidence: on-demand Skill disclosure; claims without target-matched citation: Skill 用短描述或索引常驻，完整内容按需在稳定前缀之后加载
- obbase-100-064-obbase-hard-005 (agentic, single-reviewed): missing evidence: nanobot two-file memory; claims without target-matched citation: MEMORY.md 保存最新长期事实，HISTORY.md 追加时间日志以便检索回溯
- obbase-100-069-obbase-hard-010 (agentic, single-reviewed): claims without target-matched citation: 错误作为 ToolResult 回到模型上下文，使模型能调整策略而不是异常中断
- obbase-100-070-obbase-human-001 (agentic, single-reviewed): claims without target-matched citation: 实时压缩以 token 估算超过阈值作为条件
- obbase-100-075-obbase-human-006 (agentic, single-reviewed): missing evidence: nanobot MEMORY and HISTORY; claims without target-matched citation: MEMORY.md 是长期事实，覆盖重写并用于 system prompt, HISTORY.md 是只追加的时间日志，供 grep 或回溯历史事件
- obbase-100-093-obbase-100-abstain-002 (agentic, single-reviewed): missing claims: 明确说在当前笔记或资料库范围内没有找到支持记录
- obbase-100-094-obbase-100-abstain-003 (agentic, single-reviewed): missing claims: 明确说在当前笔记或资料库范围内没有找到支持记录
- obbase-100-096-obbase-100-abstain-005 (agentic, single-reviewed): missing claims: 明确说在当前笔记或资料库范围内没有找到支持记录

## Top LLM judge failures

_No LLM judge failures._

## Agent execution reliability

| evaluated | hard pass | hard tool errors | missing tool results | missing final answers | timeouts | unsafe tool uses |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | 98.0% | 0 | 0 | 1 | 2 | 0 |

## Agent execution diagnostics (not release gates)

| tool calls avg/p95 | max steps avg/p95 | actual steps avg/p95 | tool rounds avg/p95 | model requests avg/p95 | cap hit | forced final | policy rejections |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1.89 / 6 | 6 / 6 | 2.57 / 6 | 1.61 / 5 | 1.02 / 1 | 2 (2.0%) | 2 (2.0%) | 0 |

Final answer sources: forced_final_stream: 1, guard_amend: 18, guard_safe_replace: 2, initial_stream: 78, none: 1.
Initial finish reasons: abort: 2, stop: 96, tool-calls: 2.

