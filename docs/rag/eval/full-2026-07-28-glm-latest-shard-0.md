# RAG Agentic Eval

> Generated on 2026-07-28T07:28:36.204Z.
> Fixture: 25 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 19 | 78.9% | 94.7% | 6 | 50.0% | 27351 / 77121 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 25 | 96.0% | 81.8% | 66.7% |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 6 | 83.3% | 0.9722222222222223 | 83.3% |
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
| agentic | 88.9% | 100.0% | 1 |
| forced-rag | n/a | n/a | n/a |

## Model token usage

| mode | scored | complete | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- |
| agentic | 24 | no | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-100-041-obbase-100-recall-041 (agentic): error: terminated; expected decision: search; actual tool calls: 0; router gate failed
- obbase-100-049-obbase-100-recall-049 (agentic): expected decision: search; actual tool calls: 2; router gate failed
- obbase-100-053-obbase-100-recall-053 (agentic): expected decision: search; actual tool calls: 4; router gate failed
- obbase-100-065-obbase-hard-006 (agentic): missing assertions: ToolEngine; citation support failed; expected decision: search; actual tool calls: 4; router gate failed
- obbase-100-085-obbase-100-router-010 (agentic): expected decision: abstain-after-search; actual tool calls: 2; router gate failed

## Top LLM judge failures

_No LLM judge failures._

