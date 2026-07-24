# Agent 岗位转型作品集 — 跨项目交接文档

> 生成时间：2026-07-18。生成方式：Claude Code session（JD 数据定量分析 + 52 条 JD 精读 + 三项目代码尽调）。
> 本文档是自包含的：接力 session 不依赖原对话即可使用。

## 0. 本文档的用途与接力指令

**背景**：作者是一名准备从其他开发岗位转向「AI Agent 应用开发工程师」的程序员，已有简历（v4.2，曾见于 aidoc 仓库 docs/ 目录，现应移出）。已完成 5 城 JD 市场分析和三个作品集项目的横向审计，结论与行动清单见下文。

**如果你是在以下某个项目里被启动的接力 session，你的任务是**：

1. 先通读本文档，建立跨项目全局视野（你所在的项目只是三件套之一，定位不要越界）。
2. 用本文档第 3 节中对应项目的审计结论作为「假设清单」，在仓库内逐条核实（原审计由外部只读 agent 完成，可能有误读或过时之处，以仓库实际代码为准，发现出入直接修正）。
3. 基于第 4 节行动清单中与本项目相关的条目（P0/P1/P2），产出一份**详细升级方案**，要求：
   - 每个条目落实到具体文件/模块的改动设计，而不是方向性描述；
   - 给出工作量估算（天）和优先级排序；
   - 明确「验收标准」：改完之后，面试官/审阅者能看到什么可验证的证据；
   - 严格遵守第 4 节末尾的「不要做的事」，不扩大范围、不堆新功能。
4. 升级方案要服务于第 5 节的面试叙事——每个改动都应回答「这让哪条叙事更硬」。

---

## 1. JD 市场分析（数据与方法）

**数据源**：boss-jd-cli 工具抓取的 BOSS 直聘数据，位于
`/Users/zhaoxiwei/solo-dev/boss-jd-cli/packages/boss-jd-cli/data/exports/analysis/`，
5 个 JSON（agent应用开发工程师_北京/上海/广州/深圳/杭州，2026-07-16/17 抓取）。
去重后 **1268 条**，其中 **1151 条强相关**（JD 明确提及 agent/智能体）。城市分布：上海 271、广州 252、北京 249、杭州 234、深圳 145。
方法：全量关键词统计 + 按薪资分层抽样 52 条精读。

### 1.1 薪资 / 经验 / 学历

- 月薪（强相关，K）：全国下限中位 20 / 上限中位 35，上限 P75=50、P90=60。北京 25–45 最高，广州 15–25 明显偏低。
- 经验：3-5 年 453 条最多；5-10 年 298；1-3 年 208；不限 122。**≤3 年或不限合计 31%（358 条），上限中位 30K——这是转岗窗口。**
- 学历：本科为主（1000/1151），硕士仅 96。

### 1.2 技术能力出现率（占 1151 条强相关 JD 的百分比）

**Agent 五件套（面试必考区）**：Prompt 工程 62% ｜ 工作流/编排 56% ｜ RAG 53% ｜ Function Call/工具调用 46% ｜ 上下文/记忆管理 40%。
其次：多智能体 37%、知识库 31%、**评测体系 27%**（demo 与产品的分水岭）、微调 27%、MCP 16%。

**框架**：LangChain 52%、LangGraph 27%、LlamaIndex/Dify 各 22%、AutoGen 19%、Coze 12%。高薪岗更多点名 LangGraph、Claude Code/OpenCode 生态、MCP/Skill 体系；低薪岗偏 Dify/Coze 低代码。

**工程底座**：Python 77%（第一语言）、高并发/分布式 25%、Docker/K8s 25%、Java 22%、前端 React/Vue 22%、Go 19%、可观测/监控 31%、延迟优化 18%、安全合规权限 21%、token 成本控制 7.5%、幻觉 9%。

**其他强信号**：「落地」出现于 78% 的 JD；「上线/生产环境」36%；**要求日常使用 AI 编程工具（Cursor/Claude Code 等）并能讲清工作流 23%**；看开源/GitHub 22%；「从 0 到 1」14%；Claude 系模型提及率 25% 已超 GPT 系 22%。

### 1.3 业务领域分布

办公自动化/企业效率 35% ｜ 数据分析/BI 18% ｜ HR/招聘 16% ｜ 智能客服 15% ｜ 代码/研发效能 14% ｜ 电商 11% ｜ 营销 11% ｜ 教育 10% ｜ 硬件/机器人/端侧 10% ｜ 金融 8% ｜ 工业制造 8%。

