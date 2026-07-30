# UnpressNote — AI Agent / RAG 面试 One-pager

## 一句话

一个我持续使用两年的本地富文本笔记应用：本地 RAG 负责“找准并给证据”，多步 Agent 负责“检索、提出写入方案”，用户确认后才真正改笔记。

## 真实痛点

个人笔记既有自然语言，也有表名、配置项、代码词和跨段结论。纯向量检索容易漏精确术语，纯全文检索又不懂同义表达；普通聊天式 RAG 回答完还要手工搬回笔记，直接开放写工具又可能误改真实数据。

## 架构选择

1. **本地知识层**：TipTap 结构感知分块；bge-m3 embedding；LanceDB；BM25 + vector + RRF；cross-encoder rerank；邻块上下文扩展。
2. **Agent 层**：Vercel AI SDK `streamText` 多步 loop；默认工具契约 **v3**，主路径是 `searchKnowledge`，辅以 `getContext` / `searchExact` / `listDocuments`；`readNote` / `keywordSearchNotes` / `queryNodes` 等不在默认面上；citation 与 retrieval trace 可回看。
3. **写入层**：create/append/edit 都只返回 proposal；renderer 展示预览；用户接受后才写 Dexie。编辑锚点找不到或命中多处时 fail closed。
4. **模型层**：生成支持 OpenAI-compatible/Anthropic BYOK；embedding/rerank 用锁 revision 与 sha256 的本地 Transformers.js 模型。
5. **外壳**：Craft 工作区（笔记 / Agent 会话 / 提案箱）+ design tokens + 明暗色；部分设置页仍残留 Element Plus。

不用 LangChain 的原因：项目最难的不是串几个 chain，而是 Electron 主/渲染进程的数据边界、TipTap 富文本写入、LanceDB 生命周期和人审协议。这些约束显式实现更容易测试与 fail closed。

## 一次有效改进

第一版 vector-only 在精确术语和跨 chunk 问题上不稳。我加入 BM25、RRF、rerank 和上下文扩展，并用固定 fixture 回归：

| 方案 | Hit@5 | Recall@5 | MRR |
|---|---:|---:|---:|
| vector | 0.91 | 0.80 | 0.77 |
| hybrid | 1.00 | 0.95 | 0.91 |
| hybrid + cross-encoder | 1.00 | 0.95 | 0.95 |

代价也明确：cross-encoder 的 p50 从约 2 ms 增到 377 ms。因此不是所有请求都无脑走最重路径，而是保留策略和 trace 做后续分流依据。

## 一次失败实验

我给 Agent 增加了 `readNote` 和 `keywordSearchNotes`，希望在首轮证据不足时修复召回。独立 16 题 holdout 中，新工具实际调用次数都是 0；四种模式没有可归因提升，keyword 模式 P95 还明显变慢。

结论不是继续调数字，而是把两个工具保持默认关闭，并明确：以后改触发协议必须重建 holdout，不能继续拿同一批题反复调。这个失败说明评测门禁真的能阻止“代码存在 = 能力上线”的错觉。

## 可验证证据

- 离线检索 fixture：`docs/rag/eval/latest-summary.md`（2026-06-03，55 scored）；
- agentic rollup：`docs/rag/eval/latest-agentic-rollup.md`；
- 失败 holdout：`docs/rag/eval/agentic-corpus-access-repair-holdout-report.md`；
- 提案工具：`electron/aiGeneration/tools/proposeCreateNote.ts` 等；
- 用户确认后的真实写入：`src/store/docChatStore.ts` / `src/store/agentProposalStore.ts`；
- 本地模型完整性：`electron/inference/modelManifest.ts`；
- 当前 UI 静帧：`docs/design-current/` 与 `docs/portfolio/assets/unpressnote-*.png`。

## 诚实边界

- 没有外部生产用户；作者是长期 dogfooding 用户；
- 所有准确率都是离线 fixture/个人真实语料评测，不是线上 SLA；
- 生成不是默认全本地，取决于用户配置的 BYOK endpoint；
- 当前记忆主要是会话级，不包装成长期记忆系统；
- 单个 Vercel AI SDK tool loop，不包装成多智能体；
- README 演示 GIF 是当前壳层静帧 montage，不是 live agent 跑通录像；
- 主动维护知识的北极星仍在 roadmap，不宣称已经上线。

## 10 分钟讲解顺序

1. 1 分钟：真实痛点和两年使用背景；
2. 2 分钟：RAG 数据流与本地模型；
3. 2 分钟：提案式写入为什么比直接 tool write 安全；
4. 2 分钟：vector → hybrid/rerank 的数字与延迟代价；
5. 1.5 分钟：`readNote` holdout 失败和默认关闭决策；
6. 1 分钟：Craft UI + MCP 同一确认边界；
7. 0.5 分钟：边界与 roadmap（maintenance agent 未上线）。
