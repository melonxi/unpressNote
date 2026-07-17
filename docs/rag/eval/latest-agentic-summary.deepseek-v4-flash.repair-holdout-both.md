# RAG Agentic Eval

> Generated on 2026-07-17T11:36:16.972Z.
> Fixture: 16 questions.

## Headline

| mode | positive n | positive hit | positive tool | negative n | negative tool | p50/p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| agentic | 16 | 81.3% | 100.0% | 0 | n/a | 15896 / 46100 |
| forced-rag | 0 | n/a | n/a | 0 | n/a | n/a / n/a |

## Router / abstention gates

| mode | scored | search decision | note answer | abstention |
| --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a |

## Answer quality gates

| mode | scored | deterministic pass | assertion coverage | citation support |
| --- | --- | --- | --- | --- |
| agentic | 16 | 31.3% | 0.34375 | 81.3% |
| forced-rag | 0 | n/a | n/a | n/a |

## LLM judge gates

| mode | scored | judge pass | correctness | faithfulness | citation support |
| --- | --- | --- | --- | --- | --- |
| agentic | 0 | n/a | n/a | n/a | n/a |
| forced-rag | 0 | n/a | n/a | n/a | n/a |

_No LLM judge data for this run. Set `AIDOC_AGENTIC_JUDGE_MODE=both` and provide judge profile env vars to enable LLM judging._


## Holdout gates

| mode | search decision | deterministic pass | assertion coverage |
| --- | --- | --- | --- |
| agentic | n/a | 31.3% | 0.34375 |
| forced-rag | n/a | n/a | n/a |

## Model token usage

| mode | scored | complete | prompt avg/p95 | completion avg/p95 | total avg/p95 |
| --- | --- | --- | --- | --- | --- |
| agentic | 16 | yes | 32783.3125 / 41509 | 1305 / 4064 | 34088.3125 / 43242 |
| forced-rag | 0 | n/a | n/a / n/a | n/a / n/a | n/a / n/a |

## Top failures

- obbase-001 (agentic): missing assertions: Think：before_llm_call hook 先 flush pending system notes、做 compaction、注入 reflection，然后 LLM 以 streaming 方式输出文本和 tool calls, Act：如果有 tool calls，loop 先把 assistant tool_calls message 写入 runtime messages，再执行工具；读工具可并行，写工具顺序执行, Observe：工具结果以 Role.TOOL 追加回消息历史，触发 validator、soft judge、state update、trace/stats，再把 tool result 通过 SSE 发给前端, Transition：写状态工具成功后统一检测 phase / Phase 3 step 是否变化；变化时先 flush 历史，再重建短 runtime context
- obbase-002 (agentic): missing assertions: authority layering, runtime view, append-only history, phase boundary, token budget, cache-aware context
- obbase-003 (agentic): missing assertions: 给模型看的部分：name、description、parameters, 给运行时看的部分：phases、side_effect、human_label 和 _fn; citation support failed
- obbase-004 (agentic): missing assertions: 记忆整合（asyncio.create_task）：后台异步执行，不阻塞当前消息处理, 工具调用（tools.execute）：串行执行，每个工具结果都追加到消息历史后再进行下一次 LLM 调用, 进度推送（publish_outbound 进度消息）：在工具执行前发给用户，实现实时反馈; citation support failed
- obbase-006 (agentic): missing assertions: MEMORY.md：Markdown 自由格式，LLM 每次覆盖重写，始终是全量最新状态, HISTORY.md：段落日志，只追加，永久保留所有历史; citation support failed
- obbase-007 (agentic): missing assertions: workspace 技能优先级最高，同名时覆盖内置, builtin 技能只在 workspace 没有同名技能时生效
- obbase-008 (agentic): missing assertions: 子 Agent 只能使用 read_file、write_file、edit_file、list_dir、exec、web_search、web_fetch, message 和 spawn_agent 是主 Agent 工具，子 Agent 没有这两个工具
- obbase-009 (agentic): missing assertions: ReAct 把 Thought、Action、Observation 交织在循环中，直到 LLM 不再生成 tool_calls, Plan-and-Execute 先由 LLM 生成完整步骤列表，再由 Executor 逐步执行，并可在每步后 Re-plan
- obbase-012 (agentic): missing assertions: SystemMessage、HumanMessage、AIMessage
- obbase-014 (agentic): missing assertions: 常驻层：身份定义、项目约定、绝对禁止项, 按需加载：Skills 和领域知识, 运行时注入：当前时间、渠道 ID、用户偏好, 记忆层：跨会话经验写入 MEMORY.md, 系统层：Hooks 或代码规则处理确定性逻辑

## Top LLM judge failures

_No LLM judge failures._
