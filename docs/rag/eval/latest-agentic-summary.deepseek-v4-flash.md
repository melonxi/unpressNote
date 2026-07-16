# RAG Agentic Eval

> Generated on 2026-06-02T04:01:20.924Z.
> Fixture: 72 questions.

## Headline

| mode | positive n | positive hit | positive tool | negative n | negative tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 55 | 98.2% | 100.0% | 17 | 11.8% | 9530 / 17410 |
| forced-rag | 55 | 98.2% | 100.0% | 17 | 100.0% | 4931 / 8161 |

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 20 | 100.0% | 94.4% | 0.0% |
| forced-rag | 20 | 90.0% | 83.3% | 100.0% |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 16 | 62.5% | 0.8385416666666665 | 93.8% |
| forced-rag | 16 | 43.8% | 0.671875 | 93.8% |

## Holdout gates

| mode | search decision | deterministic pass | assertion coverage |
| --- | --- | --- | --- |
| agentic | 100.0% | 62.5% | 0.8385416666666665 |
| forced-rag | 90.0% | 43.8% | 0.671875 |

## Top failures

- rag-055 (forced-rag): missing assertions: ragVectorStore; expected decision: search; actual tool calls: 1
- rag-056 (forced-rag): missing assertions: 小 chunk 负责找准, 大上下文负责讲全; expected decision: search; actual tool calls: 1
- rag-056 (agentic): missing assertions: 小 chunk 负责找准, 大上下文负责讲全; expected decision: search; actual tool calls: 2
- rag-058 (forced-rag): missing assertions: index-profile.json, embeddingModel, embeddingDim, 拒绝复用; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- rag-058 (agentic): missing assertions: index-profile.json, 拒绝复用; citation support failed; expected decision: search; actual tool calls: 1; router gate failed
- rag-060 (forced-rag): missing assertions: 未变化的 chunk, 避免重复计算 embedding; expected decision: search; actual tool calls: 1
- rag-060 (agentic): missing assertions: 未变化的 chunk, 避免重复计算 embedding; expected decision: search; actual tool calls: 1
- rag-064 (forced-rag): missing assertions: headingPath 必须完全相等, 同 section, 避免跨 section; expected decision: search; actual tool calls: 1
- rag-064 (agentic): missing assertions: 避免跨 section; expected decision: search; actual tool calls: 2
- rag-065 (forced-rag): missing assertions: windowN = 1, headingPath 必须完全相等; expected decision: search; actual tool calls: 1

