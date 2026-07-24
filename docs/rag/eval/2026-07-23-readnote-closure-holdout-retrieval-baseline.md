# ObBase Real Pipeline Validation

Generated: 2026-07-23T14:34:03.976Z
Corpus: 96 notes; imported: 96; top-k=5

## Verdict

Real pipeline roughly matches the vector lower bound.

## Distribution

- full coverage (cov=1): 4/16 (25.0%)
- partial (0<cov<1): 5
- miss (cov=0): 7
- mean cov: 0.468
- delta fullRate vs phase1: n/a

## K Sweep Diagnostics

| k | fullRate | mean cov | sourceHit@k | full | partial | miss |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 25.0% | 0.468 | 100.0% | 4 | 5 | 7 |
| 10 | 25.0% | 0.468 | 100.0% | 4 | 5 | 7 |
| 20 | 25.0% | 0.468 | 100.0% | 4 | 5 | 7 |

## Stage Diagnostics

| stage | k | fullRate | mean cov | sourceHit@k | full | partial | miss |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| vector | 5 | 25.0% | 0.377 | 75.0% | 4 | 4 | 8 |
| vector | 10 | 25.0% | 0.468 | 87.5% | 4 | 5 | 7 |
| vector | 20 | 25.0% | 0.468 | 87.5% | 4 | 5 | 7 |
| keyword | 5 | 25.0% | 0.418 | 93.8% | 4 | 4 | 8 |
| keyword | 10 | 25.0% | 0.468 | 100.0% | 4 | 5 | 7 |
| keyword | 20 | 25.0% | 0.468 | 100.0% | 4 | 5 | 7 |
| hybrid | 5 | 25.0% | 0.468 | 93.8% | 4 | 5 | 7 |
| hybrid | 10 | 25.0% | 0.468 | 100.0% | 4 | 5 | 7 |
| hybrid | 20 | 25.0% | 0.468 | 100.0% | 4 | 5 | 7 |
| rerank | 5 | 25.0% | 0.468 | 100.0% | 4 | 5 | 7 |
| rerank | 10 | 25.0% | 0.468 | 100.0% | 4 | 5 | 7 |
| rerank | 20 | 25.0% | 0.468 | 100.0% | 4 | 5 | 7 |
| final | 5 | 25.0% | 0.468 | 100.0% | 4 | 5 | 7 |
| final | 10 | 25.0% | 0.468 | 100.0% | 4 | 5 | 7 |
| final | 20 | 25.0% | 0.468 | 100.0% | 4 | 5 | 7 |

## Partial / Miss Queries

