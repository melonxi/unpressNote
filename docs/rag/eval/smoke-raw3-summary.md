# RAG Agentic Eval

> Generated on 2026-07-28T05:24:23.238Z.
> Fixture: 6 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 4 | 0.0% | 100.0% | 2 | 100.0% | 21641 / 30256 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 2 | 100.0% | n/a | 50.0% |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a |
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
| agentic | 100.0% | n/a | n/a |
| forced-rag | n/a | n/a | n/a |

## Model token usage

| mode | scored | complete | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- |
| agentic | 6 | no | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Adaptive readiness gates

| metric | value |
| --- | --- |
| scored | 2 |
| initial label accuracy | 0.0% |
| fallback action accuracy | 0.0% |
| final label accuracy | 0.0% |
| confident-enough fast-path rate | n/a |
| judge calls / q (avg/max) | 0 / 0 |
| tool calls / q (avg/max) | 3.8333333333333335 / 5 |
| searchNotes / q (avg/max) | 0 / 0 |
| repeated-search rate | 0.0% |

| expected initial label | scored | initial acc | metric status |
| --- | --- | --- | --- |
| no_evidence | 2 | 0.0% | smoke-test |

## Top failures

- rag-071 (agentic): expected decision: abstain-after-search; actual tool calls: 3; router gate failed

## Top LLM judge failures

_No LLM judge failures._

