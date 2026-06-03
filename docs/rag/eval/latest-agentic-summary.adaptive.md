# RAG Agentic Eval

> Generated on 2026-06-03T12:10:21.174Z.
> Fixture: 18 questions.

## Headline

| mode | positive n | positive hit | positive tool | negative n | negative tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 16 | 100.0% | 100.0% | 2 | 100.0% | 11711 / 26273 |
| forced-rag | 16 | 93.8% | 100.0% | 2 | 100.0% | 5728 / 9427 |

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 18 | 100.0% | 100.0% | 100.0% |
| forced-rag | 18 | 100.0% | 93.8% | 50.0% |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 16 | 93.8% | 0.984375 | 100.0% |
| forced-rag | 16 | 25.0% | 0.7239583333333331 | 93.8% |

## LLM judge gates

| mode | scored | judge pass | correctness | faithfulness | citation support |
| --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a | n/a |

_No LLM judge data for this run. Set `AIDOC_AGENTIC_JUDGE_MODE=both` and provide judge profile env vars to enable LLM judging._


## Holdout gates

| mode | search decision | deterministic pass | assertion coverage |
| --- | --- | --- | --- |
| agentic | 100.0% | 93.8% | 0.984375 |
| forced-rag | 100.0% | 25.0% | 0.7239583333333331 |

## Adaptive readiness gates

| metric | value |
| --- | --- |
| scored | 14 |
| initial label accuracy | 57.1% |
| fallback action accuracy | 57.1% |
| final label accuracy | 71.4% |
| confident-enough fast-path rate | 75.0% |
| judge calls / q (avg/max) | 0.7857142857142857 / 2 |
| tool calls / q (avg/max) | 1 / 1 |
| searchNotes / q (avg/max) | 1 / 1 |
| repeated-search rate | 0.0% |

| expected initial label | scored | initial acc | metric status |
| --- | --- | --- | --- |
| ranking_uncertain | 2 | 50.0% | smoke-test |
| enough | 8 | 75.0% | stable |
| query_mismatch | 2 | 50.0% | smoke-test |
| no_evidence | 2 | 0.0% | smoke-test |

## Top failures

- rag-053 (forced-rag): missing assertions: RRF; expected decision: search; actual tool calls: 1
- rag-054 (forced-rag): missing assertions: embeddingDim; expected decision: search; actual tool calls: 1
- rag-055 (forced-rag): missing assertions: ragVectorStore; expected decision: search; actual tool calls: 1
- rag-056 (forced-rag): missing assertions: 小 chunk 负责找准, 大上下文负责讲全; expected decision: search; actual tool calls: 1
- rag-058 (forced-rag): missing assertions: index-profile.json, embeddingModel, 拒绝复用; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- rag-060 (forced-rag): missing assertions: 避免重复计算 embedding; expected decision: search; actual tool calls: 1
- rag-063 (forced-rag): missing assertions: noteId, chunkId; expected decision: search; actual tool calls: 1
- rag-064 (forced-rag): missing assertions: 同 section; expected decision: search; actual tool calls: 1
- rag-065 (forced-rag): missing assertions: headingPath 必须完全相等; expected decision: search; actual tool calls: 1
- rag-066 (forced-rag): missing assertions: 跨块; expected decision: search; actual tool calls: 1

## Top LLM judge failures

_No LLM judge failures._