### 1.4 岗位五类画像（精读归纳）

1. **业务场景 Agent 落地**（最大头）：把已有业务流程 Agent 化，链路高度一致：需求拆解→规划/工具调用/RAG/记忆→对接内部系统 API→上线→建评测→迭代。
2. **Agent 平台/中台**：编排引擎、Agent 运行时、Tool Protocol、多模型路由、实验分桶。
3. **研发效能/Coding Agent**：Code Review Agent、测试自动化、AIOps、Coding Agent 产品（如 Kimi Code：执行循环、错误恢复、仓库级上下文工程、trace 分析）。
4. **端侧/硬件 Agent**（约 10%）：手机/机器人/车机/储能，端云协同，深圳集中。
5. **数据 Agent**：ChatBI、Text2SQL、归因分析。

### 1.5 关键洞察

- **招聘方普遍处于「demo 已验证、生产化在挣扎」阶段**（36% 提上线、31% 提可观测、27% 提评测、18% 提延迟、9% 提幻觉）。招人是招「能把 demo 变成可靠系统的人」——候选人的项目故事应该恰好讲这一段。
- 项目目标口径高度一致：降本增效、「从对话交互走向实际任务执行」、数字员工「可交付、可衡量、可规模化复制」。
- 大部分岗位本质是「资深后端 + LLM 应用层」，明确写「非算法研究员」的不少；10.7% 的 JD 对 AI 只要求兴趣 + 后端功底。
- 新概念筛选器：MCP、Skill 体系、Spec-driven 开发、OpenClaw/Manus 类自主执行框架——跟进速度本身是考察项。

---

## 2. 求职策略结论（先于项目分析成立）

1. 叙事主线 = 「原岗位工程经验 × Agent 实战」复合体，优先投 31% 的转岗友好岗（大厂业务线智能化改造类），不与算法背景硬拼模型层。
2. 讲项目必须自然覆盖五件套词汇：任务规划、工具调用、RAG、记忆、评测。
3. 克服「无真实场景」的通用解法：dogfooding（自己是真实用户）、真实数据、评测集与 badcase 归因、可观测/成本/延迟数字、开源可访问。**面试官质疑的不是没有百万用户，而是你没遇到过真实问题——解法是制造并解决真实问题，留下证据。**
4. 自洽叙事模板：真实痛点 → 现成工具（Coze/Dify）的天花板 → 为什么自研 → 可靠性问题与失败案例 → 评测驱动迭代（有数字）→ 诚实标注边界。

---

## 3. 三项目审计结论（2026-07-18，外部只读 agent 尽调 + git 数据核实）

三个项目均在 GitHub（melonxi 账号）。时间线构成成长弧线：**aidoc（2024-09 起，636 commits，两年长跑）→ travel_agent_pro（2026-03 起，723 commits，3.5 个月）→ DeepReview（2026-07-12 起，5 天 95 commits 冲刺）**。
可讲成：「从给自己的工具加 AI → 吃透 agent runtime → 一周交付业务级 agent」。

### 3.1 DeepReview（`/Users/zhaoxiwei/solo-dev/DeepReview`，github.com/melonxi/DeepReview）

- **定位**：可审计的疑难图文审核 Agent。针对一线分类器难处理的组合违规/语境依赖/对抗混淆，做「取证→语境→政策要件→对抗复核→裁决」五阶段流水线；低置信升级人审，改判回流先例库。形态：FastAPI 服务 + arq Worker + SPA 运营台 + Docker Compose。
- **技术栈**：Python 3.12、Pydantic AI（强类型阶段 Agent）、LiteLLM 模型路由（`agents/model_factory.py`）、Postgres+pgvector、Redis+arq、PaddleOCR、fastembed(bge-small-zh)、Langfuse+OTel、React/Vite。
- **能力覆盖**：编排=代码固定五阶段（`pipeline/run_case.py`；M4/M5 为 provisional 研究线）；工具注册 `agents/tools_registry.py`，**部分工具是 stub（`tools/stubs.py`：作者上下文/热点/部分外链）**；RAG=先例混合检索（`tools/precedents.py`）+ 政策检索（`tools/policy.py`）；多智能体=五角色串行 + 对抗阶段；评测强（`evals/`、回归/校准/portfolio 验收，CI 含 fixture 冒烟）；可观测（`observability.py`，分阶段 token/成本）；Prompt 硬编码于 `agents/prompts.py`。
- **成熟度**：~64 个测试文件（~1 万行）、CI、docker-compose 全家桶、fail-closed 设计、README 口径克制（「诚实边界」章节明确无真实流量/无独立金标）。`USE_LLM=false` 启发式全链路可离线演示；live p50≈160s/案。核心 src ~7.6k 行。
- **亮点**：强类型证据链 + fail-closed；人审闭环（Label Studio→webhook 幂等→先例回流）业内叙事独特；评测/可观测/CI 完整。
- **短板**：多工具仍 stub；无正式准确率背书（项目自承）;主路径是固定 workflow，自主规划弱；live 时延高。

