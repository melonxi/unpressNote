# UnpressNote / aidoc 作品集升级方案

> 核验日期：2026-07-18。范围只覆盖作品集形象、最小 CI、MCP、dogfooding 证据和演示路径；不继续扩 Agent 功能。

## 1. 结论

先做 P0，再做 MCP。当前项目不缺功能，缺的是“仓库首页能说清、证据能复跑、边界不虚报”。

| 顺序 | 工作包 | 优先级 | 估算 | 完成后能看到的证据 |
|---|---|---:|---:|---|
| 1 | README、包元数据、安全默认值、简历文件、遗留 Flask 清理 | P0 | 1 天 | 首页与真实实现一致；仓库无私人简历、全权限放行和失效同步按钮 |
| 2 | 最小 CI | P0 | 0.5 天 | PR 上显示 core lint、当前 626 条离线测试和 Vite build 通过 |
| 3 | interview one-pager | P0 | 0.25 天 | 10 分钟内可讲完痛点、选择、失败、数字、边界 |
| 4 | 本地 MCP Server：检索、阅读、提案创建 | P1 | 3.5–4 天 | Claude Code 能查笔记并向 App 投递待确认提案，不能直接写盘 |
| 5 | dogfooding 指标与匿名快照 | P1 | 0.75 天 | 可复算提案接受率、检索次数、token 与延迟，不含笔记正文 |
| 6 | 3 分钟 demo 与证据截图 | P2 | 0.5 天 | 即使现场网络或 API key 失败，也有视频/GIF 和固定讲解路径 |

总量约 **6.5–7 天**。P0 可在 1.75 天内完成并先对外发布；MCP 独立一个 PR。

## 2. 仓库核验结果

| 交接假设 | 核验结论 | 代码证据 | 对方案的影响 |
|---|---|---|---|
| README 已过时 | 属实，而且不止 LangChain | `README.md` 仍写 LangChain.js、Ollama、Azure、插件系统；实际生成层是 `ai`、`@ai-sdk/openai-compatible`、`@ai-sdk/anthropic` | README 必须整页重写，不能局部替词 |
| 生成模型支持 OpenAI/Anthropic | 属实 | `electron/aiGeneration/profileAdapters.js` 只接受 OpenAI-compatible 与 Anthropic；测试明确拒绝 Azure/Ollama 生成 profile | README 不再宣称 Azure/Ollama 生成；Ollama 只作为旧 embedding 配置迁移背景 |
| 本地推理是 bge-m3 + bge-reranker | 属实 | `electron/inference/modelManifest.js` 锁定模型 revision、sha256 与维度；`inferenceWorker.js` 只读本地模型 | 这是首页主卖点之一，但要说明生成仍取决于 BYOK endpoint |
| Flask `backend/` 是遗留噪声 | 基本属实，但仍有 UI 入口 | `SidebarToolBar.vue` 的“同步笔记”仍调用 `syncStore.js`；该 store 读取不存在的 `noteStore.notes/tags/addNote/updateNote`，路径已不可用 | 不能只删目录；要连 UI、store export、axios 依赖一起删除 |
| 简历 HTML 未跟踪 | **不属实** | `docs/xxx简历_Agent应用开发工程师_v4.2.html` 自 2026-07-16 起已被 Git 跟踪 | 需先在仓库外备份，再 `git rm`，并加定向 ignore |
| Electron 默认安全边界可对外讲 | 已修复 | 权限默认拒绝；删除证书与站点隔离豁免；远程 webview 禁用 Node、启用 context isolation/sandbox | P0 已补安全回归测试 |
| 无 CI | 已修复 | `.github/workflows/ci.yml` 执行 core lint、离线测试和 build | 远端状态需推送后确认 |
| 可直接统计提案接受率 | 部分属实 | `docChatStore.js` 已把 `pending/accepted/rejected` 随消息持久化到 Dexie | 历史数据可算累计接受率；新增时间窗统计需补 `proposedAt/resolvedAt` |
| usage 已有 | 只通了一半 | `ipcClient.js` 返回 `usageInfo`，`docChatStore.js` 解构后未写入 assistant message | 只需补持久化与汇总，不建复杂 telemetry 系统 |
| 测试可进 CI | 属实 | 本机 Node 22 下四组命令全部离线通过 | 直接组成首版 CI，不跑 live LLM 与模型下载 |

