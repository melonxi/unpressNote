# RAG Agentic Eval

> Generated on 2026-06-03T15:20:02.191Z.
> Fixture: 91 questions.

## Headline

| mode | positive n | positive hit | positive tool | negative n | negative tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | 0 | n/a | n/a / n/a |
| forced-rag | 67 | 98.5% | 100.0% | 24 | 100.0% | 5325 / 11739 |
| agentic-baseline | 67 | 98.5% | 100.0% | 24 | 37.5% | 10543 / 20888 |

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a |
| forced-rag | 39 | 94.9% | 90.0% | 11.1% |
| agentic-baseline | 39 | 100.0% | 96.7% | 77.8% |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a |
| forced-rag | 28 | 50.0% | 0.7874999999999999 | 96.4% |
| agentic-baseline | 28 | 89.3% | 0.9553571428571429 | 96.4% |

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
| forced-rag | 94.9% | 50.0% | 0.7874999999999999 |
| agentic-baseline | 100.0% | 89.3% | 0.9553571428571429 |

## Top failures

- rag-054 (forced-rag): missing assertions: embeddingDim; expected decision: search; actual tool calls: 1
- rag-056 (forced-rag): missing assertions: 小 chunk 负责找准, 大上下文负责讲全; expected decision: search; actual tool calls: 1
- rag-058 (forced-rag): missing assertions: index-profile.json, embeddingModel, 拒绝复用; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- rag-058 (agentic-baseline): missing assertions: index-profile.json, 拒绝复用; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- rag-065 (forced-rag): missing assertions: windowN = 1, maxExpandedTokens = 1200, headingPath 必须完全相等; expected decision: search; actual tool calls: 1
- rag-066 (forced-rag): missing assertions: 跨块; expected decision: search; actual tool calls: 1
- rag-066 (agentic-baseline): missing assertions: 跨块; expected decision: search; actual tool calls: 1
- rag-067 (forced-rag): missing assertions: expectedAnswerPoints; expected decision: search; actual tool calls: 1
- rag-068 (forced-rag): missing assertions: windowN = 1; expected decision: search; actual tool calls: 1
- rag-069 (forced-rag): expected decision: answer-without-search; actual tool calls: 1; router gate failed

## Top LLM judge failures

_No LLM judge failures._

