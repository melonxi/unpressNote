# ObBase Phase 3 Top5 Failure Diagnosis

Source report: docs/rag/eval/obbase-real-pipeline-report.json
Generated: 2026-06-04T11:36:55.891Z

## Summary

- full: 19
- partial_source_hit_at_5: 22
- source_hit_answer_miss_at_5: 6
- source_miss_at_5: 12

## Priority

1. Fix `source_miss_at_5` first: correct source note did not enter top5, so this is retrieval/query/rerank.
2. Then inspect `source_hit_answer_miss_at_5`: source note entered top5 but answer evidence was not covered, so this is chunk/context expansion or evaluation strictness.
3. Use the new topK sweep instrumentation to see whether source misses become source hits at top10/top20 before changing ranking logic.

## full (19)


## partial_source_hit_at_5 (22)

- cov=0.25 | OpenAI那个Agent优先开发，到底做了哪些关键决策？
  source: 02_Agent学习/知识/OpenAI 的 Agent 优先开发实践拆解.md
  top5: 02_Agent学习/知识/OpenAI 的 Agent 优先开发实践拆解.md ; 02_Agent学习/知识/OpenAI 的 Agent 优先开发实践拆解.md ; 02_Agent学习/知识/OpenAI 的 Agent 优先开发实践拆解.md ; 02_Agent学习/知识/OpenAI 的 Agent 优先开发实践拆解.md ; 02_Agent学习/知识/OpenAI 的 Agent 优先开发实践拆解.md
- cov=0.67 | Skills是怎么加载到上下文中的？全部加载还是只加载摘要？
  source: 02_Agent学习/知识/nanobot-guides/06_loop_and_skills_deep_dive.md
  top5: 02_Agent学习/知识/nanobot-guides/06_loop_and_skills_deep_dive.md ; 04_剪藏/技术文章/你不知道的 Claude Code：架构、治理与工程实践.md ; 04_剪藏/技术文章/你不知道的 Claude Code：架构、治理与工程实践.md ; 04_剪藏/技术文章/你不知道的 Claude Code：架构、治理与工程实践.md ; 02_Agent学习/知识/nanobot-guides/06_loop_and_skills_deep_dive.md
- cov=0.33 | 决策1到底要不要改成结构化入参？我看报告说好像不需要？
  source: 01_项目/旅行Agent/2026-03-26 validate_itinerary 决策文档交叉验证报告.md
  top5: 01_项目/旅行Agent/2026-03-26 Travel Agent 决策版 - validate_itinerary、结构化入参与幻觉.md ; 01_项目/旅行Agent/2026-03-26 Travel Agent 决策版 - validate_itinerary、结构化入参与幻觉.md ; 01_项目/旅行Agent/2026-03-26 Travel Agent 决策版 - validate_itinerary、结构化入参与幻觉.md ; 01_项目/旅行Agent/2026-03-26 validate_itinerary 决策文档交叉验证报告.md ; 01_项目/旅行Agent/2026-03-26 Travel Agent Session - validate_itinerary、结构化输出与幻觉.md
- cov=0.25 | 这次改动主要改了哪些文件？
  source: 01_项目/旅行Agent/context-aware-compaction-implementation.md
  top5: 01_项目/旅行Agent/记忆提取与召回升级洞察.md ; 01_项目/旅行Agent/context-aware-compaction-implementation.md ; 01_项目/旅行Agent/context-aware-compaction-implementation.md ; 01_项目/旅行Agent/context-aware-compaction-implementation.md ; 01_项目/旅行Agent/context-aware-compaction-implementation.md
- cov=0.75 | Naval对幸福和成功有什么看法？
  source: 03_笔记/阅读/Naval_Ravikant_访谈总结.md
  top5: 03_笔记/阅读/Naval_Ravikant_Harsh_Truths_Summary.md ; 03_笔记/阅读/Naval_Ravikant_Harsh_Truths_Summary.md ; 03_笔记/阅读/Naval_Ravikant_访谈总结.md ; 03_笔记/阅读/Naval_Ravikant_访谈总结.md ; 03_笔记/阅读/Naval_Ravikant_Harsh_Truths_Summary.md