### 3.2 travel_agent_pro（`/Users/zhaoxiwei/solo-dev/travel_agent_pro`，github.com/melonxi/travel_agent_pro）

- **定位**：可靠长程规划 Agent，**真正主题是自研 Agent Runtime**（受控自治、并行 worker、运行中 steering、trace 评测），旅行只是验证域。FastAPI + SSE + React 19 前端。
- **技术栈**：Python 3.12、Pydantic v2、aiosqlite、uv、OpenAI+Anthropic 双 provider 自研抽象（`backend/llm/`）、**无 LangChain/LangGraph**、OTel、fastembed、tiktoken。
- **能力覆盖**（均深）：有界 agent loop（`backend/agent/loop.py`：并行读/串行写工具批、repair notice、phase 切换重建 runtime）；Phase1-4 状态机（`backend/phase/router.py`）；**Phase3 orchestrator + 按天并行 worker + 版本化候选存储（accepted/rejected/superseded，单 writer 提交，失败回滚）**（`backend/agent/phase3/`、`backend/state/plan_writers.py`）；**运行中 steering，只在安全边界（绝不在 tool_call 与 tool_result 之间）排空**（`backend/agent/steering.py`）；三层记忆 profile/working/episodes + 多级召回 + rerank（`backend/memory/`）+ 上下文压缩（`agent/compaction.py`、`context/manager.py`）；~30 个真实 API 工具（航班/住宿/天气/地图/小红书/12306 等，缺 key 降级）；质量五层 harness（Guardrail→Validator→LLM Judge→Feasibility Gate→成本延迟跟踪）。
- **评测与可观测（王牌）**：SQLite 飞行记录仪（`telemetry/trace_recorder.py`，trace_runs/events/artifacts/grades，~20 类事件）；确定性 trace grader（`evals/trace_grader.py`）；40 个 YAML golden cases（数量在 CI 断言）；故障注入 F1–F6 通过、F7 部分；**全量单测 2054 passed**，A0 核心 269 条无 key 可跑（`./scripts/run-a0-core.sh`）；证据文档 `docs/evidence/portfolio-proof.md`。
- **短板**：无真实用户，baseline pass@3=1.00 是 **mock executor 非 live LLM**；CI 只跑 A0 子集（与 2054 叙事不同量级）；**体量过大（后端 ~370 py 文件/~9.6 万行），30 分钟面试讲不完**；多 Agent 协商类经典故事弱（orchestrator-workers 是编排变体，不要过度包装）。

### 3.3 aidoc / UnpressNote（`/Users/zhaoxiwei/solo-dev/ai-note/ai-note/0.2/aidoc`，github.com/melonxi/unpressNote）

