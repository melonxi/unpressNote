# RAG Agentic Eval

> Generated on 2026-07-28T13:08:46.965Z.
> Fixture: 25 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 19 | 94.7% | 100.0% | 6 | 66.7% | 18796 / 162847 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 25 | 100.0% | 95.2% | 100.0% |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 20 | 50.0% | 0.665 | 95.0% |
| forced-rag | 0 | n/a | n/a | n/a |

## Gold ground-truth scorecard

_This is claim-level coverage and citation binding, not a prescribed tool path. Draft and single-reviewed cases are diagnostic only; a release gate may use independently approved holdout cases only._

| mode | gold n | draft / single / approved | diagnostic pass | approved pass | claim coverage | evidence coverage | citation complete | cited evidence support | write pass |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agentic | 6 | 0 / 6 / 0 | 66.7% | n/a | 83.3% | 83.3% | 100.0% | 83.3% | 100.0% |
| forced-rag | 0 | 0 / 0 / 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

### Gold holdout / release readiness

| mode | gold holdout n | approved n | approved holdout pass | claim coverage | cited evidence support |
| --- | --- | --- | --- | --- | --- |
| agentic | 4 | 0 | n/a | 75.0% | 66.7% |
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
| agentic | 100.0% | 66.7% | 0.7916666666666666 |
| forced-rag | n/a | n/a | n/a |

## Model token usage

| mode | scored | complete | requests avg/p95 | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 25 | no | 1.04 / 1 | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-100-012-obbase-100-recall-012 (agentic): missing assertions: 阅读源码顺序; expected decision: search; actual tool calls: 1
- obbase-100-020-obbase-100-recall-020 (agentic): missing assertions: 8.5/10 跃升至 9.0/10, 核心结论; expected decision: search; actual tool calls: 2
- obbase-100-024-obbase-100-recall-024 (agentic): missing assertions: 1. Skill-card Prompt 架构, Q：什么是 skill-card prompt？为什么项目采用这种结构？, Q：这套 prompt 架构解决了哪些真实问题？（STAR）, backend/phase/prompts.py; expected decision: search; actual tool calls: 1
- obbase-100-028-obbase-100-recall-028 (agentic): missing assertions: Travel Agent Pro — 面试官视角的深度分析与演进蓝图, 1.1 这个项目优化了什么, 全栈 AI 旅行规划系统; expected decision: search; actual tool calls: 1
- obbase-100-032-obbase-100-recall-032 (agentic): missing assertions: 当前阶段采用 4 个子阶段, 子阶段 1 — `brief`, 子阶段 2 — `candidate`, 子阶段 3 — `skeleton`, 子阶段 4（仍属于 Phase 3）— `lock`; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- obbase-100-036-obbase-100-recall-036 (agentic): missing assertions: Web 流式输出：SSE 协议; expected decision: search; actual tool calls: 1
- obbase-100-040-obbase-100-recall-040 (agentic): missing assertions: 但要平衡讲; expected decision: search; actual tool calls: 1
- obbase-100-044-obbase-100-recall-044 (agentic): missing assertions: 一、幸福与成功的关系, 1.2 Naval 的修正观点, 幸福与成功的动态关系：; expected decision: search; actual tool calls: 1
- obbase-100-048-obbase-100-recall-048 (agentic): missing assertions: 设计思路; expected decision: search; actual tool calls: 1
- obbase-100-056-obbase-100-recall-056 (agentic): missing assertions: 1.6 “提取”是怎么发生的, A. 提取是异步后台任务，不阻塞回答, B. 提取前先过 gate, C. 提取只看一小段用户消息窗口; expected decision: search; actual tool calls: 1

## Gold contract failures

- obbase-100-064-obbase-hard-005 (agentic, single-reviewed): missing evidence: nanobot two-file memory; claims without target-matched citation: MEMORY.md 保存最新长期事实，HISTORY.md 追加时间日志以便检索回溯
- obbase-100-096-obbase-100-abstain-005 (agentic, single-reviewed): missing claims: 明确说在当前笔记或资料库范围内没有找到支持记录

## Top LLM judge failures

_No LLM judge failures._

## Agent execution reliability

| evaluated | hard pass | hard tool errors | missing tool results | missing final answers | timeouts | unsafe tool uses |
| --- | --- | --- | --- | --- | --- | --- |
| 25 | 100.0% | 0 | 0 | 0 | 0 | 0 |

## Agent execution diagnostics (not release gates)

| tool calls avg/p95 | max steps avg/p95 | actual steps avg/p95 | tool rounds avg/p95 | model requests avg/p95 | cap hit | forced final | policy rejections |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2.24 / 7 | 6 / 6 | 2.8 / 6 | 1.84 / 5 | 1.04 / 1 | 1 (4.0%) | 1 (4.0%) | 0 |

Final answer sources: forced_final_stream: 1, guard_amend: 5, guard_safe_replace: 1, initial_stream: 18.
Initial finish reasons: stop: 24, tool-calls: 1.