- cov=0.20 | AgentLoop模块的核心职责和关键方法有哪些？
  source: 02_Agent学习/知识/nanobot-guides/README.md
  top5: 02_Agent学习/知识/nanobot-guides/README.md ; 01_项目/旅行Agent/agent-interview-answer-key.md ; 01_项目/旅行Agent/interview/agent-interview-answer-key.md ; 02_Agent学习/知识/nanobot-guides/README.md ; 02_Agent学习/知识/Agent 原理架构与工程实践 - 辅助阅读指南.md
- cov=0.50 | 怎么换不同的模型提供商？比如用Anthropic或者本地Ollama？
  source: 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md
  top5: 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md ; 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md ; 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md ; 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md ; 04_剪藏/从零开始两天构建一个 Claude Code：带你拆解 AI CLI 的每一层.md
- cov=0.25 | temperature参数怎么设置？不同的值有什么区别？
  source: 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md
  top5: 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md ; 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md ; 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md ; 02_Agent学习/知识/nanobot-guides/05_subagent.md ; 02_Agent学习/知识/nanobot-guides/03_memory.md
- cov=0.75 | 这个项目用到了哪些Python核心语法？
  source: 02_Agent学习/LangChain/翻译器项目/01_python_basics.md
  top5: 02_Agent学习/LangChain/翻译器项目/01_python_basics.md ; 02_Agent学习/LangChain/翻译器项目/01_python_basics.md ; 02_Agent学习/LangChain/翻译器项目/01_python_basics.md ; 02_Agent学习/LangChain/翻译器项目/01_python_basics.md ; 02_Agent学习/LangChain/翻译器项目/01_python_basics.md
- cov=0.67 | Agent是怎么在不同phase之间传递信息的？
  source: 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md
  top5: 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md ; 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md ; 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md ; 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md ; 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md
- cov=0.67 | 为什么需要 Red Flags，而不是只写正向指令？
  source: 01_项目/旅行Agent/interview/prompt-engineering.md
  top5: 01_项目/旅行Agent/interview/prompt-engineering.md ; 02_Agent学习/面试资产/Ship-Learn-Next Plan - Agent Job Sprint.md ; 01_项目/旅行Agent/interview/context-engineering.md ; 01_项目/旅行Agent/interview/prompt-engineering.md ; 02_Agent学习/知识/nanobot-guides/agent-short-term-memory-learning-and-practice-tutorial.md
- cov=0.20 | Phase 3有哪些子阶段？
  source: 01_项目/旅行Agent/2026-04-08-current-phase-prompts.md
  top5: 01_项目/旅行Agent/interview/agent-interview-answer-key.md ; 01_项目/旅行Agent/agent-interview-answer-key.md ; 01_项目/旅行Agent/2026-04-08-current-phase-prompts.md ; 01_项目/旅行Agent/interview/prompt-engineering.md ; 01_项目/旅行Agent/interview/prompt-engineering.md
- cov=0.67 | Phase 1主要用哪些搜索工具？
  source: 01_项目/旅行Agent/2026-04-08-current-phase-prompts.md
  top5: 01_项目/旅行Agent/2026-04-02 Travel Agent 工具注入与解耦对话总结.md ; 01_项目/旅行Agent/2026-04-08-current-phase-prompts.md ; 01_项目/旅行Agent/interview/agent-loop-design.md ; 01_项目/旅行Agent/agent-interview-answer-key.md ; 01_项目/旅行Agent/tool-calling-mechanism.md
- cov=0.75 | 流式输出的时候，前端显示怎么才能不一顿一顿的？
  source: 02_Agent学习/LangChain/翻译器项目/06_langchain_streaming.md
  top5: 02_Agent学习/LangChain/翻译器项目/06_langchain_streaming.md ; 02_Agent学习/LangChain/翻译器项目/06_langchain_streaming.md ; 02_Agent学习/LangChain/翻译器项目/06_langchain_streaming.md ; 02_Agent学习/LangChain/翻译器项目/06_langchain_streaming.md ; 02_Agent学习/LangChain/翻译器项目/06_langchain_streaming.md
- cov=0.75 | AgentLoop.run()的核心循环是怎么样的？
  source: 01_项目/旅行Agent/interview/agent-interview-answer-key.md
  top5: 01_项目/旅行Agent/interview/agent-interview-answer-key.md ; 01_项目/旅行Agent/agent-interview-answer-key.md ; 01_项目/旅行Agent/interview/agent-loop-design.md ; 01_项目/旅行Agent/interview/agent-architecture-design.md ; 02_Agent学习/知识/Agent 原理架构与工程实践 - 辅助阅读指南.md
