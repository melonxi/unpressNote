# ObBase Real Pipeline Validation

Generated: 2026-07-23T13:00:51.422Z
Corpus: 95 notes; imported: 95; top-k=5

## Verdict

Real pipeline materially improves over the vector lower bound; hybrid/rerank is closing a meaningful gap.

## Distribution

- full coverage (cov=1): 19/59 (32.2%)
- partial (0<cov<1): 7
- miss (cov=0): 33
- mean cov: 0.377
- delta fullRate vs phase1: 0.254

## K Sweep Diagnostics

| k | fullRate | mean cov | sourceHit@k | full | partial | miss |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 32.2% | 0.377 | 45.8% | 19 | 7 | 33 |
| 10 | 37.3% | 0.416 | 52.5% | 22 | 6 | 31 |
| 20 | 37.3% | 0.425 | 61.0% | 22 | 7 | 30 |

## Stage Diagnostics

| stage | k | fullRate | mean cov | sourceHit@k | full | partial | miss |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| vector | 5 | 27.1% | 0.338 | 59.3% | 16 | 7 | 36 |
| vector | 10 | 30.5% | 0.360 | 61.0% | 18 | 6 | 35 |
| vector | 20 | 35.6% | 0.408 | 64.4% | 21 | 7 | 31 |
| keyword | 5 | 18.6% | 0.273 | 22.0% | 11 | 10 | 38 |
| keyword | 10 | 28.8% | 0.352 | 23.7% | 17 | 8 | 34 |
| keyword | 20 | 32.2% | 0.365 | 23.7% | 19 | 6 | 34 |
| hybrid | 5 | 25.4% | 0.334 | 44.1% | 15 | 10 | 34 |
| hybrid | 10 | 33.9% | 0.401 | 57.6% | 20 | 7 | 32 |
| hybrid | 20 | 35.6% | 0.412 | 61.0% | 21 | 7 | 31 |
| rerank | 5 | 28.8% | 0.355 | 45.8% | 17 | 8 | 34 |
| rerank | 10 | 33.9% | 0.406 | 52.5% | 20 | 8 | 31 |
| rerank | 20 | 35.6% | 0.412 | 61.0% | 21 | 7 | 31 |
| final | 5 | 32.2% | 0.377 | 45.8% | 19 | 7 | 33 |
| final | 10 | 37.3% | 0.416 | 52.5% | 22 | 6 | 31 |
| final | 20 | 37.3% | 0.425 | 61.0% | 22 | 7 | 30 |

## Partial / Miss Queries

