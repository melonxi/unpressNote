# ObBase Real Pipeline Validation

Generated: 2026-06-04T14:37:59.450Z
Corpus: 117 notes; imported: 117; top-k=5

## Verdict

Real pipeline materially improves over the vector lower bound; hybrid/rerank is closing a meaningful gap.

## Distribution

- full coverage (cov=1): 25/59 (42.4%)
- partial (0<cov<1): 17
- miss (cov=0): 17
- mean cov: 0.576
- delta fullRate vs phase1: 0.356

## K Sweep Diagnostics

| k | fullRate | mean cov | sourceHit@k | full | partial | miss |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 42.4% | 0.576 | 61.0% | 25 | 17 | 17 |
| 10 | 49.2% | 0.623 | 66.1% | 29 | 15 | 15 |
| 20 | 61.0% | 0.723 | 79.7% | 36 | 13 | 10 |

## Stage Diagnostics

| stage | k | fullRate | mean cov | sourceHit@k | full | partial | miss |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| vector | 5 | 23.7% | 0.446 | 78.0% | 14 | 24 | 21 |
| vector | 10 | 33.9% | 0.546 | 81.4% | 20 | 24 | 15 |
| vector | 20 | 47.5% | 0.641 | 81.4% | 28 | 19 | 12 |
| keyword | 5 | 28.8% | 0.465 | 72.9% | 17 | 20 | 22 |
| keyword | 10 | 37.3% | 0.556 | 79.7% | 22 | 20 | 17 |
| keyword | 20 | 47.5% | 0.650 | 83.1% | 28 | 20 | 11 |
| hybrid | 5 | 15.3% | 0.376 | 59.3% | 9 | 27 | 23 |
| hybrid | 10 | 30.5% | 0.506 | 66.1% | 18 | 22 | 19 |
| hybrid | 20 | 44.1% | 0.636 | 79.7% | 26 | 21 | 12 |
| rerank | 5 | 20.3% | 0.441 | 61.0% | 12 | 28 | 19 |
| rerank | 10 | 35.6% | 0.542 | 66.1% | 21 | 20 | 18 |
| rerank | 20 | 44.1% | 0.636 | 79.7% | 26 | 21 | 12 |
| final | 5 | 42.4% | 0.576 | 61.0% | 25 | 17 | 17 |
| final | 10 | 49.2% | 0.623 | 66.1% | 29 | 15 | 15 |
| final | 20 | 61.0% | 0.723 | 79.7% | 36 | 13 | 10 |

## Partial / Miss Queries