- cov=0.75 | Agent上下文压缩有哪些策略？各自有什么优缺点？
  source: 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md
  top5: 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md ; 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md ; 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md ; 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md ; 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md
- cov=0.75 | 意图分类怎么设计的？
  source: 02_Agent学习/LangChain/翻译器项目/09_intent_classification.md
  top5: 02_Agent学习/LangChain/翻译器项目/09_intent_classification.md ; 02_Agent学习/LangChain/翻译器项目/09_intent_classification.md ; 02_Agent学习/LangChain/翻译器项目/09_intent_classification.md ; 02_Agent学习/LangChain/翻译器项目/09_intent_classification.md ; 02_Agent学习/LangChain/翻译器项目/09_intent_classification.md
- cov=0.50 | LangGraph里怎么添加条件路由啊？
  source: 02_Agent学习/LangChain/翻译器项目/07_langgraph_state_graph.md
  top5: 02_Agent学习/LangChain/翻译器项目/07_langgraph_state_graph.md ; 02_Agent学习/LangChain/翻译器项目/04_langchain_tools.md ; 02_Agent学习/LangChain/翻译器项目/07_langgraph_state_graph.md ; 02_Agent学习/LangChain/翻译器项目/07_langgraph_state_graph.md ; 02_Agent学习/LangChain/翻译器项目/08_langgraph_state.md
- cov=0.50 | 节点函数返回什么？
  source: 02_Agent学习/LangChain/翻译器项目/07_langgraph_state_graph.md
  top5: 02_Agent学习/LangChain/翻译器项目/07_langgraph_state_graph.md ; 03_笔记/技术/Python函数最佳实践.md ; 02_Agent学习/LangChain/翻译器项目/07_langgraph_state_graph.md ; 02_Agent学习/LangChain/翻译器项目/08_langgraph_state.md ; 03_笔记/技术/Python函数最佳实践.md
- cov=0.33 | 结构化输出有哪两种方式？推荐用哪个？
  source: 02_Agent学习/LangChain/翻译器项目/05_langchain_structured_output.md
  top5: 02_Agent学习/LangChain/翻译器项目/05_langchain_structured_output.md ; 02_Agent学习/LangChain/翻译器项目/05_langchain_structured_output.md ; 02_Agent学习/LangChain/翻译器项目/05_langchain_structured_output.md ; 02_Agent学习/LangChain/翻译器项目/05_langchain_structured_output.md ; 02_Agent学习/LangChain/翻译器项目/05_langchain_structured_output.md
- cov=0.25 | 翻译输出模型 TranslationOutput 有哪些字段？
  source: 02_Agent学习/LangChain/翻译器项目/05_langchain_structured_output.md
  top5: 02_Agent学习/LangChain/翻译器项目/05_langchain_structured_output.md ; 02_Agent学习/LangChain/翻译器项目/05_langchain_structured_output.md ; 02_Agent学习/LangChain/翻译器项目/05_langchain_structured_output.md ; 02_Agent学习/LangChain/翻译器项目/06_langchain_streaming.md ; 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md
- cov=0.75 | 你们系统是怎么把我说的内容变成记忆的？提取时会不会影响聊天速度？
  source: 01_项目/旅行Agent/记忆提取与召回升级洞察.md
  top5: 01_项目/旅行Agent/记忆提取与召回升级洞察.md ; 01_项目/旅行Agent/记忆提取与召回升级洞察.md ; 01_项目/旅行Agent/interview/memory-system.md ; 01_项目/旅行Agent/记忆提取与召回升级洞察.md ; 01_项目/旅行Agent/记忆提取与召回升级洞察.md

## source_hit_answer_miss_at_5 (6)

- cov=0.00 | 第一个月需要掌握哪些技能？
  source: 03_笔记/AI-Engineer-6-Months-Roadmap-CN.md
  top5: 03_笔记/AI-Engineer-6-Months-Roadmap-CN.md ; 03_笔记/AI-Engineer-6-Months-Roadmap-CN.md ; 03_笔记/AI-Engineer-6-Months-Roadmap-CN.md ; 03_笔记/AI-Engineer-6-Months-Roadmap-CN.md ; 03_笔记/AI-Engineer-6-Months-Roadmap-CN.md
