# RAG Agentic Eval

> Generated on 2026-06-03T12:57:38.132Z.
> Fixture: 37 questions.

## Headline

| mode | positive n | positive hit | positive tool | negative n | negative tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 28 | 96.4% | 100.0% | 9 | 100.0% | 9857 / 22866 |
| forced-rag | 28 | 96.4% | 100.0% | 9 | 100.0% | 5489 / 15204 |

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 37 | 100.0% | 96.4% | 77.8% |
| forced-rag | 37 | 100.0% | 96.4% | 11.1% |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 28 | 85.7% | 0.9523809523809523 | 96.4% |
| forced-rag | 28 | 50.0% | 0.7922619047619047 | 96.4% |

## LLM judge gates

| mode | scored | judge pass | correctness | faithfulness | citation support |
| --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a | n/a |

_No LLM judge data for this run. Set `AIDOC_AGENTIC_JUDGE_MODE=both` and provide judge profile env vars to enable LLM judging._


## Holdout gates

| mode | search decision | deterministic pass | assertion coverage |
| --- | --- | --- | --- |
| agentic | 100.0% | 85.7% | 0.9523809523809523 |
| forced-rag | 100.0% | 50.0% | 0.7922619047619047 |

## Adaptive readiness gates

| metric | value |
| --- | --- |
| scored | 33 |
| initial label accuracy | 33.3% |
| fallback action accuracy | 33.3% |
| final label accuracy | 69.7% |
| confident-enough fast-path rate | 87.5% |
| judge calls / q (avg/max) | 0.696969696969697 / 2 |
| tool calls / q (avg/max) | 1 / 1 |
| searchNotes / q (avg/max) | 1 / 1 |
| repeated-search rate | 0.0% |

| expected initial label | scored | initial acc | metric status |
| --- | --- | --- | --- |
| ranking_uncertain | 8 | 12.5% | stable |
| enough | 8 | 87.5% | stable |
| query_mismatch | 8 | 0.0% | stable |
| no_evidence | 9 | 33.3% | stable |

## Top failures

- rag-053 (forced-rag): missing assertions: keyword retriever; expected decision: search; actual tool calls: 1
- rag-055 (forced-rag): missing assertions: ragVectorStore; expected decision: search; actual tool calls: 1
- rag-058 (forced-rag): missing assertions: index-profile.json, embeddingModel, embeddingDim, 拒绝复用; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- rag-058 (agentic): missing assertions: index-profile.json; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- rag-060 (forced-rag): missing assertions: 未变化的 chunk, 避免重复计算 embedding; expected decision: search; actual tool calls: 1
- rag-064 (forced-rag): missing assertions: 避免跨 section; expected decision: search; actual tool calls: 1
- rag-065 (agentic): missing assertions: headingPath 必须完全相等; expected decision: search; actual tool calls: 1
- rag-066 (forced-rag): missing assertions: 跨块; expected decision: search; actual tool calls: 1
- rag-066 (agentic): missing assertions: 跨块; expected decision: search; actual tool calls: 1
- rag-067 (forced-rag): missing assertions: expectedAnswerPoints; expected decision: search; actual tool calls: 1

## Top LLM judge failures

_No LLM judge failures._

