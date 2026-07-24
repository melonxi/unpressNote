# RAG Agentic Eval

> Generated on 2026-07-23T14:45:10.335Z.
> Fixture: 16 questions.

## Headline

| mode | positive n | positive hit | positive tool | negative n | negative tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 16 | 93.8% | 100.0% | 0 | n/a | 17265 / 27297 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 16 | 43.8% | 0.640922619047619 | 93.8% |
| forced-rag | 0 | n/a | n/a | n/a |

## LLM judge gates

| mode | scored | judge pass | correctness | faithfulness | citation support |
| --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a | n/a |

_No LLM judge data for this run. Set `AIDOC_AGENTIC_JUDGE_MODE=both` and provide judge profile env vars to enable LLM judging._


## Model token usage

| mode | scored | complete | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- |
| agentic | 16 | no | 433.3125 / 1177 | 262.25 / 621 | 695.5625 / 1733 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-001 (agentic): missing assertions: 根据当前 plan.phase 和 phase3_step 获取可用工具, 调用 run_llm_turn()，流式收集文本和 tool calls, 如果没有 tool calls，尝试 state repair hint；没有修复需求则结束, 如果有 tool calls，先 append assistant tool_calls message, 执行 _execute_tool_batch()，把 tool results append 回消息历史, 执行 detect_phase_transition()，必要时重建 runtime messages 和工具列表, 循环直到完成、取消或达到 max iteration
- obbase-002 (agentic): missing assertions: 清理目标阶段之后的下游产物, 保留 preferences/constraints 这类跨阶段仍有效的信息, 更新 plan.phase, 触发 runtime message rebuild，避免旧阶段 tool result 污染新阶段; citation support failed
- obbase-004 (agentic): missing assertions: build_time_context 用秒精度时间戳，每秒变一次会破坏 OpenAI 自动 prefix cache 命中, cached_input_tokens 没接入 SessionStats，测不出真实命中率, Anthropic 没有显式 cache_control 标注，走默认行为, 成本聚合不区分 cached/uncached，估算成本会系统性偏高
- obbase-005 (agentic): missing assertions: Stage 0 硬规则短路：先用词表抽信号，再按 P1-P6 输出 force_recall/skip_recall/undecided, Stage 1 LLM gate：只处理 Stage 0 undecided 样本，判断是否需要 recall 并给出 intent_type, Stage 3 candidate generation：跑 symbolic/semantic/lexical lanes，产出 RecallCandidate 和 evidence_by_id, Stage 4 reranker：确定性 reranker 根据 rule score + evidence score 过滤、去重、排序、按 source budget 选择
- obbase-006 (agentic): missing assertions: episodes.jsonl：Phase 7 完成后归档的完整旅行 episode
- obbase-007 (agentic): missing assertions: 看 state_changes 写入是否符合预期, 看 SSE/InternalTask 的 quality_gate 结果, 如果是上下文污染，查 append-only messages 的 context_epoch 和 rebuild_reason
- obbase-009 (agentic): missing assertions: 创建 run-scoped Phase5CandidateStore, 初始化 worker_statuses，通过 parallel_progress SSE 暴露状态, 收集成功/失败结果；失败率超过一半时返回 warning
- obbase-011 (agentic): missing assertions: checkpoint：对破坏性操作在执行前快照相关文件状态
- obbase-013 (agentic): missing assertions: Architecture decisions（绝不能被摘要掉）, Modified files and their key changes, Current verification status（pass/fail）, Open TODOs and rollback notes, Tool outputs（可以删除，只保留 pass/fail）

## Top LLM judge failures

_No LLM judge failures._