- **定位**：本地优先 Electron 笔记应用（Vue3 + TipTap）+ RAG 问答 + **提案式写 Agent**（agent 只提议创建/追加/修改笔记，人确认后落盘）。北极星：本地常驻知识维护 Agent（`docs/roadmap/2026-07-16-agent-native-north-star.md`）。里程碑制开发，M6/M7 进行中、M8 预研。
- **技术栈（注意：README 已过时，仍写 LangChain.js，实际已迁移）**：Vercel AI SDK（`ai` + `@ai-sdk/openai-compatible` + `@ai-sdk/anthropic`，BYOK）；自研工具注册 + `streamText` 多步 loop（maxSteps≈6，`electron/aiGeneration/ipcHandlers.js`、`generationClient.js`）；本地推理 transformers.js：bge-m3 embedding + bge-reranker-base cross-encoder；LanceDB 向量库。
- **能力覆盖**：RAG 最深——结构感知分块（`src/rag/chunking/`）、向量+BM25/FlexSearch+RRF 混合（`hybridRetriever.js`）、启发式+cross-encoder 双层 rerank、standalone/multi-query 改写（`src/rag/query/`）、自适应检索编排（`adaptiveRagController.js`，预算与 fallback）；工具=searchNotes/readNote/keywordSearch + 提案式写三件套；**RAG 评测闭环深**（`scripts/rag-eval-*.js`、`docs/rag/eval/` ~194 项资产、`retrievalMetrics.js`）；现成面试叙事文档 `docs/rag/interview-rag-narrative.md`。记忆弱（会话级）；无多智能体；可观测中等（检索 trace + usage，无成本看板）。
- **成熟度**：71 个测试文件（~1.4 万行）分包可跑；**无 CI、无 Docker**；electron-builder 可打包；遗留 Flask `backend/` 是噪声；docs 体量 ~5 万行与代码相当。
- **短板**：Agent 广度窄（SDK loop + 检索控制器）；工程产品化不足（CI 缺失、README 过时、遗留目录）；「主动照料知识」北极星未落地。
- **独有资产**：两年真实自用历史 + 提案式人审交互 + 全本地推理栈。

### 3.4 组合覆盖矩阵（对照 JD 五件套）

| 能力（JD 出现率） | DeepReview | travel_agent_pro | aidoc |
|---|---|---|---|
| 规划/编排 (56%) | ✅ 固定五阶段 | ✅✅ 自研 loop+状态机+并行编排 | ⚠️ SDK 多步 |
| 工具调用 (46%) | ⚠️ 部分 stub | ✅✅ ~30 真实 API | ✅ 检索+提案式写 |
| RAG (53%) | ✅ 先例库 | ⚠️ 记忆召回 | ✅✅ 全链路+评测 |
| 记忆 (40%) | ⚠️ 案件状态 | ✅✅ 三层+压缩 | ⚠️ 会话级 |
| 评测 (27%) | ✅✅ 回归/校准 | ✅✅✅ golden+trace grader+故障注入 | ✅✅ RAG eval |
| 可观测 (31%) | ✅✅ Langfuse+成本 | ✅✅✅ 飞行记录仪 | ⚠️ 检索 trace |
| 人在回路 | ✅✅✅ 人审→先例回流 | ✅✅ steering/backtrack | ✅✅ 提案式确认 |

**岗位映射**：DeepReview → 业务场景落地岗（最大盘子）；travel → Agent 平台/基建岗；aidoc → RAG/知识库/端侧岗。boss-jd-cli 作为第四个「数据驱动求职」彩蛋项目。

**全组合共同缺口**：① 三项目零 MCP（JD 16%，高薪岗集中）；② 全自研、无主流框架对照物（LangChain 52%/LangGraph 27%，必被问）；③ 无真实用户（已有诚实边界声明，需统一口径+补 dogfooding 数字）。

---

## 4. 行动清单（总结论：功能已「超配」，缺的是补齐三个小缺口 + 证据与叙事工程）

### P0 — 修形象漏洞，不写新功能（合计 1–2 天）

1. **aidoc 仓库卫生**（半天，性价比最高）：重写 README 首屏对齐真实栈（Vercel AI SDK + 自研 loop + LanceDB + bge-m3 + 提案式 Agent，删除 LangChain 陈旧表述）；清理或注明遗留 `backend/`；把简历 HTML 移出仓库目录（未被 git 跟踪但演示会露出）；补最小 CI（lint + rag 测试子集）——三项目中唯一没 CI 的。
2. **作品集能力矩阵总入口**（半天）：一页 markdown（GitHub profile README 或置顶 gist），行=五件套+评测+可观测+人审，列=三项目，格=直链具体文件。开头写明「基于 1151 条 Agent 岗 JD 的统计分析规划本作品集」，boss-jd-cli 作为数据管道登场。
3. **每项目一页 interview one-pager**：痛点→架构选择→一个失败案例及修复→评测数字→诚实边界。travel 以 `docs/evidence/portfolio-proof.md` 为底，另两个补齐同规格。

### P1 — 高杠杆功能补齐（每项 2–5 天，按目标岗位挑 1–2 个）

