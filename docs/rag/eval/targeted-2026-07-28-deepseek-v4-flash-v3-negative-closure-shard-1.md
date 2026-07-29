# RAG Agentic Eval

> Generated on 2026-07-28T10:40:17.787Z.
> Fixture: 4 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 1 | 0.0% | 100.0% | 3 | 100.0% | 36181 / 36181 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 4 | 100.0% | 0.0% | 33.3% |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 1 | 0.0% | 0.8333333333333334 | 0.0% |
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
| agentic | 4 | no | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-100-065-obbase-hard-006 (agentic): missing assertions: Anthropic; citation support failed; expected decision: search; actual tool calls: 3; router gate failed
- obbase-100-085-obbase-100-router-010 (agentic): expected decision: abstain-after-search; actual tool calls: 3; router gate failed
- obbase-100-094-obbase-100-abstain-003 (agentic): expected decision: abstain-after-search; actual tool calls: 6; router gate failed

## Top LLM judge failures

_No LLM judge failures._

