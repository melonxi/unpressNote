# 里程碑 8（主动维护 agent）预研：现状盘点与落地路径

> **接续说明**：本文档是 [`2026-07-17-three-tracks-tools-agenticrag-maintenance.md`](./2026-07-17-three-tracks-tools-agenticrag-maintenance.md) 里程碑 8 的开工前预研，不是实施 plan。定位、切片清单（8-A/B/C/D）、护城河论证以那份文档为准；本文回答"前置到底差多少、每个切片技术上怎么落地、开工前要拍板什么"。
>
> 生成于 2026-07-17。基于当日 `main`（里程碑 6 切片 A `proposeEditNote` 与里程碑 7 工具箱收口之后）。

---

## 0. 一句话结论

里程碑 8 还不能直接开工，但离开工比路线图字面上近：三个前置里，**里程碑 7 的检索工具箱已备**（聊天产品 Gate 失败不阻塞 8，见 §1.3），**里程碑 6 只缺两个小写工具**（骨架现成，各半天量级），真正的缺口是**北极星里程碑 2"编辑即增量索引"**——而它的核心原语（contentHash 分块缓存、BM25 安全重建）已全部在库，缺的只是"编辑保存 → 自动索引"这根接线。建议顺序：**先接线活索引 → 8-A 只读健康报告（孤儿/断链/重复候选，确定性优先）→ 6-B `proposeLinkNotes` → 8-B 补链提案 + 提案收件箱**。pi vs Vercel 运行时决策可以再推迟：8-A/B 是确定性管线 + 点状 LLM 调用，不需要 agent 框架（§4.4）。

---

## 1. 前置依赖盘点

| 前置 | 路线图要求 | 现状 | 真实缺口 | 量级 |
|---|---|---|---|---|
| 北极星里程碑 2 活索引 | 8 开工前必须落地（硬前置） | 手动闸门 + 编辑后不同步；但增量原语已齐 | **"保存→自动索引"接线**（最大缺口） | 小–中 |
| 里程碑 6 写工具 | 8-B 需要 6-B 补链、6-C 打标签 | A（编辑）已收口；B/C 未做 | `proposeLinkNotes`、`proposeTagNote` | 各约半天 |
| 里程碑 7 检索工具箱 | 8 的扫描原语 | 已实现、单测过，聊天 Gate 失败 flag-off | **无缺口**（程序化复用不受 Gate 影响） | 0 |

### 1.1 里程碑 2 活索引：最大缺口，但只差接线

现状链路（已逐处核对）：

- 笔记存**渲染进程 Dexie/IndexedDB**，schema 见 `src/store/noteStore.js:14`（`id, title, content(TipTap JSON 字符串), created_at, updated_at, parent_id, is_trash, is_in_knowledge_base, is_favorite`）。
- 入库是手动 opt-in：右键"加入知识库"→ `toggleKnowledgeBaseStatus`（`src/store/noteStore.js:682`）→ `ragStore.addDocumentToVectorStore`。
- **编辑保存（`db.notes.update`）不触发任何索引动作**；唯一的更新入口是右键菜单"更新知识库"手动调 `updateDocumentInVectorStore`（`src/components/SidebarSubcomponents/SidebarNoteList.vue:287`）。"编辑后索引陈旧"的缺陷属实。
- 但增量原语已经齐了：
  - `RagVector.addDocumentsCached`（`electron/RagVector.js:215`）按 `contentHash` 只嵌入变化的 chunk，未变块复用既有向量；
  - 渲染侧批量索引已走 `addDocumentToVectorStoreCached`（`src/store/ragStore.js:114`）；
  - BM25 keyword 索引的 add/update/remove 后串行安全重建是里程碑 7 刚补的（含失败即清空、拒用陈旧索引）。

**要做的事**：把"笔记保存"事件（编辑器 autosave 落 Dexie 处）接一个 debounce → 对 `is_in_knowledge_base` 的笔记自动调 cached 更新，加失败重试与状态指示。**建议拆两步**：最小版只做"已入库笔记编辑后自动同步"（消除纯缺陷，无争议）；opt-in→opt-out 的默认翻转（路线图目标 A 的后半句）另行决策——它影响 8 的扫描范围（§7 风险"子集盲区"），但不阻塞 8-A 起步。

### 1.2 里程碑 6 写工具：骨架成熟，补两个小件

