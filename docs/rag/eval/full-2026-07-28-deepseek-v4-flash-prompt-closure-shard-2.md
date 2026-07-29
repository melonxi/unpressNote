# RAG Agentic Eval

> Generated on 2026-07-28T08:31:36.581Z.
> Fixture: 25 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 20 | 75.0% | 95.0% | 5 | 60.0% | 16867 / 40175 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 25 | 96.0% | 77.3% | 33.3% |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 7 | 57.1% | 0.8285714285714285 | 71.4% |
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
| agentic | 100.0% | 66.7% | 0.6666666666666666 |
| forced-rag | n/a | n/a | n/a |

## Model token usage

| mode | scored | complete | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- |
| agentic | 25 | no | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-100-015-obbase-100-recall-015 (agentic): expected decision: search; actual tool calls: 0; router gate failed
- obbase-100-035-obbase-100-recall-035 (agentic): expected decision: search; actual tool calls: 4; router gate failed
- obbase-100-039-obbase-100-recall-039 (agentic): expected decision: search; actual tool calls: 2; router gate failed
- obbase-100-071-obbase-human-002 (agentic): citation support failed; expected decision: search; actual tool calls: 3; router gate failed
- obbase-100-075-obbase-human-006 (agentic): missing assertions: 覆盖; citation support failed; expected decision: search; actual tool calls: 2; router gate failed
- obbase-100-079-obbase-100-router-004 (agentic): expected decision: abstain-after-search; actual tool calls: 4; router gate failed
- obbase-100-083-obbase-100-router-008 (agentic): expected decision: abstain-after-search; actual tool calls: 3; router gate failed
- obbase-100-091-obbase-100-no-tool-005 (agentic): missing assertions: 加油; expected decision: answer-without-search; actual tool calls: 0

## Top LLM judge failures

_No LLM judge failures._

