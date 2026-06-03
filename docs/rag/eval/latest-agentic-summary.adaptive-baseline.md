# RAG Agentic Eval

> Generated on 2026-06-03T12:15:30.378Z.
> Fixture: 18 questions.

## Headline

| mode | positive n | positive hit | positive tool | negative n | negative tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | 0 | n/a | n/a / n/a |
| forced-rag | 16 | 93.8% | 100.0% | 2 | 100.0% | 5481 / 11381 |
| agentic-baseline | 16 | 100.0% | 100.0% | 2 | 100.0% | 10186 / 13492 |

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a |
| forced-rag | 18 | 100.0% | 93.8% | 0.0% |
| agentic-baseline | 18 | 100.0% | 100.0% | 100.0% |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a |
| forced-rag | 16 | 56.3% | 0.8072916666666667 | 93.8% |
| agentic-baseline | 16 | 81.3% | 0.9427083333333333 | 100.0% |

## LLM judge gates

| mode | scored | judge pass | correctness | faithfulness | citation support |
| --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a | n/a |
| agentic-baseline | 0 | n/a | n/a | n/a | n/a |

_No LLM judge data for this run. Set `AIDOC_AGENTIC_JUDGE_MODE=both` and provide judge profile env vars to enable LLM judging._


## Holdout gates

| mode | search decision | deterministic pass | assertion coverage |
| --- | --- | --- | --- |
| agentic | n/a | n/a | n/a |
| forced-rag | 100.0% | 56.3% | 0.8072916666666667 |
| agentic-baseline | 100.0% | 81.3% | 0.9427083333333333 |

## Top failures

- rag-054 (forced-rag): missing assertions: index-profile.json, embeddingDim; expected decision: search; actual tool calls: 1
- rag-058 (forced-rag): missing assertions: index-profile.json, 拒绝复用; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- rag-060 (forced-rag): missing assertions: 避免重复计算 embedding; expected decision: search; actual tool calls: 1
- rag-064 (forced-rag): missing assertions: 同 section, 避免跨 section; expected decision: search; actual tool calls: 1
- rag-064 (agentic-baseline): missing assertions: headingPath 必须完全相等; expected decision: search; actual tool calls: 1
- rag-065 (agentic-baseline): missing assertions: headingPath 必须完全相等; expected decision: search; actual tool calls: 1
- rag-066 (forced-rag): missing assertions: windowN = 1, 跨块; expected decision: search; actual tool calls: 1
- rag-066 (agentic-baseline): missing assertions: 跨块; expected decision: search; actual tool calls: 1
- rag-067 (forced-rag): missing assertions: expectedAnswerPoints; expected decision: search; actual tool calls: 1
- rag-068 (forced-rag): missing assertions: 只能补入存在的那个邻块; expected decision: search; actual tool calls: 1

## Top LLM judge failures

_No LLM judge failures._

