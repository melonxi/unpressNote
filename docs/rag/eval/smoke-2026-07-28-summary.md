# RAG Agentic Eval

> Generated on 2026-07-28T04:33:04.261Z.
> Fixture: 8 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 6 | 0.0% | 100.0% | 2 | 100.0% | 24774 / 39120 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 2 | 100.0% | n/a | 100.0% |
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
| agentic | 8 | no | 0 / 0 | 0 / 0 | 0 / 0 |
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
| tool calls / q (avg/max) | 4.625 / 8 |
| searchNotes / q (avg/max) | 0 / 0 |
| repeated-search rate | 0.0% |

| expected initial label | scored | initial acc | metric status |
| --- | --- | --- | --- |
| no_evidence | 2 | 0.0% | smoke-test |

## Top failures

_No deterministic gate failures._

## Top LLM judge failures

_No LLM judge failures._

