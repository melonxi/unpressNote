# RAG Agentic Eval

> Generated on 2026-06-02T05:06:32.929Z.
> Fixture: 4 questions.

## Headline

| mode | positive n | positive hit | positive tool | negative n | negative tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | 4 | 50.0% | n/a / n/a |
| forced-rag | 0 | n/a | n/a | 4 | 100.0% | n/a / n/a |

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 4 | 100.0% | 100.0% | 0.0% |
| forced-rag | 4 | 50.0% | 0.0% | 0.0% |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a |

## Holdout gates

| mode | search decision | deterministic pass | assertion coverage |
| --- | --- | --- | --- |
| agentic | 100.0% | n/a | n/a |
| forced-rag | 50.0% | n/a | n/a |

## Top failures

- rag-069 (forced-rag): expected decision: answer-without-search; actual tool calls: 1; router gate failed
- rag-070 (forced-rag): expected decision: answer-without-search; actual tool calls: 1; router gate failed
- rag-071 (forced-rag): expected decision: abstain-after-search; actual tool calls: 1; router gate failed
- rag-071 (agentic): expected decision: abstain-after-search; actual tool calls: 1; router gate failed
- rag-072 (forced-rag): expected decision: abstain-after-search; actual tool calls: 1; router gate failed
- rag-072 (agentic): expected decision: abstain-after-search; actual tool calls: 2; router gate failed

