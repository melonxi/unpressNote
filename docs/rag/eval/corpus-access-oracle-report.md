# Corpus Access Oracle Report

Generated: 2026-07-17T05:15:08.355Z
Baseline: /Users/zhaoxiwei/solo-dev/ai-note/ai-note/0.2/aidoc/docs/rag/eval/obbase-real-pipeline-report.normalized-baseline.json
Vector store: /var/folders/5z/vxp171h57yb860m26k4lyzvh0000gn/T/unpressnote-obbase-real/LanceDB/ragVectorStore
LLM probes: disabled

## Gate

- Slice 1 / readNote: PASS (4/4)
- Slice 2 / keyword: PASS (2 end-to-end reachable hits)

## Results

| question | baseline | source@5 | A0 | A1 | readiness | B0 | B1a rank | B1b rank | B2 rank |
| --- | ---: | --- | ---: | ---: | --- | --- | ---: | ---: | ---: |
| 决策1到底要不要改成结构化入参？我看报告说好像不需要？ | 66.7% | yes | 100.0% | 100.0% | no_evidence | yes | 4 | — | 1 |
| 项目中异步编程是怎么实现的？ | 0.0% | no | 100.0% | 100.0% | ranking_uncertain | yes | 7 | — | 1 |
| 这个App的核心理念是什么？ | 0.0% | no | 100.0% | 100.0% | no_evidence | yes | — | — | 1 |
| 项目整体竞争力评分从多少提升到多少？ | 0.0% | yes | 100.0% | 100.0% | ranking_uncertain | yes | 1 | — | 1 |
| Phase 3有哪些子阶段？ | 0.0% | no | 100.0% | 100.0% | ranking_uncertain | yes | — | — | — |
| 你们这个工具的权限是怎么分级的？有哪些模式？ | 25.0% | yes | 100.0% | 100.0% | ranking_uncertain | yes | 3 | — | 2 |
| Agent循环是怎么处理的？上下文溢出怎么办？ | 0.0% | no | 100.0% | 100.0% | enough | no | — | — | 2 |
| 老的 token 估算有啥问题？怎么修？ | 33.3% | no | 100.0% | 100.0% | enough | no | 1 | — | 1 |
| 压缩策略的分档阈值是怎么定的？ | 0.0% | no | 100.0% | 100.0% | enough | no | — | — | 1 |
| 为啥不用LangChain啊？ | 50.0% | no | 100.0% | 100.0% | no_evidence | yes | 6 | — | 1 |
| 这个项目该怎么开始学？ | 0.0% | no | 100.0% | 100.0% | enough | no | — | — | 1 |
| Agent上下文压缩有哪些策略？各自有什么优缺点？ | 75.0% | yes | 100.0% | 100.0% | enough | no | 5 | — | 1 |
| 系统崩溃了怎么办？ | 0.0% | no | 100.0% | 100.0% | enough | no | 2 | — | 1 |

## Length distribution

- Notes: 120
- Notes > 6000 chars: 64
- Sections > 6000 chars: 1
- TOCs > 2000 chars: 89