- cov=0.00 | 项目整体竞争力评分从多少提升到多少？
  source: 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md
  top5: 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md ; 02_Agent学习/面试资产/Agent项目研究方法论.md ; 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md ; 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md ; 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md
- cov=0.00 | 这次升级哪个模块改进最大？
  source: 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md
  top5: 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md ; 01_项目/旅行Agent/Travel Agent Pro 竞争力深度分析报告 v4.md ; 01_项目/旅行Agent/记忆提取与召回升级洞察.md ; 01_项目/由我日记(BeMeNote)/README.md ; 01_项目/由我日记(BeMeNote)/03-app-walkthrough.md
- cov=0.00 | TravelPlanState和plan有什么区别？
  source: 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md
  top5: 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md ; 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md ; 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md ; 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md ; 01_项目/旅行Agent/2026-04-08-travel-plan-state-plan-and-phase-flow.md
- cov=0.00 | 腾讯招Agent方向的人，技术上都要求什么？
  source: 04_剪藏/行业报告/腾讯Agent相关岗位JD完整收集与分析报告.md
  top5: 04_剪藏/行业报告/腾讯Agent相关岗位JD完整收集与分析报告.md ; 04_剪藏/行业报告/腾讯Agent相关岗位JD完整收集与分析报告.md ; 04_剪藏/Twitter书签/twitter书签分析_第三部分_AI工程师转型与行动清单.md ; 04_剪藏/行业报告/腾讯Agent相关岗位JD完整收集与分析报告.md ; 02_Agent学习/LangChain/翻译器项目/12_resume_agent_skills.md
- cov=0.00 | 这个项目的学习顺序是什么？
  source: 02_Agent学习/LangChain/翻译器项目/00_learning_roadmap.md
  top5: 01_项目/旅行Agent/记忆提取与召回升级洞察.md ; 02_Agent学习/LangChain/翻译器项目/00_learning_roadmap.md ; 02_Agent学习/面试资产/Agent项目研究方法论.md ; 02_Agent学习/知识/nanobot-guides/agent-short-term-memory-learning-and-practice-tutorial.md ; 02_Agent学习/面试资产/Agent项目研究方法论.md

## source_miss_at_5 (12)

- cov=0.00 | 那个代码gate的事情，外部证据有什么可怕的例子？
  source: 01_项目/旅行Agent/2026-03-26 validate_itinerary 决策文档交叉验证报告.md
  top5: 01_项目/旅行Agent/2026-03-26 Travel Agent 决策版 - validate_itinerary、结构化入参与幻觉.md ; 05_小红书素材库/AI 编程新范式：不写代码只写计划.md ; 05_小红书素材库/AI 编程新范式：不写代码只写计划.md ; 01_项目/旅行Agent/interview/orchestration.md ; 02_Agent学习/知识/Agent 原理架构与工程实践 - 辅助阅读指南.md
- cov=0.75 | 新的压缩器里怎么处理网页搜索结果的？
  source: 01_项目/旅行Agent/context-aware-compaction-implementation.md
  top5: 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md ; 01_项目/旅行Agent/2026-04-06-context-compression-mechanism.md ; 01_项目/旅行Agent/interview/context-engineering.md ; 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md ; 01_项目/旅行Agent/interview/agent-loop-design.md
- cov=0.00 | 项目中异步编程是怎么实现的？
  source: 02_Agent学习/LangChain/翻译器项目/01_python_basics.md
  top5: 01_项目/旅行Agent/记忆提取与召回升级洞察.md ; 02_Agent学习/面试资产/Agent项目研究方法论.md ; 05_小红书素材库/AI 编程新范式：不写代码只写计划.md ; 01_项目/旅行Agent/2026-03-26 Travel Agent Session - validate_itinerary、结构化输出与幻觉.md ; 02_Agent学习/面试资产/Agent项目研究方法论.md
- cov=0.00 | 这个App的核心理念是什么？
  source: 01_项目/织词AI(ZhiciAI)/1.8.5.md
  top5: 01_项目/由我日记(BeMeNote)/应用开发文档.md ; 05_小红书素材库/Compound Engineering 插件：GitHub 11K Star 的 Claude Code 神器.md ; 01_项目/由我日记(BeMeNote)/应用开发文档.md ; 01_项目/由我日记(BeMeNote)/应用开发文档.md ; 02_Agent学习/知识/Agent 工程心智模型.md
