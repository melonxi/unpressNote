# RAG Agentic Eval

> Generated on 2026-07-28T12:48:27.670Z.
> Fixture: 9 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 6 | 100.0% | 100.0% | 3 | 33.3% | 24136 / 49875 |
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
| agentic | 9 | 0 / 9 / 0 | 77.8% | n/a | 100.0% | 90.0% | 100.0% | 71.7% | 100.0% |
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

- obbase-100-065-obbase-hard-006 (agentic): missing assertions: Anthropic; expected decision: search; actual tool calls: 3

## Gold contract failures

- obbase-100-068-obbase-hard-009 (agentic, single-reviewed): claims without target-matched citation: LLM 正常调用 save_memory 后会追加 HISTORY、更新 MEMORY，并推进 last_consolidated 指针, HISTORY.md 是追加日志而 MEMORY.md 是覆盖为最新长期记忆
- obbase-100-070-obbase-human-001 (agentic, single-reviewed): missing evidence: realtime compression token threshold, realtime compression classifies messages, realtime compression truncates and rebuilds messages; claims without target-matched citation: 会话内实时压缩在每次 LLM 调用前触发, 实时压缩以 token 估算超过阈值作为条件, 实时压缩按规则分类消息并截断后重建 messages

## Top LLM judge failures

_No LLM judge failures._

## Agent execution reliability

| evaluated | hard pass | hard tool errors | missing tool results | missing final answers | timeouts | unsafe tool uses |
| --- | --- | --- | --- | --- | --- | --- |
| 9 | 100.0% | 0 | 0 | 0 | 0 | 0 |

## Agent execution diagnostics (not release gates)

| tool calls avg/p95 | max steps avg/p95 | actual steps avg/p95 | tool rounds avg/p95 | model requests avg/p95 | cap hit | forced final | policy rejections |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2.11 / 4 | 6 / 6 | 2.67 / 4 | 1.67 / 3 | 1 / 1 | 0 (0.0%) | 0 (0.0%) | 0 |

Final answer sources: guard_amend: 2, initial_stream: 7.
Initial finish reasons: stop: 9.

