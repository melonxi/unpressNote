# ObBase Real Pipeline Validation

Generated: 2026-06-04T16:08:37.794Z
Corpus: 117 notes; imported: 117; top-k=5

## Verdict

Real pipeline materially improves over the vector lower bound; hybrid/rerank is closing a meaningful gap.

## Distribution

- full coverage (cov=1): 43/59 (72.9%)
- partial (0<cov<1): 10
- miss (cov=0): 6
- mean cov: 0.817
- delta fullRate vs phase1: 0.661

## K Sweep Diagnostics

| k | fullRate | mean cov | sourceHit@k | full | partial | miss |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 72.9% | 0.817 | 86.4% | 43 | 10 | 6 |
| 10 | 76.3% | 0.837 | 88.1% | 45 | 8 | 6 |
| 20 | 83.1% | 0.876 | 89.8% | 49 | 5 | 5 |

## Stage Diagnostics

| stage | k | fullRate | mean cov | sourceHit@k | full | partial | miss |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| vector | 5 | 33.9% | 0.537 | 78.0% | 20 | 20 | 19 |
| vector | 10 | 45.8% | 0.626 | 81.4% | 27 | 18 | 14 |
| vector | 20 | 59.3% | 0.714 | 81.4% | 35 | 13 | 11 |
| keyword | 5 | 40.7% | 0.523 | 72.9% | 24 | 13 | 22 |
| keyword | 10 | 50.8% | 0.619 | 79.7% | 30 | 12 | 17 |
| keyword | 20 | 61.0% | 0.713 | 83.1% | 36 | 12 | 11 |
| hybrid | 5 | 44.1% | 0.604 | 76.3% | 26 | 15 | 18 |
| hybrid | 10 | 59.3% | 0.698 | 83.1% | 35 | 11 | 13 |
| hybrid | 20 | 66.1% | 0.780 | 89.8% | 39 | 13 | 7 |
| rerank | 5 | 35.6% | 0.549 | 86.4% | 21 | 22 | 16 |
| rerank | 10 | 44.1% | 0.619 | 88.1% | 26 | 19 | 14 |
| rerank | 20 | 66.1% | 0.780 | 89.8% | 39 | 13 | 7 |
| final | 5 | 72.9% | 0.817 | 86.4% | 43 | 10 | 6 |
| final | 10 | 76.3% | 0.837 | 88.1% | 45 | 8 | 6 |
| final | 20 | 83.1% | 0.876 | 89.8% | 49 | 5 | 5 |

## Partial / Miss Queries

| cov | sourceHit@5 | sourceHit@10 | sourceHit@20 | query | source note | answer points |
| ---: | ---: | ---: | ---: | --- | --- | --- |
| 0.00 | false | false | false | 项目中异步编程是怎么实现的？ | 02_Agent学习/LangChain/翻译器项目/01_python_basics.md | 5. async / await, 同步版本 — 阻塞当前线程, 异步版本 — 不阻塞事件循环, 为什么需要异步？ |
| 0.00 | false | false | false | 这个App的核心理念是什么？ | 01_项目/织词AI(ZhiciAI)/1.8.5.md | 全新的识图学词体验, 它的理念很简单, ‘所见即所学’ |
| 0.00 | true | true | true | 项目整体竞争力评分从多少提升到多少？ | 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md | 8.5/10 跃升至 9.0/10, 核心结论 |
| 0.00 | false | false | false | Agent循环是怎么处理的？上下文溢出怎么办？ | 04_剪藏/从零开始两天构建一个 Claude Code：带你拆解 AI CLI 的每一层.md | Agent Loop：while 循环背后的状态机, 工具执行管线, 自动 compact 机制, Prompt Caching |
| 0.00 | false | false | false | 压缩策略的分档阈值是怎么定的？ | 01_项目/旅行Agent/context-aware-compaction-plan.md | **< 0.6** → FULL, **≥ 0.6** → COMPACT, usage_ratio = estimate_messages_tokens(messages) / prompt_budget |
| 0.00 | false | false | true | 系统崩溃了怎么办？ | 02_Agent学习/LangChain/翻译器项目/09_intent_classification.md | 容错设计, 超时回退, 异常回退, 系统永远不会因为分类失败而整体崩溃 |
| 0.20 | true | true | true | Phase 3有哪些子阶段？ | 01_项目/旅行Agent/2026-04-08-current-phase-prompts.md | 当前阶段采用 4 个子阶段, 子阶段 1 — `brief`, 子阶段 2 — `candidate`, 子阶段 3 — `skeleton`, 子阶段 4（仍属于 Phase 3）— `lock` |
| 0.25 | true | true | true | 你们这个工具的权限是怎么分级的？有哪些模式？ | 04_剪藏/从零开始两天构建一个 Claude Code：带你拆解 AI CLI 的每一层.md | 权限系统：三种模式与两阶段分类器, default, auto, plan |
| 0.33 | true | true | true | 第一个月需要掌握哪些技能？ | 03_笔记/AI-Engineer-6-Months-Roadmap-CN.md | 学习内容, 1. Python, 2. Git 和 GitHub |
| 0.33 | false | true | true | 老的 token 估算有啥问题？怎么修？ | 01_项目/旅行Agent/context-aware-compaction-plan.md | Token estimator is broken, len(m.content or "") // 3, new estimator that covers content + tool |
| 0.50 | true | true | true | 怎么换不同的模型提供商？比如用Anthropic或者本地Ollama？ | 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md | 02 — LangChain 模型：多 Provider 切换, `init_chat_model` — 统一入口 |
| 0.67 | true | true | true | 决策1到底要不要改成结构化入参？我看报告说好像不需要？ | 01_项目/旅行Agent/2026-03-26 validate_itinerary 决策文档交叉验证报告.md | 交叉验证结论：原文判断需修正。, 当前字符串方案可能更优，不急着改, 更简单的工具接口往往比更精确的 schema 效果更好。 |
| 0.67 | true | true | true | 为什么需要 Red Flags，而不是只写正向指令？ | 01_项目/旅行Agent/interview/prompt-engineering.md | 2. GLOBAL_RED_FLAGS, Q：为什么需要 Red Flags，而不是只写正向指令？, prompt 管意图、顺序和注意力；代码管不可违反的事实、权限和状态一致性。 |
| 0.75 | true | true | true | Agent上下文压缩有哪些策略？各自有什么优缺点？ | 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md | Agent 上下文三种压缩策略深度解析, 策略一：滑动窗口（Sliding Window）, 策略二：LLM 摘要（LLM Summarization）, 策略三：工具结果替换（Tool Result Replacement）, 三策略横向对比, 优势, 劣势, 适用场景 |
| 0.75 | true | true | true | 滑动窗口和LLM摘要分别适合什么场景？ | 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md | 策略一：滑动窗口（Sliding Window）, 短对话任务, 无状态交互, 成本极度敏感, 兜底策略, 策略二：LLM 摘要（LLM Summarization）, 长任务, 需要上下文连贯性 |
| 0.75 | true | true | true | 你们觉得长期记忆应该记住什么？是具体的景点还是别的？ | 01_项目/旅行Agent/记忆提取与召回升级洞察.md | 4. 新判断：旅行长期记忆的主轴，应该是稳定旅行习惯, 旅行是高变化、高探索意图的场景，长期记忆最该保留的不是“去过哪里、喜欢哪个具体景点”，而是“这个人通常怎么旅行、能接受什么、不能接受什么”。, 3.1 什么是高价值长期记忆, 3.2 什么不是长期记忆的核心 |

