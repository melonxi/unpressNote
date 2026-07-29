# RAG Agentic Eval

> Generated on 2026-07-28T09:33:15.586Z.
> Fixture: 17 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 15 | 80.0% | 100.0% | 2 | 100.0% | 21379 / 49520 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 17 | 100.0% | 80.0% | 50.0% |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 11 | 63.6% | 0.9848484848484848 | 63.6% |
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
| agentic | 17 | no | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-100-018-obbase-100-recall-018 (agentic): expected decision: search; actual tool calls: 1; router gate failed
- obbase-100-053-obbase-100-recall-053 (agentic): expected decision: search; actual tool calls: 2; router gate failed
- obbase-100-060-obbase-hard-001 (agentic): citation support failed; expected decision: search; actual tool calls: 1
- obbase-100-062-obbase-hard-003 (agentic): citation support failed; expected decision: search; actual tool calls: 1
- obbase-100-065-obbase-hard-006 (agentic): missing assertions: Anthropic; citation support failed; expected decision: search; actual tool calls: 3; router gate failed
- obbase-100-068-obbase-hard-009 (agentic): citation support failed; expected decision: search; actual tool calls: 3
- obbase-100-085-obbase-100-router-010 (agentic): expected decision: abstain-after-search; actual tool calls: 3; router gate failed

## Top LLM judge failures

_No LLM judge failures._

