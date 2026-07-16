# RAG Agentic Eval

> Generated on 2026-06-02T05:24:11.014Z.
> Fixture: 16 questions.

## Headline

| mode | positive n | positive hit | positive tool | negative n | negative tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 16 | 93.8% | 100.0% | 0 | n/a | 7433 / 12319 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 16 | 100.0% | 93.8% | n/a |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 16 | 50.0% | 0.8177083333333331 | 87.5% |
| forced-rag | 0 | n/a | n/a | n/a |

## Holdout gates

| mode | search decision | deterministic pass | assertion coverage |
| --- | --- | --- | --- |
| agentic | 100.0% | 50.0% | 0.8177083333333331 |
| forced-rag | n/a | n/a | n/a |

## Top failures

- rag-053 (agentic): citation support failed; expected decision: search; actual tool calls: 2
- rag-056 (agentic): missing assertions: 小 chunk 负责找准, 大上下文负责讲全; expected decision: search; actual tool calls: 3
- rag-058 (agentic): missing assertions: index-profile.json, 拒绝复用; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- rag-060 (agentic): missing assertions: 未变化的 chunk, 避免重复计算 embedding; expected decision: search; actual tool calls: 1
- rag-064 (agentic): missing assertions: 避免跨 section; expected decision: search; actual tool calls: 1
- rag-065 (agentic): missing assertions: headingPath 必须完全相等; expected decision: search; actual tool calls: 1
- rag-066 (agentic): missing assertions: 跨块; expected decision: search; actual tool calls: 1
- rag-068 (agentic): missing assertions: 只能补入存在的那个邻块; expected decision: search; actual tool calls: 1

