# RAG Agentic Eval

> Generated on 2026-07-28T13:08:20.236Z.
> Fixture: 25 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 20 | 95.0% | 100.0% | 5 | 80.0% | 15591 / 48643 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 25 | 100.0% | 95.2% | 50.0% |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 21 | 28.6% | 0.5674603174603174 | 81.0% |
| forced-rag | 0 | n/a | n/a | n/a |

## Gold ground-truth scorecard

_This is claim-level coverage and citation binding, not a prescribed tool path. Draft and single-reviewed cases are diagnostic only; a release gate may use independently approved holdout cases only._

| mode | gold n | draft / single / approved | diagnostic pass | approved pass | claim coverage | evidence coverage | citation complete | cited evidence support | write pass |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agentic | 5 | 0 / 5 / 0 | 40.0% | n/a | 80.0% | 100.0% | 50.0% | 37.5% | 100.0% |
| forced-rag | 0 | 0 / 0 / 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

### Gold holdout / release readiness

| mode | gold holdout n | approved n | approved holdout pass | claim coverage | cited evidence support |
| --- | --- | --- | --- | --- | --- |
| agentic | 2 | 0 | n/a | 50.0% | n/a |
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
| agentic | 100.0% | 25.0% | 0.5625 |
| forced-rag | n/a | n/a | n/a |

## Model token usage

| mode | scored | complete | requests avg/p95 | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 25 | no | 1 / 1 | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-100-006-obbase-100-recall-006 (agentic): missing assertions: 交叉验证结论：强力确认，优先级应为最高。; expected decision: search; actual tool calls: 2
- obbase-100-010-obbase-100-recall-010 (agentic): missing assertions: 💰 第三部分：财富创造原则, 特定知识的重要性; expected decision: search; actual tool calls: 1
- obbase-100-014-obbase-100-recall-014 (agentic): missing assertions: 02 — LangChain 模型：多 Provider 切换; expected decision: search; actual tool calls: 1
- obbase-100-018-obbase-100-recall-018 (agentic): missing assertions: 全新的识图学词体验, 它的理念很简单, ‘所见即所学’; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- obbase-100-022-obbase-100-recall-022 (agentic): missing assertions: TravelPlanState、plan 与 update_plan_state：当前 Agent 如何在不同 phase 之间共享信息, 6. phase 之间的信息到底是怎么传递的, 6.1 phase A 先把结果写进 plan; expected decision: search; actual tool calls: 1
- obbase-100-026-obbase-100-recall-026 (agentic): missing assertions: 技术能力要求, 经验要求; expected decision: search; actual tool calls: 1
- obbase-100-030-obbase-100-recall-030 (agentic): missing assertions: 1. Phase 1 注入了哪些工具; expected decision: search; actual tool calls: 1
- obbase-100-034-obbase-100-recall-034 (agentic): missing assertions: 权限系统：三种模式与两阶段分类器; expected decision: search; actual tool calls: 1
- obbase-100-038-obbase-100-recall-038 (agentic): missing assertions: Token estimator is broken, new estimator that covers content + tool; expected decision: search; actual tool calls: 2
- obbase-100-042-obbase-100-recall-042 (agentic): missing assertions: 先跑起来, 配置 `.env`, python run_web.py; citation support failed; expected decision: search; actual tool calls: 3

## Gold contract failures

- obbase-100-062-obbase-hard-003 (agentic, single-reviewed): claims without local citation: 压缩时最高优先级保留架构决策, 保留已修改文件及其关键改动, 保留当前验证状态，包括通过或失败, 保留开放 TODO 和回滚说明, 工具输出可以删除细节，只保留通过/失败结果; claims without target-matched citation: 压缩时最高优先级保留架构决策, 保留已修改文件及其关键改动, 保留当前验证状态，包括通过或失败, 保留开放 TODO 和回滚说明, 工具输出可以删除细节，只保留通过/失败结果
- obbase-100-070-obbase-human-001 (agentic, single-reviewed): claims without target-matched citation: 实时压缩以 token 估算超过阈值作为条件
- obbase-100-094-obbase-100-abstain-003 (agentic, single-reviewed): missing claims: 明确说在当前笔记或资料库范围内没有找到支持记录

## Top LLM judge failures

_No LLM judge failures._

## Agent execution reliability

| evaluated | hard pass | hard tool errors | missing tool results | missing final answers | timeouts | unsafe tool uses |
| --- | --- | --- | --- | --- | --- | --- |
| 25 | 96.0% | 0 | 0 | 1 | 1 | 0 |

## Agent execution diagnostics (not release gates)

| tool calls avg/p95 | max steps avg/p95 | actual steps avg/p95 | tool rounds avg/p95 | model requests avg/p95 | cap hit | forced final | policy rejections |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2.28 / 6 | 6 / 6 | 2.76 / 6 | 1.8 / 5 | 1 / 1 | 0 (0.0%) | 0 (0.0%) | 0 |

Final answer sources: guard_amend: 7, initial_stream: 17, none: 1.
Initial finish reasons: abort: 1, stop: 24.

