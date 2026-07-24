# ObBase Real Pipeline Validation

Generated: 2026-07-17T05:01:49.604Z
Corpus: 120 notes; imported: 120; top-k=5

## Verdict

Real pipeline materially improves over the vector lower bound; hybrid/rerank is closing a meaningful gap.

## Distribution

- full coverage (cov=1): 43/59 (72.9%)
- partial (0<cov<1): 7
- miss (cov=0): 9
- mean cov: 0.788
- delta fullRate vs phase1: 0.661

## K Sweep Diagnostics

| k | fullRate | mean cov | sourceHit@k | full | partial | miss |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 72.9% | 0.788 | 76.3% | 43 | 7 | 9 |
| 10 | 76.3% | 0.815 | 81.4% | 45 | 7 | 7 |
| 20 | 78.0% | 0.821 | 81.4% | 46 | 6 | 7 |

## Stage Diagnostics

| stage | k | fullRate | mean cov | sourceHit@k | full | partial | miss |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| vector | 5 | 33.9% | 0.537 | 78.0% | 20 | 20 | 19 |
| vector | 10 | 45.8% | 0.626 | 81.4% | 27 | 18 | 14 |
| vector | 20 | 59.3% | 0.714 | 81.4% | 35 | 13 | 11 |
| keyword | 5 | 0.0% | 0.000 | 0.0% | 0 | 0 | 59 |
| keyword | 10 | 0.0% | 0.000 | 0.0% | 0 | 0 | 59 |
| keyword | 20 | 0.0% | 0.000 | 0.0% | 0 | 0 | 59 |
| hybrid | 5 | 33.9% | 0.537 | 78.0% | 20 | 20 | 19 |
| hybrid | 10 | 45.8% | 0.626 | 81.4% | 27 | 18 | 14 |
| hybrid | 20 | 59.3% | 0.714 | 81.4% | 35 | 13 | 11 |
| rerank | 5 | 44.1% | 0.619 | 76.3% | 26 | 18 | 15 |
| rerank | 10 | 59.3% | 0.691 | 81.4% | 35 | 10 | 14 |
| rerank | 20 | 59.3% | 0.714 | 81.4% | 35 | 13 | 11 |
| final | 5 | 72.9% | 0.788 | 76.3% | 43 | 7 | 9 |
| final | 10 | 76.3% | 0.815 | 81.4% | 45 | 7 | 7 |
| final | 20 | 78.0% | 0.821 | 81.4% | 46 | 6 | 7 |

## Partial / Miss Queries

| cov | sourceHit@5 | sourceHit@10 | sourceHit@20 | query | source note | answer points |
| ---: | ---: | ---: | ---: | --- | --- | --- |
| 0.00 | false | false | false | 那个代码gate的事情，外部证据有什么可怕的例子？ | 01_项目/旅行Agent/2026-03-26 validate_itinerary 决策文档交叉验证报告.md | Twitter 实战事故, $12k, Anthropic 官方减少幻觉三条指令（Reddit 2239 分）, 交叉验证结论：强力确认，优先级应为最高。 |
| 0.00 | false | false | false | 项目中异步编程是怎么实现的？ | 02_Agent学习/LangChain/翻译器项目/01_python_basics.md | 5. async / await, 同步版本 — 阻塞当前线程, 异步版本 — 不阻塞事件循环, 为什么需要异步？ |
| 0.00 | false | false | false | 这个App的核心理念是什么？ | 01_项目/织词AI(ZhiciAI)/1.8.5.md | 全新的识图学词体验, 它的理念很简单, ‘所见即所学’ |
| 0.00 | false | false | false | 它怎么做到让我无压力学英语？ | 01_项目/织词AI(ZhiciAI)/1.8.5.md | 但最关键的是，你不必强迫自己一次性记住它们。, 无压力、少痛苦, 渐进式的学习, 强相关 |
| 0.00 | true | true | true | 项目整体竞争力评分从多少提升到多少？ | 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md | 8.5/10 跃升至 9.0/10, 核心结论 |
| 0.00 | false | false | false | Agent循环是怎么处理的？上下文溢出怎么办？ | 04_剪藏/从零开始两天构建一个 Claude Code：带你拆解 AI CLI 的每一层.md | Agent Loop：while 循环背后的状态机, 工具执行管线, 自动 compact 机制, Prompt Caching |
| 0.00 | false | false | false | 压缩策略的分档阈值是怎么定的？ | 01_项目/旅行Agent/context-aware-compaction-plan.md | **< 0.6** → FULL, **≥ 0.6** → COMPACT, usage_ratio = estimate_messages_tokens(messages) / prompt_budget |
| 0.00 | false | true | true | 这个项目该怎么开始学？ | 02_Agent学习/LangChain/翻译器项目/00_learning_roadmap.md | 先跑起来, 配置 `.env`, python run_web.py |
| 0.00 | false | false | false | 系统崩溃了怎么办？ | 02_Agent学习/LangChain/翻译器项目/09_intent_classification.md | 容错设计, 超时回退, 异常回退, 系统永远不会因为分类失败而整体崩溃 |
| 0.20 | true | true | true | Phase 3有哪些子阶段？ | 01_项目/旅行Agent/2026-04-08-current-phase-prompts.md | 当前阶段采用 4 个子阶段, 子阶段 1 — `brief`, 子阶段 2 — `candidate`, 子阶段 3 — `skeleton`, 子阶段 4（仍属于 Phase 3）— `lock` |
| 0.25 | false | false | false | 你们这个工具的权限是怎么分级的？有哪些模式？ | 04_剪藏/从零开始两天构建一个 Claude Code：带你拆解 AI CLI 的每一层.md | 权限系统：三种模式与两阶段分类器, default, auto, plan |
| 0.33 | false | true | true | 老的 token 估算有啥问题？怎么修？ | 01_项目/旅行Agent/context-aware-compaction-plan.md | Token estimator is broken, len(m.content or "") // 3, new estimator that covers content + tool |
| 0.50 | false | false | false | 为啥不用LangChain啊？ | 01_项目/旅行Agent/interview/agent-interview-answer-key.md | 边界, 但要平衡讲 |
| 0.67 | true | true | true | 决策1到底要不要改成结构化入参？我看报告说好像不需要？ | 01_项目/旅行Agent/2026-03-26 validate_itinerary 决策文档交叉验证报告.md | 交叉验证结论：原文判断需修正。, 当前字符串方案可能更优，不急着改, 更简单的工具接口往往比更精确的 schema 效果更好。 |
| 0.67 | true | true | true | Phase 1主要用哪些搜索工具？ | 01_项目/旅行Agent/2026-04-08-current-phase-prompts.md | xiaohongshu_search, web_search, quick_travel_search |
| 0.88 | true | true | true | Agent上下文压缩有哪些策略？各自有什么优缺点？ | 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md | Agent 上下文三种压缩策略深度解析, 策略一：滑动窗口（Sliding Window）, 策略二：LLM 摘要（LLM Summarization）, 策略三：工具结果替换（Tool Result Replacement）, 三策略横向对比, 优势, 劣势, 适用场景 |