| cov | sourceHit@5 | sourceHit@10 | sourceHit@20 | query | source note | answer points |
| ---: | ---: | ---: | ---: | --- | --- | --- |
| 0.00 | false | false | false | 那张配图拆解里，Codex是怎么像工程师一样排障和修复的？ | 02_Agent学习/知识/OpenAI 的 Agent 优先开发实践拆解.md | 阶段 3：Codex 的思考与反馈闭环, Query, Correlate, Reason, Implement change, Feedback loop |
| 0.00 | false | false | false | 决策1到底要不要改成结构化入参？我看报告说好像不需要？ | 01_项目/旅行Agent/2026-03-26 validate_itinerary 决策文档交叉验证报告.md | 交叉验证结论：原文判断需修正。, 当前字符串方案可能更优，不急着改, 更简单的工具接口往往比更精确的 schema 效果更好。 |
| 0.00 | false | false | true | 那个代码gate的事情，外部证据有什么可怕的例子？ | 01_项目/旅行Agent/2026-03-26 validate_itinerary 决策文档交叉验证报告.md | Twitter 实战事故, $12k, Anthropic 官方减少幻觉三条指令（Reddit 2239 分）, 交叉验证结论：强力确认，优先级应为最高。 |
| 0.00 | true | true | true | Naval对幸福和成功有什么看法？ | 03_笔记/阅读/Naval_Ravikant_访谈总结.md | 💡 第一部分：幸福与成功, 核心观点, 关键引用, 实践建议 |
| 0.00 | true | true | true | 怎么才能创造财富？Naval有什么建议？ | 03_笔记/阅读/Naval_Ravikant_访谈总结.md | 💰 第三部分：财富创造原则, 核心理念, 特定知识的重要性 |
| 0.00 | true | true | true | 第一个月需要掌握哪些技能？ | 03_笔记/AI-Engineer-6-Months-Roadmap-CN.md | 学习内容, 1. Python, 2. Git 和 GitHub |
| 0.00 | false | false | false | Agent模块应该按照什么顺序来学习？ | 02_Agent学习/知识/nanobot-guides/README.md | 学习路径, 阅读源码顺序, 先跑通流程, 再看核心类, 深入工具 |
| 0.00 | false | true | true | 怎么换不同的模型提供商？比如用Anthropic或者本地Ollama？ | 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md | 02 — LangChain 模型：多 Provider 切换, `init_chat_model` — 统一入口 |
| 0.00 | false | false | false | temperature参数怎么设置？不同的值有什么区别？ | 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md | temperature 参数, `temperature=0`, `temperature=0.3`, `temperature=1.0` |
| 0.00 | true | true | true | 这个项目用到了哪些Python核心语法？ | 02_Agent学习/LangChain/翻译器项目/01_python_basics.md | 1. 类型注解（Type Hints）, 2. 枚举（Enum）, 3. dataclass, 4. Pydantic 模型 |
| 0.00 | true | true | true | 项目中异步编程是怎么实现的？ | 02_Agent学习/LangChain/翻译器项目/01_python_basics.md | 5. async / await, 同步版本 — 阻塞当前线程, 异步版本 — 不阻塞事件循环, 为什么需要异步？ |
| 0.00 | false | false | false | 这个App的核心理念是什么？ | 01_项目/织词AI(ZhiciAI)/1.8.5.md | 全新的识图学词体验, 它的理念很简单, ‘所见即所学’ |
| 0.00 | false | false | false | 它怎么做到让我无压力学英语？ | 01_项目/织词AI(ZhiciAI)/1.8.5.md | 但最关键的是，你不必强迫自己一次性记住它们。, 无压力、少痛苦, 渐进式的学习, 强相关 |
| 0.00 | true | true | true | 项目整体竞争力评分从多少提升到多少？ | 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md | 8.5/10 跃升至 9.0/10, 核心结论 |
| 0.00 | false | true | true | 这次升级哪个模块改进最大？ | 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md | 质量守护（`backend/harness/`，561 行）— **8.5/10（v3: 6.5/10，+2.0）**, 这是 v3→v4 升级幅度最大的模块。 |
| 0.00 | false | false | true | TravelPlanState和plan有什么区别？ | 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md | 1. 先分清两个概念：`TravelPlanState` 和 `plan`, 1.1 `TravelPlanState` 是什么, 1.2 `plan` 是什么 |
| 0.00 | true | true | true | 为什么需要 Red Flags，而不是只写正向指令？ | 01_项目/旅行Agent/interview/prompt-engineering.md | 2. GLOBAL_RED_FLAGS, Q：为什么需要 Red Flags，而不是只写正向指令？, prompt 管意图、顺序和注意力；代码管不可违反的事实、权限和状态一致性。 |
| 0.00 | false | false | false | 腾讯招Agent方向的人，技术上都要求什么？ | 04_剪藏/行业报告/腾讯Agent相关岗位JD完整收集与分析报告.md | 技术能力要求, 核心技术栈：, 经验要求, 加分项 |
| 0.00 | false | false | false | 腾讯Agent岗位的薪资大概多少？国内和海外分别怎么样？ | 04_剪藏/行业报告/腾讯Agent相关岗位JD完整收集与分析报告.md | 国内岗位薪资：, 海外岗位薪资： |
| 0.00 | false | false | false | 面试官最关注哪些工程亮点？ | 01_项目/旅行Agent/ultimate-evolution-interview-guide.md | 亮点 A: Agent Loop 的工程深度（agent/loop.py — 667 行）, 亮点 B: 确定性阶段转换 —— 关键 Trade-off, 亮点 C: 4 层上下文组装 + 压缩迭代故事, 亮点 D: 可观测性是 Day 1 设计 |
| 0.00 | true | true | true | Phase 1 到底注入了哪些工具？ | 01_项目/旅行Agent/2026-04-02 Travel Agent 工具注入与解耦对话总结.md | 1. Phase 1 注入了哪些工具, update_plan_state, phases=[1, 2, 3, 4, 5, 7] |
| 0.00 | true | true | true | 工具是在什么时候注入的？ | 01_项目/旅行Agent/2026-04-02 Travel Agent 工具注入与解耦对话总结.md | 2. 工具真正是在什么时机注入的, agent.run(messages, phase=plan.phase), plan.phase |
| 0.00 | false | false | false | 压缩策略的分档阈值是怎么定的？ | 01_项目/旅行Agent/context-aware-compaction-plan.md | **< 0.6** → FULL, **≥ 0.6** → COMPACT, usage_ratio = estimate_messages_tokens(messages) / prompt_budget |
| 0.00 | false | false | false | 为啥不用LangChain啊？ | 01_项目/旅行Agent/interview/agent-interview-answer-key.md | 边界, 但要平衡讲 |
| 0.00 | false | false | true | 这个项目该怎么开始学？ | 02_Agent学习/LangChain/翻译器项目/00_learning_roadmap.md | 先跑起来, 配置 `.env`, python run_web.py |
| 0.00 | false | true | true | 这个项目的学习顺序是什么？ | 02_Agent学习/LangChain/翻译器项目/00_learning_roadmap.md | 学习顺序, 按以下顺序阅读文档和对应的源码文件, / 序号 / 文档 / 你将学会 / 对应源码 / |
| 0.00 | false | false | false | Naval Ravikant 是怎么看幸福和成功的关系的？ | 03_笔记/阅读/Naval_Ravikant_Harsh_Truths_Summary.md | 一、幸福与成功的关系, 1.2 Naval 的修正观点, 幸福与成功的动态关系：, 核心洞察： |
| 0.00 | false | false | false | Naval 说名声有什么代价？ | 03_笔记/阅读/Naval_Ravikant_Harsh_Truths_Summary.md | 三、名声的代价, 3.2 名声的隐性成本, 3.3 Naval 的建议 |
| 0.00 | false | true | true | LangGraph里怎么添加条件路由啊？ | 02_Agent学习/LangChain/翻译器项目/07_langgraph_state_graph.md | 第 4 步：添加条件路由, `route_by_intent` 函数根据分类结果返回下一个节点的名字 |
| 0.00 | false | false | false | 节点函数返回什么？ | 02_Agent学习/LangChain/翻译器项目/07_langgraph_state_graph.md | 返回**要更新的字段**（不是整个 state）, 只包含需要更新的字段 |
| 0.00 | false | false | false | 结构化输出有哪两种方式？推荐用哪个？ | 02_Agent学习/LangChain/翻译器项目/05_langchain_structured_output.md | 两种使用方式, 方式 1：`with_structured_output()`（推荐）, 方式 2：手动解析（兼容性更好） |
| 0.00 | false | false | false | 你们系统是怎么把我说的内容变成记忆的？提取时会不会影响聊天速度？ | 01_项目/旅行Agent/记忆提取与召回升级洞察.md | 1.6 “提取”是怎么发生的, A. 提取是异步后台任务，不阻塞回答, B. 提取前先过 gate, C. 提取只看一小段用户消息窗口 |
| 0.00 | false | false | false | 你们觉得长期记忆应该记住什么？是具体的景点还是别的？ | 01_项目/旅行Agent/记忆提取与召回升级洞察.md | 4. 新判断：旅行长期记忆的主轴，应该是稳定旅行习惯, 旅行是高变化、高探索意图的场景，长期记忆最该保留的不是“去过哪里、喜欢哪个具体景点”，而是“这个人通常怎么旅行、能接受什么、不能接受什么”。, 3.1 什么是高价值长期记忆, 3.2 什么不是长期记忆的核心 |
| 0.20 | false | false | false | AgentLoop模块的核心职责和关键方法有哪些？ | 02_Agent学习/知识/nanobot-guides/README.md | *核心职责**, 关键方法, `run()`, `_run_agent_loop()`, `_process_message()` |
| 0.25 | false | false | false | 翻译输出模型 TranslationOutput 有哪些字段？ | 02_Agent学习/LangChain/翻译器项目/05_langchain_structured_output.md | TranslationOutput, - translated_text, - confidence, - alternatives |
| 0.33 | true | true | true | Agent是怎么在不同phase之间传递信息的？ | 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md | TravelPlanState、plan 与 update_plan_state：当前 Agent 如何在不同 phase 之间共享信息, 6. phase 之间的信息到底是怎么传递的, 6.1 phase A 先把结果写进 plan |
| 0.33 | false | false | false | 老的 token 估算有啥问题？怎么修？ | 01_项目/旅行Agent/context-aware-compaction-plan.md | Token estimator is broken, len(m.content or "") // 3, new estimator that covers content + tool |
| 0.60 | true | true | true | Phase 3有哪些子阶段？ | 01_项目/旅行Agent/2026-04-08-current-phase-prompts.md | 当前阶段采用 4 个子阶段, 子阶段 1 — `brief`, 子阶段 2 — `candidate`, 子阶段 3 — `skeleton`, 子阶段 4（仍属于 Phase 3）— `lock` |
| 0.75 | true | true | true | Agent上下文压缩有哪些策略？各自有什么优缺点？ | 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md | Agent 上下文三种压缩策略深度解析, 策略一：滑动窗口（Sliding Window）, 策略二：LLM 摘要（LLM Summarization）, 策略三：工具结果替换（Tool Result Replacement）, 三策略横向对比, 优势, 劣势, 适用场景 |
| 0.75 | true | true | true | 滑动窗口和LLM摘要分别适合什么场景？ | 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md | 策略一：滑动窗口（Sliding Window）, 短对话任务, 无状态交互, 成本极度敏感, 兜底策略, 策略二：LLM 摘要（LLM Summarization）, 长任务, 需要上下文连贯性 |

