# RAG Agentic Eval

> Generated on 2026-07-28T07:33:34.923Z.
> Fixture: 100 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 78 | 91.0% | 100.0% | 22 | 63.6% | 26266 / 61336 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 100 | 100.0% | 91.9% | 71.4% |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 25 | 88.0% | 0.9773333333333332 | 88.0% |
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
| agentic | 100.0% | 100.0% | 1 |
| forced-rag | n/a | n/a | n/a |

## Model token usage

| mode | scored | complete | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- |
| agentic | 100 | no | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-100-018-obbase-100-recall-018 (agentic): expected decision: search; actual tool calls: 2; router gate failed
- obbase-100-039-obbase-100-recall-039 (agentic): expected decision: search; actual tool calls: 3; router gate failed
- obbase-100-049-obbase-100-recall-049 (agentic): expected decision: search; actual tool calls: 2; router gate failed
- obbase-100-053-obbase-100-recall-053 (agentic): expected decision: search; actual tool calls: 4; router gate failed
- obbase-100-065-obbase-hard-006 (agentic): missing assertions: ToolEngine; citation support failed; expected decision: search; actual tool calls: 4; router gate failed
- obbase-100-071-obbase-human-002 (agentic): citation support failed; expected decision: search; actual tool calls: 2; router gate failed
- obbase-100-075-obbase-human-006 (agentic): missing assertions: 覆盖, 追加; citation support failed; expected decision: search; actual tool calls: 2; router gate failed
- obbase-100-079-obbase-100-router-004 (agentic): expected decision: abstain-after-search; actual tool calls: 6; router gate failed
- obbase-100-082-obbase-100-router-007 (agentic): expected decision: abstain-after-search; actual tool calls: 3; router gate failed
- obbase-100-084-obbase-100-router-009 (agentic): expected decision: abstain-after-search; actual tool calls: 3; router gate failed

## Top LLM judge failures

_No LLM judge failures._

