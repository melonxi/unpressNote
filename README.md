# UnpressNote

本地优先的 AI 笔记应用：用 Electron + Vue 3 + TipTap 管理富文本笔记，用本地 embedding/rerank 与 LanceDB 做可评测 RAG；Agent 可以检索并提议创建、追加或修改笔记，但只有用户确认后才会写入。

这个项目始于 2024 年，来自我自己的长期笔记与知识检索需求。重点不是再做一个聊天框，而是解决两件事：

1. 中文个人知识库怎样兼顾语义召回、精确术语和跨段上下文；
2. Agent 怎样真正作用于笔记，同时不绕过用户直接改数据。

## 核心能力

- 本地富文本知识库：Electron、Vue 3、TipTap 3、Dexie；
- 本地 RAG：结构感知分块、LanceDB、bge-m3 embedding、BM25、RRF、cross-encoder rerank、上下文扩展；
- Agentic RAG：Vercel AI SDK 多步 tool loop，支持 OpenAI-compatible 与 Anthropic BYOK endpoint；
- 可审写入：`proposeCreateNote`、`proposeAppendToNote`、`proposeEditNote` 只生成结构化提案，用户预览后才落盘；编辑定位失败或多处命中时拒绝执行；
- 本地 MCP：默认关闭的 Streamable HTTP server，把 `search_notes`、`read_note`、`propose_create_note` 提供给外部 Agent；只监听 loopback，Bearer token 由系统凭据加密；
- 证据链：回答携带 citation，界面可展开检索 trace、各阶段耗时和证据；
- 评测：retrieval fixture、真实语料 pipeline、agentic answer/citation judge、badcase 与 holdout 报告。

## 3 分钟演示

[![UnpressNote 25 秒演示：检索 trace、提案式写入与 MCP](./docs/portfolio/assets/unpressnote-demo-25s.gif)](./docs/portfolio/assets/unpressnote-demo-3min-1080p.mp4)

点击动图可打开 1080p 三分钟兜底视频。完整讲解词、操作顺序和失败降级路径见 [`docs/portfolio/demo-script.md`](./docs/portfolio/demo-script.md)。画面来自真实 Electron 开发数据；Claude Code MCP 段已实际完成 `search_notes → propose_create_note → App 人工接受`，不是静态接口 mock。

## 架构

```mermaid
flowchart LR
    U["用户"] --> L["Vercel AI SDK tool loop"]
    L --> S["searchNotes / experimental readNote"]
    S --> Q["query rewrite / multi-query"]
    Q --> H["vector + BM25 + RRF"]
    H --> R["cross-encoder rerank + context expansion"]
    R --> E["evidence + citation + trace"]
    L --> P["create / append / edit proposal"]
    M["Claude Code / MCP client"] -->|"127.0.0.1 + Bearer"| G["MCP server"]
    G --> H
    G --> P
    P --> C{"用户确认?"}
    C -->|"接受"| D["TipTap + Dexie"]
    C -->|"拒绝"| X["不写入"]
```

关键实现：

- Agent loop：[`electron/aiGeneration/ipcHandlers.js`](./electron/aiGeneration/ipcHandlers.js)
- 检索工具：[`electron/aiGeneration/tools/searchNotes.js`](./electron/aiGeneration/tools/searchNotes.js)
- 结构分块：[`src/rag/chunking/tiptapChunker.js`](./src/rag/chunking/tiptapChunker.js)
- hybrid retrieval：[`electron/rag/retrieval/hybridRetriever.js`](./electron/rag/retrieval/hybridRetriever.js)
- cross-encoder rerank：[`electron/rag/retrieval/crossEncoderReranker.js`](./electron/rag/retrieval/crossEncoderReranker.js)
- 提案式写工具：[`electron/aiGeneration/tools/`](./electron/aiGeneration/tools/)
- 提案确认与落盘：[`src/store/docChatStore.js`](./src/store/docChatStore.js)
- MCP server：[`electron/mcp/server.js`](./electron/mcp/server.js)
- MCP 安全与 token 生命周期：[`electron/mcp/security.js`](./electron/mcp/security.js)、[`electron/mcp/configStore.js`](./electron/mcp/configStore.js)
- MCP 全局提案箱：[`src/components/AiAreaSubcomponents/AgentProposalInbox.vue`](./src/components/AiAreaSubcomponents/AgentProposalInbox.vue)
- 本地模型清单：[`electron/inference/modelManifest.js`](./electron/inference/modelManifest.js)
- RAG 评测入口：[`scripts/rag-eval-retrieval.js`](./scripts/rag-eval-retrieval.js)