4. **aidoc 加 MCP Server**（首推）：暴露 searchNotes/proposeCreateNote 等为 MCP 工具，使 Claude Code 等客户端可调用笔记库。补 JD 关键词 + 证明协议跟进 + aidoc 升级为「agent 生态工具提供方」。
5. **LangGraph 对照物**：在 travel 或 DeepReview 加 `examples/langgraph-port/`，复刻一个阶段 + 映射文档（单 writer 约束、steering 安全边界在框架里如何表达、为何主实现自研）。把「没用框架」从疑点变成技术判断展示。
6. **DeepReview 做实 1–2 个 stub 工具**（如外链内容解析），其余保持诚实标注。

### P2 — 证据积累（持续，零开发量）

7. **dogfooding 数字化**：aidoc 统计「X 条笔记 / Y 次检索 / **agent 提案接受率 Z%**」写进 README（提案接受率是人审闭环质量的稀缺指标）；travel 真实规划一次出行，保留完整 live trace 与成本记录（弥补 mock-only baseline）。
8. **3 分钟离线 demo 路径**：利用两项目的 fixture/无 key 模式，各录兜底视频/GIF。

### 明确不要做的事

- 不再开新项目；travel 不再加功能（已 9.6 万行，最大风险是讲不完）。
- 不补 K8s/微服务/高并发这类讲不出真实流量支撑的东西。
- 不把 travel 的 orchestrator-workers 包装成「多智能体协商框架」——照实讲「单 writer + 版本化候选如何避免并行丢更新」更硬。

---

## 5. 面试叙事与防御口径

**成长弧线**：两年 aidoc（真实自用）→ 3.5 个月 travel（runtime 深潜）→ 5 天 DeepReview（业务级快速交付）。

**防御一：「DeepReview 5 天 95 commits，是 AI 写的吧？」** 转守为攻：23% 的 JD 要求深度使用 AI 编程工具并讲清工作流（高德 JD 点名 Spec-driven）。答：「是的，我用 Claude Code/Cursor 以 spec 驱动高强度开发，这正是 5 天交付可审计业务闭环的原因；两年手写的 aidoc 与它对比，就是我 AI 协作能力的证明。」建议把开发用的 spec/关键 prompt 留档入库作为工作流证据。

**防御二：「没有真实用户，怎么证明可靠性？」** 统一口径：「用工程手段替代流量验证：确定性 trace 评分、40 golden cases、故障注入、2054 单测；aidoc 有本人两年真实使用与提案接受率。真实流量下的分布偏移正是我入职后最想补的课。」三项目 README 的诚实边界声明务必保持。

---

## 6. 各项目接力 session 的具体任务

### 若在 DeepReview 中接力
- 核实：stub 工具完整清单（`tools/stubs.py`）及各自实现成本；五阶段各自的 prompt 与 output_type 设计；评测口径（哪些数字可外讲）。
- 产出升级方案：① 选定 1–2 个 stub → 真实现的技术设计；② LangGraph 对照物范围界定（若选在本仓库做）；③ one-pager（含 160s p50 的分层分流解释话术）；④ spec/prompt 工作流证据归档方式。

### 若在 travel_agent_pro 中接力
- 核实：live baseline 现状与补一轮真实 LLM 基线的成本；CI 与全量测试的差距表述；10 分钟讲解路径是否已有对应文档（`docs/agent/START_HERE.md` 体系）。
- 产出升级方案：① 10 分钟面试讲解脚本 + 3 分钟 demo 剧本（fixture 模式）；② 一次真实出行的 live trace 采集计划；③ one-pager 精修（以 `docs/evidence/` 为底）；④（可选）LangGraph 对照物若落在本仓库的最小切口。**明确禁止新增运行时功能。**
- 注意历史提交中有 craft-paper UI 打磨线，确认 UI 演示路径稳定即可，勿再投入。

### 若在 aidoc/UnpressNote 中接力
- 核实：README 与实际栈的全部出入点；遗留 `backend/` 与 `src/store/syncStore.js` 的处置成本；测试分包哪些可进最小 CI；usage/提案埋点现状（能否直接统计提案接受率）。
- 产出升级方案：① README 重写稿；② 最小 CI 配置；③ **MCP Server 设计**（工具清单、传输方式、Electron 主进程集成点、安全边界——这是 P1 首推项）；④ dogfooding 指标的埋点与统计方案；⑤ 简历文件迁出与仓库对外形象检查清单。
