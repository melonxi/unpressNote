# RAG Agentic Eval

> Generated on 2026-07-28T13:07:43.237Z.
> Fixture: 25 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 20 | 80.0% | 100.0% | 5 | 60.0% | 14575 / 104452 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 25 | 100.0% | 81.8% | 66.7% |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 22 | 36.4% | 0.6553030303030303 | 81.8% |
| forced-rag | 0 | n/a | n/a | n/a |

## Gold ground-truth scorecard

_This is claim-level coverage and citation binding, not a prescribed tool path. Draft and single-reviewed cases are diagnostic only; a release gate may use independently approved holdout cases only._

| mode | gold n | draft / single / approved | diagnostic pass | approved pass | claim coverage | evidence coverage | citation complete | cited evidence support | write pass |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agentic | 7 | 0 / 7 / 0 | 71.4% | n/a | 100.0% | 62.5% | 100.0% | 50.0% | 100.0% |
| forced-rag | 0 | 0 / 0 / 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

### Gold holdout / release readiness

| mode | gold holdout n | approved n | approved holdout pass | claim coverage | cited evidence support |
| --- | --- | --- | --- | --- | --- |
| agentic | 6 | 0 | n/a | 100.0% | 50.0% |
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
| agentic | 100.0% | 37.5% | 0.7291666666666666 |
| forced-rag | n/a | n/a | n/a |

## Model token usage

| mode | scored | complete | requests avg/p95 | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 25 | no | 1.04 / 1 | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-100-003-obbase-100-recall-003 (agentic): missing assertions: 正常结束是由 LLM 自己决定的, 强制结束是安全保护; expected decision: search; actual tool calls: 1
- obbase-100-011-obbase-100-recall-011 (agentic): missing assertions: 学习内容; expected decision: search; actual tool calls: 1
- obbase-100-015-obbase-100-recall-015 (agentic): missing assertions: `temperature=1.0`; expected decision: search; actual tool calls: 1
- obbase-100-019-obbase-100-recall-019 (agentic): missing assertions: 但最关键的是，你不必强迫自己一次性记住它们。, 无压力、少痛苦, 渐进式的学习; expected decision: search; actual tool calls: 1
- obbase-100-023-obbase-100-recall-023 (agentic): missing assertions: 1. 先分清两个概念：`TravelPlanState` 和 `plan`, 1.1 `TravelPlanState` 是什么, 1.2 `plan` 是什么; expected decision: search; actual tool calls: 1
- obbase-100-031-obbase-100-recall-031 (agentic): missing assertions: 2. 工具真正是在什么时机注入的; expected decision: search; actual tool calls: 1
- obbase-100-035-obbase-100-recall-035 (agentic): missing assertions: Agent Loop：while 循环背后的状态机, 工具执行管线, 自动 compact 机制, Prompt Caching; citation support failed; expected decision: search; actual tool calls: 3; router gate failed
- obbase-100-039-obbase-100-recall-039 (agentic): missing assertions: **< 0.6** → FULL, **≥ 0.6** → COMPACT, usage_ratio = estimate_messages_tokens(messages) / prompt_budget; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- obbase-100-043-obbase-100-recall-043 (agentic): missing assertions: 按以下顺序阅读文档和对应的源码文件, | 序号 | 文档 | 你将学会 | 对应源码 |; expected decision: search; actual tool calls: 1
- obbase-100-047-obbase-100-recall-047 (agentic): missing assertions: 策略一：滑动窗口（Sliding Window）, 策略二：LLM 摘要（LLM Summarization）; expected decision: search; actual tool calls: 1

## Gold contract failures

- obbase-100-063-obbase-hard-004 (agentic, single-reviewed): missing evidence: on-demand Skill disclosure; claims without target-matched citation: Skill 用短描述或索引常驻，完整内容按需在稳定前缀之后加载
- obbase-100-075-obbase-human-006 (agentic, single-reviewed): missing evidence: nanobot MEMORY and HISTORY; claims without target-matched citation: MEMORY.md 是长期事实，覆盖重写并用于 system prompt, HISTORY.md 是只追加的时间日志，供 grep 或回溯历史事件

## Top LLM judge failures

_No LLM judge failures._

## Agent execution reliability

| evaluated | hard pass | hard tool errors | missing tool results | missing final answers | timeouts | unsafe tool uses |
| --- | --- | --- | --- | --- | --- | --- |
| 25 | 100.0% | 0 | 0 | 0 | 0 | 0 |

## Agent execution diagnostics (not release gates)

| tool calls avg/p95 | max steps avg/p95 | actual steps avg/p95 | tool rounds avg/p95 | model requests avg/p95 | cap hit | forced final | policy rejections |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1.64 / 5 | 6 / 6 | 2.36 / 4 | 1.4 / 3 | 1.04 / 1 | 1 (4.0%) | 1 (4.0%) | 0 |

Final answer sources: guard_amend: 5, initial_stream: 20.
Initial finish reasons: stop: 24, tool-calls: 1.

