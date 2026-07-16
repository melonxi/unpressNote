# ObBase Real Pipeline Validation

Generated: 2026-06-05T04:00:14.278Z
Corpus: 117 notes; imported: 117; top-k=5

## Verdict

Real pipeline materially improves over the vector lower bound; hybrid/rerank is closing a meaningful gap.

## Distribution

- full coverage (cov=1): 31/59 (52.5%)
- partial (0<cov<1): 7
- miss (cov=0): 21
- mean cov: 0.574
- delta fullRate vs phase1: 0.458

## K Sweep Diagnostics

| k | fullRate | mean cov | sourceHit@k | full | partial | miss |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 52.5% | 0.574 | 59.3% | 31 | 7 | 21 |
| 10 | 72.9% | 0.775 | 74.6% | 43 | 5 | 11 |
| 20 | 78.0% | 0.823 | 81.4% | 46 | 5 | 8 |

## Stage Diagnostics

| stage | k | fullRate | mean cov | sourceHit@k | full | partial | miss |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| vector | 5 | 3.4% | 0.042 | 3.4% | 2 | 2 | 55 |
| vector | 10 | 3.4% | 0.042 | 3.4% | 2 | 2 | 55 |
| vector | 20 | 3.4% | 0.079 | 3.4% | 2 | 7 | 50 |
| keyword | 5 | 40.7% | 0.523 | 72.9% | 24 | 13 | 22 |
| keyword | 10 | 50.8% | 0.619 | 79.7% | 30 | 12 | 17 |
| keyword | 20 | 61.0% | 0.713 | 83.1% | 36 | 12 | 11 |
| hybrid | 5 | 20.3% | 0.316 | 59.3% | 12 | 14 | 33 |
| hybrid | 10 | 44.1% | 0.552 | 74.6% | 26 | 13 | 20 |
| hybrid | 20 | 52.5% | 0.641 | 81.4% | 31 | 13 | 15 |
| rerank | 5 | 20.3% | 0.316 | 59.3% | 12 | 14 | 33 |
| rerank | 10 | 44.1% | 0.552 | 74.6% | 26 | 13 | 20 |
| rerank | 20 | 52.5% | 0.641 | 81.4% | 31 | 13 | 15 |
| final | 5 | 52.5% | 0.574 | 59.3% | 31 | 7 | 21 |
| final | 10 | 72.9% | 0.775 | 74.6% | 43 | 5 | 11 |
| final | 20 | 78.0% | 0.823 | 81.4% | 46 | 5 | 8 |

## Partial / Miss Queries