本次实测：

- `npm run test:rag`：69/69；
- `npm run test:ai-generation`：129/129；
- `npm run test:rag-retrieval`：335/335；
- `npm run test:embedding`：49/49；
- `npm run test:security`：5/5；
- `npm run test:mcp`：33/33；
- `npm run test:metrics`：6/6；
- 合计 626 条，全部通过；`npm run build` 通过；
- 仓库共 82 个 `*.test.js` 文件，当前七组 CI 切口没有覆盖全部 UI 组件测试，但覆盖了作品集主叙事的 RAG、工具调用、提案协议、本地推理、MCP、指标口径和权限默认值。

额外发现：`.git` pack 约 134.78 MiB，历史中残留约 90/95 MiB 的旧 ONNX 权重和约 50 MiB 的 embedding cache。当前工作树已忽略这些文件，但普通删除不会缩小历史。**本轮不做历史重写**：它会改写 636 个提交并要求 force-push，风险高于作品集收益。如果 GitHub clone 已明显影响访问，再独立使用 `git filter-repo` 清理，并先做远端备份、列出精确 blob/path、通知所有使用者重新 clone；验收目标是 fresh clone 的 pack 小于 30 MiB。

## 3. P0：对外形象和仓库卫生

### 3.1 README 重写

根 [`README.md`](../../README.md) 按本节口径重写；CI、MCP、dogfooding 数字只能在对应功能落地后再补。

具体修改：

| 文件 | 改动 |
|---|---|
| `README.md` | 改为“本地优先知识库 + 可审提案式写 Agent”；写真实架构、快速开始、评测数字和边界；删除 LangChain、Azure、Ollama 生成、插件系统、知识图谱等失实表述 |
| `package.json` | `description` 改为真实定位；`author.name` 改为 `melonxi`；`appId` 改为 `com.melonxi.unpressnote`；补 `repository`、`homepage`、`engines.node >=20`；删除无占位意义的邮箱 |
| `LICENSE` | 增加 MIT License，署名 `melonxi`；如果作者不希望 MIT 开源，则删 README 的许可证声明，不留死链 |

README 只公开可防守的数字：

- 72 题 fixture 中 55 题计分；vector → hybrid 的 Hit@5 为 0.91 → 1.00，MRR 为 0.77 → 0.91；cross-encoder MRR 0.95；
- 这些数字标注为离线 fixture，不写成真实用户准确率；
- 真实 120 篇笔记 pipeline 报告可作为补充证据，但当前工作区报告仍在修改中，提交前必须冻结版本再引用；
- `readNote/keywordSearchNotes` 的独立 holdout 没有实际触发工具，因此继续标注“实验性、默认关闭”，不能写成已验证增益。

验收：

1. `rg -n "LangChain|Azure OpenAI|Ollama 本地模型|插件系统|知识图谱" README.md` 无失实现状描述；
2. README 中每个架构关键词都能直链到实现或评测文件；
3. clone URL、license、Node 版本和启动命令都可实际使用；
4. 面试官看首屏 30 秒能回答：做什么、为什么自研、最硬技术点、边界是什么。

叙事加固：**“两年真实自用的本地知识工具，后来演化为可审写 Agent”**，避免被看成临时拼出的 RAG demo。

### 3.2 收紧 Electron 安全默认值

当前 `electron/main.js` 有两段不能带到公开作品集里的代码：

- `session.setPermissionRequestHandler(... callback(true))` 无条件授予 renderer/webview 请求的权限；
- `app.on('certificate-error', ... callback(true))` 无条件接受无效 TLS 证书；
- `onBeforeSendHeaders` 只是原样返回 header，没有安全价值。

处理：删除全局证书豁免和无效 header hook；权限 handler 改成默认拒绝，只为经过确认的必要能力建立显式 allowlist。保留 `contextIsolation: true`、`nodeIntegration: false`、`webSecurity: true`。`webviewTag` 是现有内置浏览器需要的能力，本轮不移除，但要验证外部页面不能获取文件系统、MCP token 或 preload IPC。

验收：

1. 无效证书页面被 Electron 默认拒绝；
2. 任意网页申请摄像头、麦克风、通知等权限默认失败；
3. 笔记编辑、导入、网页剪藏和 RAG 主路径回归通过；
4. MCP token 只通过设置页的显式“复制配置”动作出现在 renderer，不注入普通 webview。