| cov | sourceHit@5 | sourceHit@10 | sourceHit@20 | query | source note | answer points |
| ---: | ---: | ---: | ---: | --- | --- | --- |
| 0.00 | false | true | true | Agent循环什么时候会结束？是正常结束还是强制结束？ | 02_Agent学习/知识/nanobot-guides/06_loop_and_skills_deep_dive.md | 正常结束, 强制结束, 正常结束是由 LLM 自己决定的, 强制结束是安全保护 |
| 0.00 | false | false | true | Skills是怎么加载到上下文中的？全部加载还是只加载摘要？ | 02_Agent学习/知识/nanobot-guides/06_loop_and_skills_deep_dive.md | 第一层：always skills → 全文注入, 第二层：其他 skills → 只放摘要, ~100 tokens |
| 0.00 | false | false | false | 那个代码gate的事情，外部证据有什么可怕的例子？ | 01_项目/旅行Agent/2026-03-26 validate_itinerary 决策文档交叉验证报告.md | Twitter 实战事故, $12k, Anthropic 官方减少幻觉三条指令（Reddit 2239 分）, 交叉验证结论：强力确认，优先级应为最高。 |
| 0.00 | false | false | true | temperature参数怎么设置？不同的值有什么区别？ | 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md | temperature 参数, `temperature=0`, `temperature=0.3`, `temperature=1.0` |
| 0.00 | false | false | false | 项目中异步编程是怎么实现的？ | 02_Agent学习/LangChain/翻译器项目/01_python_basics.md | 5. async / await, 同步版本 — 阻塞当前线程, 异步版本 — 不阻塞事件循环, 为什么需要异步？ |
| 0.00 | false | false | false | 这个App的核心理念是什么？ | 01_项目/织词AI(ZhiciAI)/1.8.5.md | 全新的识图学词体验, 它的理念很简单, ‘所见即所学’ |
| 0.00 | true | true | true | 项目整体竞争力评分从多少提升到多少？ | 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md | 8.5/10 跃升至 9.0/10, 核心结论 |
| 0.00 | false | false | false | 这次升级哪个模块改进最大？ | 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md | 质量守护（`backend/harness/`，561 行）— **8.5/10（v3: 6.5/10，+2.0）**, 这是 v3→v4 升级幅度最大的模块。 |
| 0.00 | false | false | true | TravelPlanState和plan有什么区别？ | 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md | 1. 先分清两个概念：`TravelPlanState` 和 `plan`, 1.1 `TravelPlanState` 是什么, 1.2 `plan` 是什么 |
| 0.00 | false | false | true | 腾讯招Agent方向的人，技术上都要求什么？ | 04_剪藏/行业报告/腾讯Agent相关岗位JD完整收集与分析报告.md | 技术能力要求, 核心技术栈：, 经验要求, 加分项 |
| 0.00 | false | true | true | Phase 3有哪些子阶段？ | 01_项目/旅行Agent/2026-04-08-current-phase-prompts.md | 当前阶段采用 4 个子阶段, 子阶段 1 — `brief`, 子阶段 2 — `candidate`, 子阶段 3 — `skeleton`, 子阶段 4（仍属于 Phase 3）— `lock` |
| 0.00 | false | false | false | Agent循环是怎么处理的？上下文溢出怎么办？ | 04_剪藏/从零开始两天构建一个 Claude Code：带你拆解 AI CLI 的每一层.md | Agent Loop：while 循环背后的状态机, 工具执行管线, 自动 compact 机制, Prompt Caching |
| 0.00 | false | false | false | 压缩策略的分档阈值是怎么定的？ | 01_项目/旅行Agent/context-aware-compaction-plan.md | **< 0.6** → FULL, **≥ 0.6** → COMPACT, usage_ratio = estimate_messages_tokens(messages) / prompt_budget |
| 0.00 | false | false | false | 这个项目该怎么开始学？ | 02_Agent学习/LangChain/翻译器项目/00_learning_roadmap.md | 先跑起来, 配置 `.env`, python run_web.py |
| 0.00 | false | false | true | 这个项目的学习顺序是什么？ | 02_Agent学习/LangChain/翻译器项目/00_learning_roadmap.md | 学习顺序, 按以下顺序阅读文档和对应的源码文件, / 序号 / 文档 / 你将学会 / 对应源码 / |
| 0.00 | false | false | false | 系统崩溃了怎么办？ | 02_Agent学习/LangChain/翻译器项目/09_intent_classification.md | 容错设计, 超时回退, 异常回退, 系统永远不会因为分类失败而整体崩溃 |
| 0.00 | false | false | true | 这个应用是怎么赚钱的？ | 01_项目/由我日记(BeMeNote)/应用开发文档.md | Freemium (免费增值):, 免费版:, Pro 版 (BeMeNote Pro): |
| 0.20 | true | true | true | AgentLoop模块的核心职责和关键方法有哪些？ | 02_Agent学习/知识/nanobot-guides/README.md | *核心职责**, 关键方法, `run()`, `_run_agent_loop()`, `_process_message()` |
| 0.25 | false | false | true | 新的压缩器里怎么处理网页搜索结果的？ | 01_项目/旅行Agent/context-aware-compaction-implementation.md | web_search, title, url, score |
| 0.25 | false | false | false | 它怎么做到让我无压力学英语？ | 01_项目/织词AI(ZhiciAI)/1.8.5.md | 但最关键的是，你不必强迫自己一次性记住它们。, 无压力、少痛苦, 渐进式的学习, 强相关 |
| 0.33 | true | true | true | 老的 token 估算有啥问题？怎么修？ | 01_项目/旅行Agent/context-aware-compaction-plan.md | Token estimator is broken, len(m.content or "") // 3, new estimator that covers content + tool |
| 0.50 | true | true | true | 怎么换不同的模型提供商？比如用Anthropic或者本地Ollama？ | 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md | 02 — LangChain 模型：多 Provider 切换, `init_chat_model` — 统一入口 |
| 0.50 | false | false | false | 你们这个工具的权限是怎么分级的？有哪些模式？ | 04_剪藏/从零开始两天构建一个 Claude Code：带你拆解 AI CLI 的每一层.md | 权限系统：三种模式与两阶段分类器, default, auto, plan |
| 0.50 | false | false | true | 为啥不用LangChain啊？ | 01_项目/旅行Agent/interview/agent-interview-answer-key.md | 边界, 但要平衡讲 |
| 0.50 | true | true | true | LangGraph里怎么添加条件路由啊？ | 02_Agent学习/LangChain/翻译器项目/07_langgraph_state_graph.md | 第 4 步：添加条件路由, `route_by_intent` 函数根据分类结果返回下一个节点的名字 |
| 0.50 | true | true | true | 节点函数返回什么？ | 02_Agent学习/LangChain/翻译器项目/07_langgraph_state_graph.md | 返回**要更新的字段**（不是整个 state）, 只包含需要更新的字段 |
| 0.50 | false | false | false | 你说的那个prompt在skills里到底干嘛用的？ | 00_收件箱/关于 Skills 的一些想法.md | Prompt, skills |
| 0.67 | true | true | true | 决策1到底要不要改成结构化入参？我看报告说好像不需要？ | 01_项目/旅行Agent/2026-03-26 validate_itinerary 决策文档交叉验证报告.md | 交叉验证结论：原文判断需修正。, 当前字符串方案可能更优，不急着改, 更简单的工具接口往往比更精确的 schema 效果更好。 |
| 0.67 | true | true | true | 为什么需要 Red Flags，而不是只写正向指令？ | 01_项目/旅行Agent/interview/prompt-engineering.md | 2. GLOBAL_RED_FLAGS, Q：为什么需要 Red Flags，而不是只写正向指令？, prompt 管意图、顺序和注意力；代码管不可违反的事实、权限和状态一致性。 |
| 0.67 | false | true | true | Phase 1主要用哪些搜索工具？ | 01_项目/旅行Agent/2026-04-08-current-phase-prompts.md | xiaohongshu_search, web_search, quick_travel_search |
| 0.67 | true | true | true | 结构化输出有哪两种方式？推荐用哪个？ | 02_Agent学习/LangChain/翻译器项目/05_langchain_structured_output.md | 两种使用方式, 方式 1：`with_structured_output()`（推荐）, 方式 2：手动解析（兼容性更好） |
| 0.75 | true | true | true | AgentLoop.run()的核心循环是怎么样的？ | 01_项目/旅行Agent/interview/agent-interview-answer-key.md | Q：`AgentLoop.run()` 的核心循环是什么？, run_llm_turn(), _execute_tool_batch(), detect_phase_transition() |
| 0.75 | true | true | true | Agent上下文压缩有哪些策略？各自有什么优缺点？ | 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md | Agent 上下文三种压缩策略深度解析, 策略一：滑动窗口（Sliding Window）, 策略二：LLM 摘要（LLM Summarization）, 策略三：工具结果替换（Tool Result Replacement）, 三策略横向对比, 优势, 劣势, 适用场景 |
| 0.80 | true | true | true | Agent模块应该按照什么顺序来学习？ | 02_Agent学习/知识/nanobot-guides/README.md | 学习路径, 阅读源码顺序, 先跑通流程, 再看核心类, 深入工具 |

