# RAG Agentic Eval

> Generated on 2026-07-28T12:37:13.146Z.
> Fixture: 9 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 6 | 100.0% | 100.0% | 3 | 33.3% | 17603 / 37997 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 9 | 100.0% | 100.0% | 100.0% |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 8 | 87.5% | 0.9791666666666667 | 100.0% |
| forced-rag | 0 | n/a | n/a | n/a |

## Gold ground-truth scorecard

_This is claim-level coverage and citation binding, not a prescribed tool path. Draft and single-reviewed cases are diagnostic only; a release gate may use independently approved holdout cases only._

| mode | gold n | draft / single / approved | diagnostic pass | approved pass | claim coverage | evidence coverage | citation complete | cited evidence support | write pass |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agentic | 9 | 0 / 9 / 0 | 44.4% | n/a | 94.4% | 55.6% | 43.3% | 6.7% | 100.0% |
| forced-rag | 0 | 0 / 0 / 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

## LLM judge gates

| mode | scored | judge pass | correctness | faithfulness | citation support |
| --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a | n/a |

_No LLM judge data for this run. Set `AIDOC_AGENTIC_JUDGE_MODE=both` and provide judge profile env vars to enable LLM judging._


## Model token usage

| mode | scored | complete | requests avg/p95 | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 9 | no | 1 / 1 | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-100-065-obbase-hard-006 (agentic): missing assertions: ToolEngine; expected decision: search; actual tool calls: 3

## Gold contract failures

- obbase-100-061-obbase-hard-002 (agentic, single-reviewed): claims without local citation: 用轻量 stub 和 defer_loading 标记延迟加载工具, 模型通过 ToolSearch 发现完整工具，选择后才加载完整 schema; claims without target-matched citation: 用轻量 stub 和 defer_loading 标记延迟加载工具, 模型通过 ToolSearch 发现完整工具，选择后才加载完整 schema
- obbase-100-062-obbase-hard-003 (agentic, single-reviewed): claims without local citation: 压缩时最高优先级保留架构决策, 保留已修改文件及其关键改动, 保留当前验证状态，包括通过或失败, 保留开放 TODO 和回滚说明, 工具输出可以删除细节，只保留通过/失败结果; claims without target-matched citation: 压缩时最高优先级保留架构决策, 保留已修改文件及其关键改动, 保留当前验证状态，包括通过或失败, 保留开放 TODO 和回滚说明, 工具输出可以删除细节，只保留通过/失败结果
- obbase-100-065-obbase-hard-006 (agentic, single-reviewed): missing claims: 调用从 HTTP/API 到 AgentLoop、AnthropicProvider、ToolEngine、实际工具，再到 SSE 前端; missing evidence: Travel Agent tool-calling data flow; claims without local citation: 调用从 HTTP/API 到 AgentLoop、AnthropicProvider、ToolEngine、实际工具，再到 SSE 前端; claims without target-matched citation: 调用从 HTTP/API 到 AgentLoop、AnthropicProvider、ToolEngine、实际工具，再到 SSE 前端, 工具结果作为 ToolResult 追加回 messages，再由模型下一轮生成文本回答
- obbase-100-068-obbase-hard-009 (agentic, single-reviewed): missing evidence: nanobot memory write path, nanobot memory file behavior; claims without local citation: 消息数不超过 keep_count、没有新消息或切片为空时直接 no-op, LLM 正常调用 save_memory 后会追加 HISTORY、更新 MEMORY，并推进 last_consolidated 指针; claims without target-matched citation: 消息数不超过 keep_count、没有新消息或切片为空时直接 no-op, LLM 正常调用 save_memory 后会追加 HISTORY、更新 MEMORY，并推进 last_consolidated 指针, HISTORY.md 是追加日志而 MEMORY.md 是覆盖为最新长期记忆
- obbase-100-070-obbase-human-001 (agentic, single-reviewed): missing evidence: Travel Agent two-layer compression; claims without target-matched citation: 会话内实时压缩在每次 LLM 调用前、token 估算超阈值时触发，以规则分类和截断处理, phase 变化触发阶段切换压缩，用 LLM 语义摘要并重建消息

## Top LLM judge failures

_No LLM judge failures._

## Agent execution reliability

| evaluated | hard pass | hard tool errors | missing tool results | missing final answers | timeouts | unsafe tool uses |
| --- | --- | --- | --- | --- | --- | --- |
| 9 | 100.0% | 0 | 0 | 0 | 0 | 0 |

## Agent execution diagnostics (not release gates)

| tool calls avg/p95 | max steps avg/p95 | actual steps avg/p95 | tool rounds avg/p95 | model requests avg/p95 | cap hit | forced final | policy rejections |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2 / 4 | 6 / 6 | 2.89 / 5 | 1.89 / 4 | 1 / 1 | 0 (0.0%) | 0 (0.0%) | 0 |

Final answer sources: guard_amend: 2, initial_stream: 7.
Initial finish reasons: stop: 9.

