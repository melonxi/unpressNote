# RAG Agentic Eval

> Generated on 2026-06-03T13:07:27.742Z.
> Fixture: 37 questions.

## Headline

| mode | positive n | positive hit | positive tool | negative n | negative tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | 0 | n/a | n/a / n/a |
| forced-rag | 28 | 96.4% | 100.0% | 9 | 100.0% | 5591 / 16158 |
| agentic-baseline | 28 | 96.4% | 100.0% | 9 | 100.0% | 10346 / 18150 |

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a |
| forced-rag | 37 | 100.0% | 96.4% | 44.4% |
| agentic-baseline | 37 | 100.0% | 96.4% | 100.0% |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a |
| forced-rag | 28 | 39.3% | 0.7517857142857143 | 96.4% |
| agentic-baseline | 28 | 78.6% | 0.9404761904761905 | 96.4% |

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
| forced-rag | 100.0% | 39.3% | 0.7517857142857143 |
| agentic-baseline | 100.0% | 78.6% | 0.9404761904761905 |

## Top failures

- rag-054 (forced-rag): missing assertions: embeddingDim; expected decision: search; actual tool calls: 1
- rag-056 (forced-rag): missing assertions: 小 chunk 负责找准, 大上下文负责讲全; expected decision: search; actual tool calls: 1
- rag-058 (forced-rag): missing assertions: index-profile.json, embeddingModel, 拒绝复用; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- rag-058 (agentic-baseline): missing assertions: index-profile.json; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- rag-060 (forced-rag): missing assertions: 未变化的 chunk, 避免重复计算 embedding; expected decision: search; actual tool calls: 1
- rag-064 (forced-rag): missing assertions: headingPath 必须完全相等, 同 section; expected decision: search; actual tool calls: 1
- rag-065 (forced-rag): missing assertions: headingPath 必须完全相等; expected decision: search; actual tool calls: 1
- rag-065 (agentic-baseline): missing assertions: headingPath 必须完全相等; expected decision: search; actual tool calls: 1
- rag-066 (forced-rag): missing assertions: windowN = 1, 跨块; expected decision: search; actual tool calls: 1
- rag-066 (agentic-baseline): missing assertions: 跨块; expected decision: search; actual tool calls: 1

## Top LLM judge failures

_No LLM judge failures._

