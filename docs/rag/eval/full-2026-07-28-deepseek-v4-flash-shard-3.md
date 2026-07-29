# RAG Agentic Eval

> Generated on 2026-07-28T07:48:51.822Z.
> Fixture: 25 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 19 | 94.7% | 100.0% | 6 | 66.7% | 17054 / 69659 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 25 | 100.0% | 95.2% | 75.0% |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 6 | 66.7% | 0.8333333333333334 | 83.3% |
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
| agentic | 100.0% | 50.0% | 0.5 |
| forced-rag | n/a | n/a | n/a |

## Model token usage

| mode | scored | complete | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- |
| agentic | 25 | no | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-100-032-obbase-100-recall-032 (agentic): expected decision: search; actual tool calls: 1; router gate failed
- obbase-100-060-obbase-hard-001 (agentic): citation support failed; expected decision: search; actual tool calls: 1
- obbase-100-084-obbase-100-router-009 (agentic): expected decision: abstain-after-search; actual tool calls: 3; router gate failed
- obbase-100-100-obbase-100-write-004 (agentic): missing assertions: 确认; expected decision: search; actual tool calls: 8

## Top LLM judge failures

_No LLM judge failures._