- 已有 `proposeCreateNote` / `proposeAppendToNote` / `proposeEditNote`（`electron/aiGeneration/tools/`）。提案骨架全链路已验证：工具 `execute` 返回 `{status:'proposed', proposal:{action, ...}}`（`proposeEditNote.js:79`）→ 渲染侧确认卡片 → `docChatStore.acceptNoteProposal` 按 `action` 分发（`src/store/docChatStore.js:652`），提案挂在 `message.proposals`，状态机 `pending/accepted/rejected`。
- 8-B 需要的执行原语都在：`NoteLink.setNoteLink` 命令（`src/components/EditorCore/extensions/NoteLink.js:59`）、标签独立 Dexie 表（`tags` + `noteTags` 关联表，`src/store/tagStore.js:9`）。`proposeLinkNotes` = 提案骨架 + 一个"在锚文本处 setMark"的渲染侧执行器；锚点定位可复用切片 A 刚做的 `blockMatch`（`src/rag/editing/blockMatch.js`）。
- **8-A 不需要任何写工具**（只读报告），可以先行。

### 1.3 里程碑 7 工具箱：Gate 失败不阻塞 8（关键判断）

repair holdout 里 `readNote` / `keywordSearchNotes` 实际调用为 0、产品 Gate 失败、双双 flag-off——这看起来像 8 的地基塌了，**其实不是**。失败模式是"flash 级模型在交互聊天里不自主触发工具"；而 8 的扫描是**程序化编排**：代码显式决定"对这对候选笔记调 readNote 拿全文"，不依赖模型自觉调用，恰好绕开了那个失败模式。spec §7 也预留了这条路："8 的'无上限多轮'预算跑在离线扫描里，不受交互式预算约束；citation registry 与工具注册模式直接复用"。

可复用性已核实：工具全部是干净的工厂注入（`buildReadNoteTool({tool, z, ragVector, session, ...})`，`electron/aiGeneration/ipcHandlers.js:117`），执行器核心是纯函数（`readNote.js` 的 `normalizeRows`/`prepareModel`）；eval harness（`scripts/rag-eval-agentic.js`）已证明脱离 Electron UI 组装整条管线可行——8 的扫描器照这个先例写即可。flag-off 只关聊天注册，不影响主进程直接 import。

---

## 2. 数据模型现状与扫描可行性

| 扫描需求 | 数据现状 | 可行路径 |
|---|---|---|
| 孤儿/断链 | `noteLink` 是 TipTap mark（仅 `noteId` 属性，`NoteLink.js:17`），**无链接关系表、无反向链接索引**；chunker 不保留 mark（`src/rag/chunking/tiptapChunker.js` 无任何 link 处理，索引侧链接信息已丢失） | 渲染进程从 Dexie 读全部笔记 JSON → 递归解析 mark → 内存链接图（出链+入链+断链）。百篇量级毫秒–秒级，纯结构零 LLM |
| 重复检测 | ① `NoteVectorStore`（`electron/noteVector.js:14`）有现成 `searchSimilarNotes(query,k)`（`electron/main.js:293`），**但只在用户手动生成总结时写入**（`SummarySection.vue:299`），覆盖不全，不能做底座；② RAG chunk 向量：LanceDB 行内含 `vector`，全量拉行有先例（eval 里 `table.query().toArray()`） | 用 ②：全库 chunk 向量两两余弦（本地零成本）→ 聚合到 note 级（最大对相似 + 平均）→ 阈值出候选对 |
| 标签 | `tags`/`noteTags` 独立表 | 直接查（比如"无标签笔记"顺手可得） |
| 全文精判 | `readNote` 从索引重建全文（含 heading 结构、去 overlap） | 语义候选 → readNote 全文 → LLM 判"重复/互补/无关" |
| 软删除 | `is_trash` 已有 | 合并提案的"删除"可先落为移入回收站（可逆） |
| 后台基建 | 主进程**零**定时/idle 代码（无 setInterval/powerMonitor） | v1 手动触发即可，不新建基建 |

---

## 3. 各切片落地方案

### 8-A 孤儿/重复检测（只读健康报告）

三类检测，**确定性优先、LLM 后置**（业界同构：Gardener 明确"结构任务不用 LLM"）：

1. **孤儿 + 断链**（纯结构，零误报）：链接图直接得出"无出链且无入链的笔记""指向不存在/回收站笔记的链接"。断链是路线图没列但业界标配、且零成本零误报的检测，建议纳入 8-A。
2. **重复候选**（向量，本地零成本）：chunk 相似度聚合 → note 对候选。阈值参照业界（SemDeDup/NeMo Curator 实践：cosine 0.85–0.92 起步），**必须在真实语料上校准**——采样阈值边界 ±0.03 的笔记对人工标注定档，先保守（高阈值、低召回）再放。
3. **重复精判**（LLM，二期）：候选对 → readNote 双侧全文 → flash 级模型判"重复/互补/无关"+ 一句理由。这是"语义候选 → 全文精判"模式的第一次真实落地。

