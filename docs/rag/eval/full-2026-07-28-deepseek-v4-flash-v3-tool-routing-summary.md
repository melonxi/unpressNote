# RAG Agentic Eval

> Generated on 2026-07-28T10:23:18.294Z.
> Fixture: 100 questions.

## Headline

| mode | positive n | positive hit | positive tool | non-positive n | non-positive tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 78 | 88.5% | 100.0% | 22 | 63.6% | 16999 / 32996 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 100 | 100.0% | 89.5% | 50.0% |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 25 | 80.0% | 0.9533333333333333 | 84.0% |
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
| agentic | 100.0% | 88.9% | 0.8888888888888888 |
| forced-rag | n/a | n/a | n/a |

## Model token usage

| mode | scored | complete | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- |
| agentic | 100 | no | 0 / 0 | 0 / 0 | 0 / 0 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-100-018-obbase-100-recall-018 (agentic): expected decision: search; actual tool calls: 1; router gate failed
- obbase-100-032-obbase-100-recall-032 (agentic): expected decision: search; actual tool calls: 1; router gate failed
- obbase-100-035-obbase-100-recall-035 (agentic): expected decision: search; actual tool calls: 3; router gate failed
- obbase-100-039-obbase-100-recall-039 (agentic): expected decision: search; actual tool calls: 2; router gate failed
- obbase-100-049-obbase-100-recall-049 (agentic): expected decision: search; actual tool calls: 2; router gate failed
- obbase-100-053-obbase-100-recall-053 (agentic): expected decision: search; actual tool calls: 1; router gate failed
- obbase-100-060-obbase-hard-001 (agentic): citation support failed; expected decision: search; actual tool calls: 1
- obbase-100-065-obbase-hard-006 (agentic): missing assertions: Anthropic; citation support failed; expected decision: search; actual tool calls: 3; router gate failed
- obbase-100-071-obbase-human-002 (agentic): citation support failed; expected decision: search; actual tool calls: 3; router gate failed
- obbase-100-075-obbase-human-006 (agentic): citation support failed; expected decision: search; actual tool calls: 1; router gate failed

## Top LLM judge failures

_No LLM judge failures._