叙事加固：**“本地优先不是数据放在本地就结束，还要守住 renderer、webview、IPC 和外部 Agent 的边界。”**

### 3.3 删除遗留 Flask 同步线

处理方式选择“删除”，不保留半死不活的 legacy 目录。Git 历史已经保留实现，无需再新增归档文档。

| 文件 | 改动 |
|---|---|
| `backend/**` | 整目录删除 |
| `src/store/syncStore.js` | 删除 |
| `src/store/index.js` | 删除 `useSyncStore` export |
| `src/components/SidebarSubcomponents/SidebarToolBar.vue` | 删除“同步笔记”按钮、`UploadOne`、`useSyncStore`、`syncNotes` |
| `package.json` / `package-lock.json` | 删除仅被 `syncStore` 使用的 `axios` |

验收：

1. `rg -n "useSyncStore|localhost:5000/api|syncWithBackend" src electron` 无结果；
2. 侧栏不再展示一个必然失败的同步入口；
3. 当前 626 条测试与 build 全绿；
4. 不顺手清理 Pinecone/Chroma 等其他依赖，避免把 P0 变成依赖大扫除。

叙事加固：**“本地优先是当前明确架构，不是 Flask 云同步没做完后的说辞。”**

### 3.4 移出简历

1. 先复制到仓库外的求职资料目录，核对文件可打开；
2. `git rm docs/xxx简历_Agent应用开发工程师_v4.2.html`；
3. `.gitignore` 增加定向规则：`docs/*简历*.html`、`docs/resume*.html`，不屏蔽一般 HTML 文档；
4. Git 历史里已经出现过该文件；如果内容含电话、邮箱等敏感信息，应另开一次历史清理任务。普通 `git rm` 只避免继续暴露，不会抹掉历史。

验收：`git ls-files | rg '简历|resume'` 无结果，GitHub 默认分支也不可直接浏览该文件。

### 3.5 最小 CI

新增文件与脚本：

| 文件 | 设计 |
|---|---|
| `eslint.config.js` | ESLint 9 flat config；首版只覆盖 `electron/aiGeneration/**`、`electron/embedding/**`、`electron/rag/**`、`src/rag/**`、`src/services/aiGeneration/**`；区分 CJS/ESM 与 Node/browser globals |
| `package.json` | 增加 `lint:core`、`test:ci`；devDependencies 增加 `eslint`、`@eslint/js`、`globals` |
| `.github/workflows/ci.yml` | Ubuntu + Node 22 + npm cache；`npm ci`、`lint:core`、`test:ci`、`build`；PR/push 到 main 触发，超时 15 分钟，同分支旧任务自动取消 |

`test:ci` 固定串行执行现有七组测试。CI 设置 `ELECTRON_SKIP_BINARY_DOWNLOAD=1`，不下载 Electron 运行包，不下载约 883 MB 的 embedding/rerank 模型，不读取任何 API key。

首版不声称“全仓 lint”：Vue SFC 与遗留 UI 代码不在 `lint:core` 范围内。后续扩大范围必须独立处理，不能让 P0 卡在历史格式债上。

验收：

1. 干净 clone 上 `npm ci && npm run lint:core && npm run test:ci && npm run build` 通过；
2. CI 日志明确显示 626 tests passed；
3. 任一测试失败时 job 非零退出；
4. README 徽章只在 workflow 真正跑通后添加。

叙事加固：**“RAG 不是一堆实验脚本，而是有可重复质量门禁的产品主路径。”**

### 3.6 Interview one-pager

采用 [`interview-one-pager.md`](./interview-one-pager.md)。P0 后只需更新截图和 dogfooding 数字，不再扩成长文。

验收：页面控制在两屏内，讲解 8–10 分钟；必须包含一个正向改进和一个失败实验，且所有数字都注明数据集边界。

## 4. P1：MCP Server

### 4.1 产品边界

首版只提供 3 个工具：