## 为什么没有用 LangChain

主实现直接使用 Vercel AI SDK 和可测试的应用服务。原因不是排斥框架，而是这个项目的关键约束在应用层：Electron 主/渲染进程边界、Dexie 与 LanceDB 的数据所有权、TipTap 富文本写入、人审提案协议和本地推理生命周期。把这些边界显式写在代码里，更容易做 fail-closed 与确定性测试。

## 离线评测

当前公开数字来自 72 题 retrieval fixture，其中 55 题计分：

| 方案 | Hit@5 | Recall@5 | MRR | p50 |
|---|---:|---:|---:|---:|
| vector | 0.91 | 0.80 | 0.77 | 2 ms |
| hybrid | 1.00 | 0.95 | 0.91 | 2 ms |
| hybrid + cross-encoder | 1.00 | 0.95 | 0.95 | 377 ms |

完整报告：[`docs/rag/eval/latest-summary.md`](./docs/rag/eval/latest-summary.md)。这些是固定 fixture 上的离线检索指标，不代表真实用户准确率或线上 SLA。

一个有意保留的失败结果：`readNote` / `keywordSearchNotes` repair holdout 中，模型没有实际调用新工具，因此两者继续默认关闭。报告见 [`docs/rag/eval/agentic-corpus-access-repair-holdout-report.md`](./docs/rag/eval/agentic-corpus-access-repair-holdout-report.md)。评测的作用不是只证明成功，也负责阻止没有证据的功能上线。

## Dogfooding 证据

2026-07-18 的本机匿名快照记录了 15 篇非垃圾箱笔记、16 个 Agent turns、6 次 `searchNotes`，检索耗时 p50/p95 为 26/91 ms。历史提案为接受 5、拒绝 0；resolved 样本只有 5，低于预设的 20，因此不展示接受率百分比。旧消息没有 `proposedAt` 和 `usageInfo`，所以 30 天窗口与 token 统计为 0，不用聊天更新时间或估算值补齐。

快照：[`docs/portfolio/evidence/dogfooding-2026-07-18.json`](./docs/portfolio/evidence/dogfooding-2026-07-18.json)。它只含计数、分组和分位数，不含正文、标题、query、noteId 或 API key。

## 快速开始

要求：Node.js 20+、npm 10+。

```bash
git clone https://github.com/melonxi/unpressNote.git
cd unpressNote
npm install
npm run electron:dev
```

生成模型需要在设置中配置 OpenAI-compatible 或 Anthropic API。Embedding 与 rerank 使用本地 Transformers.js 模型；首次启用时需要下载并校验约 883 MB 模型文件，之后离线运行。

### 连接本地 MCP

在“设置 → 本地 MCP”中启用服务，然后点击“复制 Claude Code 配置”。复制动作会生成带本机 Bearer token 的 HTTP 配置；不要把它提交到仓库或发送给他人。MCP 的 search/read 不需要生成模型 API key，创建工具只会向 App 投递待确认草稿。

## 测试

```bash
npm run test:rag
npm run test:ai-generation
npm run test:rag-retrieval
npm run test:embedding
npm run test:security
npm run test:mcp
npm run test:metrics
npm run mcp:smoke
npm run build
```

当前七组核心测试合计 626 条，全部不依赖 live LLM 或真实 API key；`mcp:smoke` 会在随机本机端口启动真实 MCP client/server 完成 initialize、list tools 和 tool call。

## 边界

- 这是单用户长期 dogfooding 项目，没有外部生产流量；
- 生成内容会发送到用户配置的 BYOK endpoint；本地只覆盖 embedding/rerank，不等于默认全链路离线；
- 当前 RAG 只覆盖用户加入本地索引的笔记；
- Agent loop 内的 `readNote` 与 `keywordSearchNotes` 仍是默认关闭的实验能力；MCP `read_note` 是独立的有界只读接口；
- 评测集与作者笔记同域，公开数字必须按离线证据理解；
- Agent 写入默认是提案，不提供绕过确认的直接写入。
- MCP 默认关闭，只监听 `127.0.0.1`；token 旋转会关闭旧服务和连接。

面试讲解：[`docs/portfolio/interview-one-pager.md`](./docs/portfolio/interview-one-pager.md)。路线图：[`docs/roadmap/2026-07-16-agent-native-north-star.md`](./docs/roadmap/2026-07-16-agent-native-north-star.md)。

## License

[MIT](./LICENSE)