| cov | sourceHit@5 | sourceHit@10 | sourceHit@20 | query | source note | answer points |
| ---: | ---: | ---: | ---: | --- | --- | --- |
| 0.00 | true | true | true | 当前 prefix cache 有哪几个客观短板？ | 01_项目/旅行Agent/interview/llm-infrastructure.md | build_time_context 用秒精度时间戳，每秒变一次会破坏 OpenAI 自动 prefix cache 命中, cached_input_tokens 没接入 SessionStats，测不出真实命中率, Anthropic 没有显式 cache_control 标注，走默认行为, 成本聚合不区分 cached/uncached，估算成本会系统性偏高 |
| 0.00 | true | true | true | 从用户消息进入到记忆注入 system prompt，Stage 0 到 Stage 4 分别做什么？ | 01_项目/旅行Agent/interview/memory-system.md | Stage 0 硬规则短路：先用词表抽信号，再按 P1-P6 输出 force_recall/skip_recall/undecided, Stage 1 LLM gate：只处理 Stage 0 undecided 样本，判断是否需要 recall 并给出 intent_type, Stage 2 retrieval plan：生成 source-aware 检索计划, Stage 3 candidate generation：跑 symbolic/semantic/lexical lanes，产出 RecallCandidate 和 evidence_by_id, Stage 4 reranker：确定性 reranker 根据 rule score + evidence score 过滤、去重、排序、按 source budget 选择 |
| 0.00 | true | true | true | Agent Loop 里工具执行管线共六个阶段，分别是什么？ | 04_剪藏/技术文章/从零开始两天构建一个 Claude Code：带你拆解 AI CLI 的每一层.md | renderToolCall：在终端展示将要执行的工具名和参数, permissionCheck：根据工具类型和参数决定是否需要用户确认, preHook：插件系统的前置拦截点, checkpoint：对破坏性操作在执行前快照相关文件状态, executeTool：调用实际工具函数, postHook：插件后置钩子 |
| 0.00 | true | true | true | 插件系统的 plugin.json 声明了哪六类扩展点？ | 04_剪藏/技术文章/从零开始两天构建一个 Claude Code：带你拆解 AI CLI 的每一层.md | skills：注入可调用的技能, agents：注入自定义 Agent 定义, hooks：前置/后置钩子, commands：自定义斜杠命令, mcpServers：注入 MCP 服务器，启动时自动连接, lspServers：注入 LSP 服务器 |
| 0.00 | true | true | true | Compact 之后必须保留的五类信息是什么？ | 04_剪藏/技术文章/你不知道的 Claude Code：架构、治理与工程实践.md | Architecture decisions（绝不能被摘要掉）, Modified files and their key changes, Current verification status（pass/fail）, Open TODOs and rollback notes, Tool outputs（可以删除，只保留 pass/fail） |
| 0.00 | true | true | true | Claude Code 内置了哪三个 subagent？ | 04_剪藏/技术文章/你不知道的 Claude Code：架构、治理与工程实践.md | Explore：只读扫库，默认跑 Haiku 省成本, Plan：规划调研, General-purpose：通用 |
| 0.00 | true | true | true | 社区总结的 session 管理四种需求分别对应什么方案？ | 03_笔记/技术/OpenClaw Session 管理分析与方案.md | 保留上下文切换 → Handoff Skill（MD 文档传递）, 多任务并行 → 多 Session + Topic/频道隔离, 长期记忆 → MEMORY.md 文件系统, 简单重置 → /new 或 /reset（不保留） |
| 0.29 | true | true | true | 如果一次规划失败，debug 的顺序是怎样的七步？ | 01_项目/旅行Agent/interview/observability-evaluation-production.md | 看 TraceViewer Summary：成本和耗时是否异常, 展开最后一个 high significance iteration, 看 tool call arguments/result preview, 看 state_changes 写入是否符合预期, 看 memory_recall 是否误召回、zero-hit、reranker fallback, 看 SSE/InternalTask 的 quality_gate 结果, 如果是上下文污染，查 append-only messages 的 context_epoch 和 rebuild_reason |
| 0.75 | true | true | true | v3 memory 只保留哪四类权威记忆？ | 01_项目/旅行Agent/interview/memory-system.md | profile.json：跨行程稳定用户画像, trip-scoped working_memory.json：当前 session/trip 的短期提醒, episodes.jsonl：Phase 7 完成后归档的完整旅行 episode, episode_slices.jsonl：从 episode 派生出的可召回片段 |
| 0.80 | true | true | true | Backtrack 触发后，BacktrackService 具体做了哪些事？ | 01_项目/旅行Agent/interview/agent-architecture-design.md | 记录 BacktrackEvent, 清理目标阶段之后的下游产物, 保留 preferences/constraints 这类跨阶段仍有效的信息, 更新 plan.phase, 触发 runtime message rebuild，避免旧阶段 tool result 污染新阶段 |
| 0.80 | true | true | true | Phase5Orchestrator.run() 的主流程分哪十步？ | 01_项目/旅行Agent/interview/orchestration.md | 找到 selected_skeleton, 用 split_skeleton_to_day_tasks() 拆成 DayTask[], _compile_day_tasks() 注入跨天约束、交通时间、预算和软约束, 构建所有 worker 共享的 shared_prefix, 创建 run-scoped Phase5CandidateStore, 初始化 worker_statuses，通过 parallel_progress SSE 暴露状态, 用 asyncio.Semaphore(max_workers) 并发运行 run_day_worker(), 收集成功/失败结果；失败率超过一半时返回 warning, 对失败天重试一次；对全局 error severity issue 做最多一轮 re-dispatch, 加载最新 artifact candidates，做全局验证，暴露 final_dayplans 给 handoff |
| 0.86 | true | true | true | AgentLoop.run() 的核心循环按 think-act-observe 分为哪几步？ | 01_项目/旅行Agent/interview/agent-architecture-design.md | 根据当前 plan.phase 和 phase3_step 获取可用工具, 调用 run_llm_turn()，流式收集文本和 tool calls, 如果没有 tool calls，尝试 state repair hint；没有修复需求则结束, 如果有 tool calls，先 append assistant tool_calls message, 执行 _execute_tool_batch()，把 tool results append 回消息历史, 执行 detect_phase_transition()，必要时重建 runtime messages 和工具列表, 循环直到完成、取消或达到 max iteration |