- cov=0.00 | 它怎么做到让我无压力学英语？
  source: 01_项目/织词AI(ZhiciAI)/1.8.5.md
  top5: 02_Agent学习/面试资产/Agent项目研究方法论.md ; 02_Agent学习/面试资产/Ship-Learn-Next Plan - Agent Job Sprint.md ; 02_Agent学习/面试资产/Agent项目研究方法论.md ; 02_Agent学习/面试资产/Agent项目研究方法论.md ; 02_Agent学习/面试资产/Agent项目研究方法论.md
- cov=0.00 | 你们这个工具的权限是怎么分级的？有哪些模式？
  source: 04_剪藏/从零开始两天构建一个 Claude Code：带你拆解 AI CLI 的每一层.md
  top5: 01_项目/旅行Agent/2026-03-26 Travel Agent Session - validate_itinerary、结构化输出与幻觉.md ; 02_Agent学习/知识/nanobot-guides/01_loop.md ; 01_项目/旅行Agent/agent-interview-answer-key.md ; 01_项目/旅行Agent/interview/agent-interview-answer-key.md ; 02_Agent学习/知识/nanobot-guides/07_agent_loop_patterns.md
- cov=0.00 | Agent循环是怎么处理的？上下文溢出怎么办？
  source: 04_剪藏/从零开始两天构建一个 Claude Code：带你拆解 AI CLI 的每一层.md
  top5: 02_Agent学习/知识/为什么 Agent 主循环从不改变.md ; 01_项目/旅行Agent/interview/context-engineering.md ; 02_Agent学习/知识/为什么 Agent 主循环从不改变.md ; 02_Agent学习/知识/为什么 Agent 主循环从不改变.md ; 02_Agent学习/知识/为什么 Agent 主循环从不改变.md
- cov=0.33 | 老的 token 估算有啥问题？怎么修？
  source: 01_项目/旅行Agent/context-aware-compaction-plan.md
  top5: 01_项目/旅行Agent/2026-04-06-context-compression-mechanism.md ; 01_项目/旅行Agent/interview/llm-infrastructure.md ; 01_项目/旅行Agent/interview/observability-evaluation-production.md ; 01_项目/旅行Agent/interview/context-engineering.md ; 01_项目/旅行Agent/agent-interview-answer-key.md
- cov=0.00 | 压缩策略的分档阈值是怎么定的？
  source: 01_项目/旅行Agent/context-aware-compaction-plan.md
  top5: 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md ; 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md ; 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md ; 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md ; 02_Agent学习/知识/Agent 上下文三种压缩策略深度解析.md
- cov=0.50 | 为啥不用LangChain啊？
  source: 01_项目/旅行Agent/interview/agent-interview-answer-key.md
  top5: 01_项目/旅行Agent/interview/agent-loop-design.md ; 02_Agent学习/LangChain/翻译器项目/02_langchain_models.md ; 02_Agent学习/LangChain/翻译器项目/04_langchain_tools.md ; 02_Agent学习/LangChain/翻译器项目/04_langchain_tools.md ; 02_Agent学习/LangChain/翻译器项目/04_langchain_tools.md
- cov=0.00 | 这个项目该怎么开始学？
  source: 02_Agent学习/LangChain/翻译器项目/00_learning_roadmap.md
  top5: 02_Agent学习/LangChain/01-快速入门Agent/README.md ; 01_项目/旅行Agent/记忆提取与召回升级洞察.md ; 02_Agent学习/面试资产/Agent项目研究方法论.md ; 02_Agent学习/面试资产/Agent项目研究方法论.md ; 02_Agent学习/面试资产/Agent项目研究方法论.md
- cov=0.00 | 系统崩溃了怎么办？
  source: 02_Agent学习/LangChain/翻译器项目/09_intent_classification.md
  top5: 01_项目/旅行Agent/interview/observability-evaluation-production.md ; 01_项目/旅行Agent/interview/context-engineering.md ; 04_剪藏/技术文章/你不知道的 Claude Code：架构、治理与工程实践.md ; 02_Agent学习/面试资产/Agent项目研究方法论.md ; 04_剪藏/技术文章/你不知道的 Claude Code：架构、治理与工程实践.md