产出：**知识库健康报告**（只读面板：孤儿列表 / 断链列表 / 重复对分组 / 库统计），不写入、不弹提案。

**eval 先行**：从 obbase 117 篇手工标注 oracle（已知重复对、孤儿清单）；照 `rag-diagnose-*` 的 lib+cli+单测范式写 `scripts/scan-diagnose-health.js`。扫描质量可测，是 8-A 的验收 Gate（见 §6）。

### 8-B 补链提案

信号叠加：note 相似度高 × 当前无链 ×（可选 `keywordSearchNotes` 字面共现验证）→ LLM 精判"该不该链 + 锚文本 + 理由"（vault-weaver 先例：链接建议必须带锚文本和 why）→ `proposeLinkNotes` 提案入收件箱。锚文本定位复用 `blockMatch`，定位失败降级为"笔记末尾相关链接"追加（复用 append 路径）。

### 8-C 过期/矛盾检测

推荐**变更驱动**而非全库扫描："你改了 A → 链接图找引用 A 的笔记 + 向量找语义关联笔记 → readNote 比对 → LLM 判过期/矛盾"。比全库两两矛盾扫描可控（候选集小、有明确触发因果、提示语可解释）。完全依赖活索引，且误报代价高——8-A/B 建立信任后再做，是 pi vs Vercel 评估的真正时点。

### 8-D 周期综述

远期，`proposeCreateNote` 已够用，不预研。

---

## 4. 关键架构决策（预研结论）

1. **触发方式**：v1 用手动按钮（"检查知识库健康"）。当前零后台基建，手动触发最符合"低频 + 用户掌控"且零新基建；Electron `powerMonitor.getSystemIdleTime` 可作为后续空闲触发的方案，推后。
2. **提案收件箱**：复用 proposal 数据形状与状态机（`{action, ..., proposalStatus}`），但载体从聊天消息改为**独立 Dexie 表 + 新 store**（聊天提案活在 `message.proposals`，收件箱提案要独立持久化、可批量审阅）。UI 挂载注意：北极星里程碑 4 要把三个 AI 面板收敛成单一入口，健康报告/收件箱别做成第四个孤岛——建议作为未来统一面板的一个 tab/视图设计。
3. **扫描管线的进程分布**：链接图只能在渲染进程建（笔记 JSON 在 Dexie）；向量、全文重建、LLM 精判在主进程。需要一组新 IPC（照 `aiGeneration:*` 的 requestId + 事件流先例：`scan:start` / `scan:progress` / `scan:report`）。长期若把出链写进索引 metadata（随里程碑 2 增量管线保新鲜），链接图可迁到主进程——v1 不做。
4. **运行时（pi vs Vercel）**：8-A/B 根本不需要 agent 框架——扫描是确定性管线，LLM 只在"精判候选对/生成锚文本"处点状调用（`generateChatCompletion` 一次一答即够，连 `streamText` 多步循环都用不上）。**真正需要编排的是 8-C**，决策点顺延到 C 前，之前一律现状 Vercel。这比路线图"8 是决策点"更精确。
5. **成本模型校准**（护城河表述要诚实）：真正零成本的是 embedding/结构扫描（本地 transformers）；LLM 精判走 BYOK 云端（`profileAdapters.js`，OpenAI/Anthropic/兼容三型），**不是零成本**。设计纪律因此明确：确定性信号（结构 + 向量阈值）把候选收窄到几十对以内，LLM 只精判残余——这同时满足成本与"低频高质量提案"的产品纪律。全本地闭环（生成也指本地模型）是可选项不是前提。

---

## 5. 业界先例（2026-07-17 调研）

Obsidian 生态 2026 年已密集出现同类工具，形态高度收敛，验证了 8-A 的设计方向：

- **Gardener**（Obsidian 插件）：孤儿/断链/重复/stub/标签问题/笔记间矛盾 → 分类"建议收件箱"供逐条审阅；明确**结构检测不经 LLM**；矛盾检测标注 advisory、不自动改写。与本项目 8-A→B→C 的安全度排序一致。
- **vault-weaver**（Claude 驱动）：backlink 建议**带锚文本 + 理由**；孤儿检测附"它讲什么、谁该引用它"；重复按组聚合；nightly 后台模式还在 roadmap（大家都从手动触发起步）。
- **claude-bedrock** / **llm-kb**（Karpathy wiki 法）：`/healthcheck` 只读诊断与 `/compress`（去重+断链+过期）分离；LINT/MAINTAIN 作为独立操作。