| 工具 | 输入 | 输出/副作用 | 限制 |
|---|---|---|---|
| `search_notes` | `query: string`；`limit?: 1..10`；`noteId?: string` | 返回片段、noteId、标题、chunkId、分数和检索 trace | 只查已进入本地 LanceDB 索引的笔记；不调用云 LLM |
| `read_note` | `noteId: string`；`cursor?: string`；`maxChars?: 1000..6000` | 分页返回目录、证据和 nextCursor | 单次最多 6000 字；不提供全库枚举 |
| `propose_create_note` | `title <= 100`；`content <= 20000`；`reason <= 300` | 向 UnpressNote 投递 `pending` 提案，返回 proposalId | **不创建笔记**；必须在 App 内确认 |

首版明确不做：直接 `create/update/delete`、列出全部笔记、MCP Resources、append/edit 提案、远程公网部署。append/edit 等已有 App 能力，等 MCP 的创建提案链路稳定后再决定是否暴露；不把它们塞进同一 PR。

### 4.2 传输选择

采用 **Electron 主进程内嵌的 Streamable HTTP**，只监听 `127.0.0.1`。不采用 stdio：stdio 进程由客户端单独拉起，拿不到正在运行的 Electron renderer Dexie 和主进程中的 LanceDB/inference 单例，最终仍要再造一层私有 IPC。

当前实现版本锁定稳定的 `@modelcontextprotocol/sdk@1.29.x`，不使用当前仍为 beta 的 2.0 拆包。官方 SDK 将 Streamable HTTP 用于 HTTP 服务、stdio 用于本地子进程；Claude Code 同时支持 HTTP Bearer header，旧 SSE 已弃用：

