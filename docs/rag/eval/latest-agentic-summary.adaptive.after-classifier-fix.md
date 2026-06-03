# RAG Agentic Eval

> Generated on 2026-06-03T14:57:53.965Z.
> Fixture: 91 questions.

## Headline

| mode | positive n | positive hit | positive tool | negative n | negative tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 67 | 95.5% | 97.0% | 24 | 37.5% | 11606 / 28604 |
| forced-rag | 67 | 98.5% | 100.0% | 24 | 100.0% | 5527 / 9975 |

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 39 | 100.0% | 96.7% | 100.0% |
| forced-rag | 39 | 94.9% | 90.0% | 22.2% |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 28 | 89.3% | 0.9553571428571429 | 96.4% |
| forced-rag | 28 | 50.0% | 0.8232142857142858 | 96.4% |

## LLM judge gates

| mode | scored | judge pass | correctness | faithfulness | citation support |
| --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a | n/a |

_No LLM judge data for this run. Set `AIDOC_AGENTIC_JUDGE_MODE=both` and provide judge profile env vars to enable LLM judging._


## Holdout gates

| mode | search decision | deterministic pass | assertion coverage |
| --- | --- | --- | --- |
| agentic | 100.0% | 89.3% | 0.9553571428571429 |
| forced-rag | 94.9% | 50.0% | 0.8232142857142858 |

## Adaptive readiness gates

| metric | value |
| --- | --- |
| scored | 33 |
| initial label accuracy | 51.5% |
| fallback action accuracy | 51.5% |
| final label accuracy | 81.8% |
| confident-enough fast-path rate | 75.0% |
| judge calls / q (avg/max) | 0.6060606060606061 / 2 |
| tool calls / q (avg/max) | 0.8131868131868132 / 1 |
| searchNotes / q (avg/max) | 0.8131868131868132 / 1 |
| repeated-search rate | 0.0% |

| expected initial label | scored | initial acc | metric status |
| --- | --- | --- | --- |
| ranking_uncertain | 8 | 12.5% | stable |
| enough | 8 | 87.5% | stable |
| query_mismatch | 8 | 0.0% | stable |
| no_evidence | 9 | 100.0% | stable |

## Top failures

- rag-054 (forced-rag): missing assertions: embeddingDim; expected decision: search; actual tool calls: 1
- rag-055 (forced-rag): missing assertions: ragVectorStore; expected decision: search; actual tool calls: 1
- rag-056 (forced-rag): missing assertions: 小 chunk 负责找准, 大上下文负责讲全; expected decision: search; actual tool calls: 1
- rag-058 (forced-rag): missing assertions: index-profile.json, 拒绝复用; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- rag-058 (agentic): missing assertions: index-profile.json, 拒绝复用; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- rag-060 (forced-rag): missing assertions: 避免重复计算 embedding; expected decision: search; actual tool calls: 1
- rag-064 (forced-rag): missing assertions: 同 section; expected decision: search; actual tool calls: 1
- rag-065 (forced-rag): missing assertions: headingPath 必须完全相等; expected decision: search; actual tool calls: 1
- rag-066 (forced-rag): missing assertions: 跨块; expected decision: search; actual tool calls: 1
- rag-066 (agentic): missing assertions: 跨块; expected decision: search; actual tool calls: 1

## Top LLM judge failures

_No LLM judge failures._