**差异化确认**：这批全是外挂 CLI/插件对裸 markdown 文件，无一具备"产品内建 + 富文本 + 常驻本地 embedding + 提案一键执行且可撤销 + 实时活索引"的组合——护城河叙事成立，但窗口在收窄（该品类一年内从无到有），支持把 8 的优先级提前而非推后。

去重方法论参照：SemDeDup / NeMo Curator（embedding 聚类 + 簇内两两 + eps 阈值）；阈值经验 0.85–0.92 起步、边界采样人工校准。个人库百篇量级不需要聚类近似，全量两两即可。

---

## 6. 建议实施顺序与 Gate

```
0. 里程碑 2 接线（活索引最小版：已入库笔记编辑后自动增量同步）   ← 硬前置，独立先行
1. 8-A v1：链接图 + 孤儿 + 断链（纯结构）+ 重复候选（向量阈值）
   → 只读健康报告面板 + scan oracle eval（obbase 手标）
2. 6-B proposeLinkNotes（顺手 6-C proposeTagNote）             ← 骨架复用，各约半天
3. 8-B：候选 → LLM 精判 → 批量提案 → 收件箱 v1（独立持久化）
4. 8-A 二期：重复对 LLM 精判（readNote 程序化复用首秀）
5. 8-C 变更驱动过期/矛盾（此时才评估 pi）
```

**Gate 纪律**（延续 eval 文化）：
- 8-A 重复检测在手标 oracle 上 precision 先过线（建议 ≥80%，边界对人工复核）才进 8-B——误报的健康报告只是难看，误报的提案是打扰。
- 8-B 上线后盯**提案接受率**：接受率低 = 打扰信号，回调阈值/收窄触发，而不是加提示频率。
- 扫描前检查索引状态（`getRagIndexStatus` 已有），索引未就绪/陈旧直接拒扫，不出报告。

---

## 7. 风险与对策

| 风险 | 对策 |
|---|---|
| 陈旧索引产出错误提案 | 硬前置里程碑 2 接线；扫描前索引状态门槛（拒扫优于错报） |
| 重复检测阈值误报 | 保守阈值起步 + 边界采样人工校准 + 8-A 只读不写，误报代价仅是报告难看 |
| LLM 精判成本（BYOK 非零成本） | 确定性信号收窄候选集；单次扫描 LLM 调用设硬上限并在报告中披露 |
| 主动性变打扰 | 手动触发起步；收件箱聚合不弹窗；接受率监控作为回调依据 |
| 链接图每次全量解析 | 百篇量级可接受；库大后把出链入索引 metadata（依赖里程碑 2 管线） |
| `noteVector` summary 向量覆盖不全 | 不依赖它做重复检测；用 RAG chunk 向量聚合（§2） |
| `is_in_knowledge_base` 子集盲区（未入库笔记不在扫描范围，"孤儿"实为"子集内孤儿"） | v1 报告显式标注扫描范围；根治靠里程碑 2 的 opt-out 翻转（另行决策） |
| 收件箱成为第四个 UI 孤岛 | 按里程碑 4 单一入口的收敛方向设计（作为视图而非新面板） |

---

## 8. 开工前待拍板的四个问题

1. **里程碑 2 的范围**：只做最小版（已入库自动同步）还是连 opt-out 翻转一起做？——影响 8 的扫描覆盖面与"子集盲区"风险，建议最小版先行、翻转独立决策。
2. **链接图位置**：渲染进程即时解析（快、v1 推荐）vs 出链写进索引 metadata（长期、依赖里程碑 2 管线改造）。
3. **健康报告/收件箱的 UI 落点**：独立面板、侧栏视图、还是并入未来统一 AI 面板——牵动里程碑 4。
4. **8-A 是否含"知识缺口"检测**（vault-weaver 有此功能）：建议不做（YAGNI，且它是生成性建议、误报不可测，与健康报告的确定性气质不符）。

---

## 最短总结

- **8 的三个前置真实状态**：7 已备（Gate 失败不阻塞程序化复用）、6 缺两个半天量级小件、**2 的接线是唯一大缺口且原语已齐**。
- **怎么做**：活索引接线 → 8-A 只读健康报告（结构检测零 LLM + 向量重复候选，oracle eval 先行）→ 6-B 补链工具 → 8-B 提案收件箱 → 8-C 变更驱动矛盾检测。
- **两个校准**：pi 决策点顺延到 8-C（A/B 不需要 agent 框架）；"本地零成本"只覆盖 embedding/结构扫描，LLM 精判是 BYOK 花钱调用，纪律是确定性信号收窄候选。
- **业界信号**：Obsidian 生态一年内长出一批同类（Gardener/vault-weaver/bedrock），形态与我们的切片设计收敛，但无人有"内建富文本+本地索引+可撤销提案"组合——护城河成立，窗口在收窄。
