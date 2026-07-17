# RAG Agentic Eval

> Generated on 2026-07-17T09:50:08.796Z.
> Fixture: 12 questions.

## Headline

| mode | positive n | positive hit | positive tool | negative n | negative tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 12 | 100.0% | 100.0% | 0 | n/a | 42165 / 133751 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 12 | 8.3% | 0.4236111111111111 | 100.0% |
| forced-rag | 0 | n/a | n/a | n/a |

## LLM judge gates

| mode | scored | judge pass | correctness | faithfulness | citation support |
| --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a | n/a |

_No LLM judge data for this run. Set `AIDOC_AGENTIC_JUDGE_MODE=both` and provide judge profile env vars to enable LLM judging._


## Holdout gates

| mode | search decision | deterministic pass | assertion coverage |
| --- | --- | --- | --- |
| agentic | n/a | 8.3% | 0.4236111111111111 |
| forced-rag | n/a | n/a | n/a |

## Top failures

- obbase-009 (agentic): missing assertions: 💡 第一部分：幸福与成功, 关键引用
- obbase-019 (agentic): missing assertions: 但最关键的是，你不必强迫自己一次性记住它们。
- obbase-022 (agentic): missing assertions: TravelPlanState、plan 与 update_plan_state：当前 Agent 如何在不同 phase 之间共享信息, 6. phase 之间的信息到底是怎么传递的, 6.1 phase A 先把结果写进 plan
- obbase-031 (agentic): missing assertions: 2. 工具真正是在什么时机注入的
- obbase-033 (agentic): missing assertions: xiaohongshu_search, web_search, quick_travel_search
- obbase-041 (agentic): missing assertions: Q：`AgentLoop.run()` 的核心循环是什么？
- obbase-043 (agentic): missing assertions: 按以下顺序阅读文档和对应的源码文件
- obbase-045 (agentic): missing assertions: 三、名声的代价, 3.2 名声的隐性成本, 3.3 Naval 的建议
- obbase-051 (agentic): missing assertions: 返回**要更新的字段**（不是整个 state）
- obbase-056 (agentic): missing assertions: 1.6 “提取”是怎么发生的, A. 提取是异步后台任务，不阻塞回答, B. 提取前先过 gate, C. 提取只看一小段用户消息窗口

## Top LLM judge failures

_No LLM judge failures._