| cov | sourceHit@5 | sourceHit@10 | sourceHit@20 | query | source note | answer points |
| ---: | ---: | ---: | ---: | --- | --- | --- |
| 0.00 | false | false | true | 决策1到底要不要改成结构化入参？我看报告说好像不需要？ | 01_项目/旅行Agent/2026-03-26 validate_itinerary 决策文档交叉验证报告.md | 交叉验证结论：原文判断需修正。, 当前字符串方案可能更优，不急着改, 更简单的工具接口往往比更精确的 schema 效果更好。 |
| 0.00 | false | true | true | 那个代码gate的事情，外部证据有什么可怕的例子？ | 01_项目/旅行Agent/2026-03-26 validate_itinerary 决策文档交叉验证报告.md | Twitter 实战事故, $12k, Anthropic 官方减少幻觉三条指令（Reddit 2239 分）, 交叉验证结论：强力确认，优先级应为最高。 |
| 0.00 | false | true | true | 新的压缩器里怎么处理网页搜索结果的？ | 01_项目/旅行Agent/context-aware-compaction-implementation.md | web_search, title, url, score |
| 0.00 | false | true | true | 怎么才能创造财富？Naval有什么建议？ | 03_笔记/阅读/Naval_Ravikant_访谈总结.md | 💰 第三部分：财富创造原则, 核心理念, 特定知识的重要性 |
| 0.00 | false | true | true | 第一个月需要掌握哪些技能？ | 03_笔记/AI-Engineer-6-Months-Roadmap-CN.md | 学习内容, 1. Python, 2. Git 和 GitHub |
| 0.00 | false | false | false | 这个App的核心理念是什么？ | 01_项目/织词AI(ZhiciAI)/1.8.5.md | 全新的识图学词体验, 它的理念很简单, ‘所见即所学’ |
| 0.00 | false | true | true | 它怎么做到让我无压力学英语？ | 01_项目/织词AI(ZhiciAI)/1.8.5.md | 但最关键的是，你不必强迫自己一次性记住它们。, 无压力、少痛苦, 渐进式的学习, 强相关 |
| 0.00 | true | true | true | 项目整体竞争力评分从多少提升到多少？ | 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md | 8.5/10 跃升至 9.0/10, 核心结论 |
| 0.00 | false | true | true | 这次升级哪个模块改进最大？ | 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md | 质量守护（`backend/harness/`，561 行）— **8.5/10（v3: 6.5/10，+2.0）**, 这是 v3→v4 升级幅度最大的模块。 |
| 0.00 | false | false | false | TravelPlanState和plan有什么区别？ | 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md | 1. 先分清两个概念：`TravelPlanState` 和 `plan`, 1.1 `TravelPlanState` 是什么, 1.2 `plan` 是什么 |
| 0.00 | false | false | false | Phase 3有哪些子阶段？ | 01_项目/旅行Agent/2026-04-08-current-phase-prompts.md | 当前阶段采用 4 个子阶段, 子阶段 1 — `brief`, 子阶段 2 — `candidate`, 子阶段 3 — `skeleton`, 子阶段 4（仍属于 Phase 3）— `lock` |
| 0.00 | false | false | false | Agent循环是怎么处理的？上下文溢出怎么办？ | 04_剪藏/从零开始两天构建一个 Claude Code：带你拆解 AI CLI 的每一层.md | Agent Loop：while 循环背后的状态机, 工具执行管线, 自动 compact 机制, Prompt Caching |
| 0.00 | false | false | false | 老的 token 估算有啥问题？怎么修？ | 01_项目/旅行Agent/context-aware-compaction-plan.md | Token estimator is broken, len(m.content or "") // 3, new estimator that covers content + tool |
| 0.00 | false | false | false | 压缩策略的分档阈值是怎么定的？ | 01_项目/旅行Agent/context-aware-compaction-plan.md | **< 0.6** → FULL, **≥ 0.6** → COMPACT, usage_ratio = estimate_messages_tokens(messages) / prompt_budget |
| 0.00 | false | false | false | 这个项目该怎么开始学？ | 02_Agent学习/LangChain/翻译器项目/00_learning_roadmap.md | 先跑起来, 配置 `.env`, python run_web.py |
| 0.00 | false | false | true | 这个项目的学习顺序是什么？ | 02_Agent学习/LangChain/翻译器项目/00_learning_roadmap.md | 学习顺序, 按以下顺序阅读文档和对应的源码文件, / 序号 / 文档 / 你将学会 / 对应源码 / |
| 0.00 | false | false | false | Agent上下文压缩有哪些策略？各自有什么优缺点？ | 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md | Agent 上下文三种压缩策略深度解析, 策略一：滑动窗口（Sliding Window）, 策略二：LLM 摘要（LLM Summarization）, 策略三：工具结果替换（Tool Result Replacement）, 三策略横向对比, 优势, 劣势, 适用场景 |
| 0.00 | false | true | true | 系统崩溃了怎么办？ | 02_Agent学习/LangChain/翻译器项目/09_intent_classification.md | 容错设计, 超时回退, 异常回退, 系统永远不会因为分类失败而整体崩溃 |
| 0.00 | false | true | true | 你们系统是怎么把我说的内容变成记忆的？提取时会不会影响聊天速度？ | 01_项目/旅行Agent/记忆提取与召回升级洞察.md | 1.6 “提取”是怎么发生的, A. 提取是异步后台任务，不阻塞回答, B. 提取前先过 gate, C. 提取只看一小段用户消息窗口 |
| 0.00 | true | true | true | 你们觉得长期记忆应该记住什么？是具体的景点还是别的？ | 01_项目/旅行Agent/记忆提取与召回升级洞察.md | 4. 新判断：旅行长期记忆的主轴，应该是稳定旅行习惯, 旅行是高变化、高探索意图的场景，长期记忆最该保留的不是“去过哪里、喜欢哪个具体景点”，而是“这个人通常怎么旅行、能接受什么、不能接受什么”。, 3.1 什么是高价值长期记忆, 3.2 什么不是长期记忆的核心 |
| 0.00 | false | false | false | 这个应用是怎么赚钱的？ | 01_项目/由我日记(BeMeNote)/应用开发文档.md | Freemium (免费增值):, 免费版:, Pro 版 (BeMeNote Pro): |
| 0.25 | false | true | true | Naval对幸福和成功有什么看法？ | 03_笔记/阅读/Naval_Ravikant_访谈总结.md | 💡 第一部分：幸福与成功, 核心观点, 关键引用, 实践建议 |
| 0.25 | true | true | true | 你们这个工具的权限是怎么分级的？有哪些模式？ | 04_剪藏/从零开始两天构建一个 Claude Code：带你拆解 AI CLI 的每一层.md | 权限系统：三种模式与两阶段分类器, default, auto, plan |
| 0.33 | false | false | true | Phase 1主要用哪些搜索工具？ | 01_项目/旅行Agent/2026-04-08-current-phase-prompts.md | xiaohongshu_search, web_search, quick_travel_search |
| 0.38 | true | true | true | 滑动窗口和LLM摘要分别适合什么场景？ | 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md | 策略一：滑动窗口（Sliding Window）, 短对话任务, 无状态交互, 成本极度敏感, 兜底策略, 策略二：LLM 摘要（LLM Summarization）, 长任务, 需要上下文连贯性 |
| 0.50 | false | false | true | 为啥不用LangChain啊？ | 01_项目/旅行Agent/interview/agent-interview-answer-key.md | 边界, 但要平衡讲 |
| 0.50 | false | false | false | 你说的那个prompt在skills里到底干嘛用的？ | 00_收件箱/关于 Skills 的一些想法.md | Prompt, skills |
| 0.67 | true | true | true | 为什么需要 Red Flags，而不是只写正向指令？ | 01_项目/旅行Agent/interview/prompt-engineering.md | 2. GLOBAL_RED_FLAGS, Q：为什么需要 Red Flags，而不是只写正向指令？, prompt 管意图、顺序和注意力；代码管不可违反的事实、权限和状态一致性。 |

