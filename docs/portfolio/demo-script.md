# UnpressNote 三分钟演示脚本

> 版本：2026-07-30。目标是三分钟证明“本地可检索、证据可核验、写入可审、外部 Agent 也不能绕过确认”。  
> UI 以 **Craft 工作区**（左 rail：笔记 / Agent 会话 / 提案箱）为准；`docs/design-current/` 为 2026-07-29 视觉基线。

## 录制前

- 分辨率 1920×1080（或 1440×900），系统通知关闭；
- 使用已下载的 bge-m3 / reranker 和一组固定笔记（可继续用 Seed RAG 夹，或当前 dogfood 语料）；
- 优先打开一条**已完成**的 Agent 会话（含 `searchKnowledge` + 提案卡片 + 引用），避免现场生成模型抖动；
- MCP 默认关闭，演示时从「设置 → 本地 MCP」显式开启；
- 只把 Claude Code 配置写到临时文件，画面不显示 Bearer token；
- 记录开始前的笔记数。

## 时间轴与讲解词

| 时间 | 画面与操作 | 讲解词 |
|---:|---|---|
| 0:00–0:25 | 左 rail + 笔记工作区空态或笔记列表；顶部「搜索笔记与会话」 | “这是我从 2024 年开始自用的本地笔记工具。笔记在 Dexie，检索索引在 LanceDB；生成使用用户自己的 endpoint。” |
| 0:25–1:05 | 切到 **Agent 会话**；打开含证据的历史会话；展开检索步骤 / 引用 | “主路径工具是 `searchKnowledge`，不是裸聊天。展开后能看到检索阶段、命中与引用，回答能回到具体笔记段落。” |
| 1:05–1:40 | 展示会话内 **写入提案** 卡片（待确认 / 创建笔记 / 放弃） | “Agent 的写工具只生成草稿。`proposeCreateNote` 等工具只入提案箱；没有用户确认，NotesDB 不变。编辑锚点找不到或命中多处会 fail closed。” |
| 1:40–1:55 | 打开 **提案箱** 工作区 | “所有待审写入都集中在这里，App 内 Agent 和外部 MCP 共用同一确认边界。” |
| 1:55–2:10 | 设置 → 本地 MCP，开启并复制配置 | “MCP 默认关闭，只监听 127.0.0.1，每次请求需要 safeStorage 加密保存的 Bearer token。” |
| 2:10–2:30 | Claude Code 终端结果 | “Claude Code 真实调用 `search_notes`，再调用 `propose_create_note`。返回的是 queued proposal，不是 noteId。” |
| 2:30–2:50 | 提案箱出现 MCP 提案；确认前/后笔记数 | “外部 Agent 仍走同一个确认边界。提案到达时笔记数不变；我点击确认后才创建。” |
| 2:50–3:00 | 设置 → 使用指标，或本地测试结果 | “离线 fixture 与 dogfooding 数字不会包装成线上准确率；没有外部生产流量。” |

## 当前公开 Demo 资产（与 README 对齐）

| 资产 | 说明 |
| --- | --- |
| [`assets/unpressnote-demo-25s.gif`](./assets/unpressnote-demo-25s.gif) | 当前 Craft UI 静帧 montage（约 24s），**不是**现场模型跑通录像 |
| [`assets/unpressnote-demo-ui-walkthrough-1080p.mp4`](./assets/unpressnote-demo-ui-walkthrough-1080p.mp4) | 同上内容的 MP4，供 README 点击放大 |
| [`assets/unpressnote-home-1600x900.png`](./assets/unpressnote-home-1600x900.png) 等 | 从 `docs/design-current/` 同步的关键静帧 |
| [`docs/design-current/`](../design-current/) | 完整 29 张当前界面截图 |

## 历史资产（仅归档）

2026-07-18 旧壳层下的 live 三分钟录像与 MCP 截图已改名为 `assets/legacy-2026-07-18-*`。  
工具名与界面（如 `searchNotes`、浮动「Agent 提案」）均已过时，**不要**再链到 README 主路径。

## Claude Code 命令

设置页复制的 JSON 只保存到系统临时目录，命令结束即删除：

```bash
claude -p \
  --model haiku \
  --strict-mcp-config \
  --mcp-config /tmp/unpressnote-mcp-demo.json \
  --permission-mode dontAsk \
  --allowedTools 'mcp__unpressnote__search_notes,mcp__unpressnote__propose_create_note' \
  '先调用 search_notes，再调用 propose_create_note；最后只输出工具状态，不复述笔记正文。'
```

## 验收点

1. 画面是 Craft 左 rail（会话 / 笔记 / 提案），不是旧紫灰侧栏 + 浮动「Agent 提案」；
2. Agent 会话里主检索工具展示为 `searchKnowledge`（或等价中文步骤名），不是历史 `searchNotes`；
3. 提案到达前后，笔记数不变；确认后才 +1；
4. 提案箱显示来源（App / MCP）、标题、理由、预览、拒绝和确认；
5. 画面和仓库资产不包含 MCP token、API key 或私人笔记正文。

## 下次 live 重录清单

- [ ] 用当前 Craft 壳录 1080p 三分钟（含 MCP 确认前后笔记数）
- [ ] 导出 20–30s 真实操作 GIF，替换静帧 montage
- [ ] 更新 MCP / metrics 静帧到 `assets/`（替换仍带 `legacy-2026-07-18-` 前缀的旧图）
- [ ] 把本页「当前公开 Demo 资产」表改回“live 录像”表述

## 交付与降级

- 现场网络、模型或 Claude Code 失败时：播 UI walkthrough + 讲 `demo-script` + 指 `docs/rag/eval/latest-summary.md`；
- 如果应用无法启动：只展示静帧、匿名快照和测试结果，不临时改数据或展示 token。