- [MCP TypeScript SDK server guide](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/server.md)
- [Claude Code MCP 配置](https://code.claude.com/docs/en/mcp)

```mermaid
flowchart LR
    C["Claude Code / MCP client"] -->|"HTTP + Bearer, 127.0.0.1"| M["Electron main MCP server"]
    M --> R["LanceDB retrieval service"]
    M -->|"proposal IPC + ack"| P["Renderer proposal inbox"]
    P -->|"user accepts"| N["shared note proposal executor"]
    N --> D["Dexie NotesDB"]
    M -.->|"never exposes"| K["BYOK API keys"]
```

### 4.3 文件级设计

| 文件 | 改动设计 |
|---|---|
| `electron/mcp/server.js` | 创建 `McpServer` 和 Streamable HTTP transport；注册 3 个工具；生命周期由 Electron 管理 |
| `electron/mcp/security.js` | 只允许 loopback bind；校验 `Host`；拒绝未知 `Origin`；Bearer token 常量时间比较；请求体与频率限制 |
| `electron/mcp/configStore.js` | 保存 enabled/port；token 用 Electron `safeStorage` 加密落盘；提供 rotate/revoke，不把明文写进仓库或日志 |
| `electron/mcp/proposalBridge.js` | 为 MCP 提案生成 UUID；发往 renderer；等待持久化 ack 后才向客户端返回 queued；超时则 fail closed |
| `electron/mcp/tools/searchNotes.js` | MCP schema 与 retrieval service 的薄适配，不复制 RAG 算法 |
| `electron/mcp/tools/readNote.js` | 复用 `readNote.js` 的 normalize/pagination 纯函数；限制输出大小 |
| `electron/mcp/tools/proposeCreateNote.js` | 复用现有 `normalizeProposalArgs`；只 enqueue，不调用 noteStore |
| `electron/knowledge/noteRetrievalService.js` | 从 `RagVector`/现有 tool 中提取框架无关的 `search`/`read` 应用服务；Vercel AI tool 与 MCP 共用 |
| `electron/main.js` | App ready 后按设置启动 MCP；传入 `ragVector`、窗口 getter；`will-quit` 时关闭 server/session |
| `electron/preload.js` | 只暴露 `mcp.getStatus/enable/disable/rotateToken/onProposal/ackProposal` 的最小 IPC 面 |
| `src/services/noteProposals/executeNoteProposal.js` | 抽出 create/append/edit 的真实执行逻辑，供聊天提案与 MCP inbox 复用；仍由 renderer 中的用户动作触发 |
| `src/store/docChatStore.js` | 改为调用共享 executor；原聊天行为保持不变 |
| `src/store/agentProposalStore.js` | Dexie 持久化 MCP pending/accepted/rejected；启动时恢复；接受/拒绝后记录时间 |
| `src/components/AiAreaSubcomponents/AgentProposalInbox.vue` | 全局提案入口、badge、预览、接受/拒绝；没有打开聊天也能处理 MCP 提案 |
| `src/components/SettingsComponents/McpSettings.vue` | 默认关闭、端口、连接状态、复制 Claude Code 配置、rotate token、边界说明 |
| `package.json` / lock | 增加稳定 MCP SDK；打包确认 server 文件与生产依赖进入 Electron artifact |

### 4.4 安全边界

1. **默认关闭**；用户在设置里明确开启后才监听端口；
2. 只 bind `127.0.0.1`，不监听 `0.0.0.0`/局域网；
3. 固定本机端口默认 `19421`，冲突时明确报错，不静默切换导致客户端连错；
4. 所有请求必须带随机 256-bit Bearer token；设置页支持一键吊销重发；
5. 校验 Host，阻断 DNS rebinding；不开放 `*` CORS；
6. MCP 层永远不返回用户配置的模型 API key，也不替 MCP 客户端调用生成模型；
7. 检索只读；唯一写能力叫 `propose_create_note`，服务端没有绕过确认的 write tool；
8. proposal 内容、标题、noteId 不写入日志；审计只记 tool、时间、状态、耗时和字符数；
9. 端口关闭、token 旋转或 App 退出时，立刻关闭现有 transport/session；
10. 索引未初始化、窗口未 ready、renderer 未 ack 时全部 fail closed。

### 4.5 测试与验收

新增测试：

- `electron/mcp/security.test.js`：无 token 401、错误 token 401、错误 Host/Origin 403、loopback 正常；
- `electron/mcp/server.test.js`：list tools；用 fake retrieval 调 `search_notes/read_note`；输出 cap 生效；
- `electron/mcp/proposalBridge.test.js`：ack 成功、超时、窗口销毁、重复 proposalId；
- `src/services/noteProposals/executeNoteProposal.test.js`：现有 create/append/edit 回归；
- `src/store/agentProposalStore.test.js`：pending 持久化、接受/拒绝幂等、重启恢复；
- `scripts/mcp-smoke.js`：随机空闲端口启动 server，真实 MCP client 完成 initialize/list/call。

人工验收：

1. 设置页开启 MCP，Claude Code `/mcp` 显示 3 个工具；
2. `search_notes` 返回真实本地笔记证据与 trace；
3. 调 `propose_create_note` 后 NotesDB 数量不变，App inbox 出现待确认卡；
4. 用户点击接受后笔记才创建；点击拒绝永不落盘；
5. 关闭 MCP 或旋转 token 后旧连接立即失效；
6. 无 API key 时 search/read/propose 仍能运行；
7. 打包后的 App 重复同样验收，不只验证 dev 模式。

叙事加固：**“我不只会在应用内部注册 tools，还能把本地知识能力以标准协议安全地提供给外部 Agent；写入仍保持 human-in-the-loop。”**

## 5. P1：dogfooding 指标

### 5.1 不另建重型埋点系统

继续复用 `DocChatDB` 的消息与 proposals。新增字段：

```text
proposal: proposedAt, resolvedAt, proposalStatus, source, acceptAttempts, lastErrorCode
assistant message: completedAt, usageInfo, provider, model
tool call: startedAt, endedAt（已存在）, status, errorCode
```

历史提案没有时间戳，只参与“累计全部”统计，不参与 7/30/90 天窗口。不能用聊天 `updated_at` 冒充提案时间。

### 5.2 文件级设计

| 文件 | 改动 |
|---|---|
| `src/store/docChatStore.js` | 生成提案时写 `proposedAt/source`；接受/拒绝写 `resolvedAt`；把已有 `usageInfo` 落到 assistant message；接受失败增加 attempt/error，不误记 accepted |
| `src/metrics/proposalMetrics.js` | 纯函数聚合，独立测试；按 action/source/time window 分组 |
| `src/metrics/proposalMetrics.test.js` | pending 不进接受率分母；重复接受不重复计数；无时间戳历史数据只进 all-time |
| `src/components/SettingsComponents/DogfoodingMetrics.vue` | 显示笔记数、Agent turns、search/read 调用数、resolved 接受率、pending 数、p50/p95 检索耗时、token；支持复制匿名 JSON |
| `docs/portfolio/evidence/dogfooding-YYYY-MM-DD.json` | 作者人工审阅后提交的匿名快照；不含正文、标题、query、noteId、API key |

口径固定：

```text
resolved_acceptance_rate = accepted / (accepted + rejected)
pending_rate             = pending / total_proposals
execution_success_rate   = accepted / accept_attempts
```

按 create/append/edit/MCP source 分开，同时给样本量；样本量小于 20 时只报 `n` 和原始计数，不用百分比制造精确感。

验收：

1. 给定固定 fixture，聚合结果可复算；
2. 导出 JSON 不包含任何正文、标题、query、noteId 或密钥；
3. README 里的 X/Y/Z 只从已提交快照抄，不手填；
4. 提案接受失败不会被算成 accepted；
5. 能回答面试官：“统计窗口、分母、pending 怎么算、历史数据为什么不进时间窗”。

叙事加固：**“两年 dogfooding 不是一句口号，而是有人审闭环质量指标。”**

## 6. P2：3 分钟演示

### 剧本

| 时间 | 操作 | 证明什么 |
|---:|---|---|
| 0:00–0:25 | 打开本地笔记库与 Agent 模式，展示索引状态 | 真实桌面产品、本地数据，不是 API demo |
| 0:25–1:10 | 问一个含精确配置词、跨 chunk 的问题；展开 search trace 和 citation | hybrid、rerank、上下文扩展、可核验证据 |
| 1:10–1:55 | 让 Agent 把结论保存为新笔记；展示提案卡，先证明 NotesDB 未写，再点击接受 | 工具调用 + human-in-the-loop + fail-closed |
| 1:55–2:35 | 在 Claude Code 调 MCP `search_notes` 和 `propose_create_note`，回 App 接受 | 标准协议、外部 Agent 生态、同一安全写入边界 |
| 2:35–3:00 | 展示 CI 和 dogfooding snapshot，再主动说边界 | 评测、工程化、诚实边界 |

交付：`docs/portfolio/demo-script.md`、一段 1080p 视频、README 中 20–30 秒 GIF。视频用固定本地 fixture 和已下载模型；生成步骤可预录，现场失败时直接播放。

## 7. 面试叙事映射

| 改动 | 加固的回答 |
|---|---|
| README + one-pager | “为什么做、为什么不是 LangChain demo、两年演化出了什么” |
| 删除 Flask/失效同步 | “本地优先是架构选择，不是烂尾借口” |
| CI | “怎么防回归，哪些证据是确定性的” |
| MCP | “怎么跟进协议生态、怎么把内部 tool 变成外部能力、如何做权限边界” |
| 提案指标 | “human-in-the-loop 到底有没有被用户接受” |
| 失败 holdout | “评测发现新工具没被模型调用时，为什么选择默认关闭而不是硬吹功能” |
| 3 分钟 demo | “没有真实外部流量时，如何给出可复验的产品证据” |

统一话术：

> 我先做的是一个自己长期使用的本地笔记工具。RAG 从 vector-only 迭代到结构分块、hybrid、rerank、query rewrite 和 trace 评测；Agent 写入始终只生成提案，由用户确认后落到 TipTap/Dexie。MCP 让 Claude Code 等外部 Agent 能复用这套本地知识能力，但仍拿不到 API key，也不能绕过确认直接写笔记。项目没有外部生产流量，所以我只公开 fixture、真实语料离线评测和 dogfooding 数据，不把它们冒充线上准确率。

## 8. 明确停止线

本轮不做：

- M8 主动维护 Agent；
- 多智能体、长期记忆、LangGraph 对照物；
- Docker/K8s/微服务/高并发；
- 全库默认索引、云同步、多人协作；
- MCP 公网服务、OAuth、完整 CRUD；
- 全仓依赖大扫除和 Vue 全量 lint；
- 为了好看重写现有 RAG 主链路。

这些都不能比“README 可信、CI 可复跑、MCP 安全、指标可复算”更快提升作品集说服力。

## 9. 建议提交顺序

1. `chore(portfolio): align README and remove legacy sync`
2. `fix(security): restore Electron deny-by-default permissions`
3. `ci: add offline core quality gate`
4. `docs(portfolio): add interview one-pager`
5. `feat(mcp): expose local retrieval and proposal tools`
6. `feat(metrics): export anonymized dogfooding snapshot`
7. `docs(demo): add three-minute walkthrough`

每个提交都单独可回退。不要把当前未提交的 RAG 工作区改动混进这些提交。
