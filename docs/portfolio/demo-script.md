# UnpressNote 三分钟演示脚本

> 版本：2026-07-18。目标是三分钟证明“本地可检索、证据可核验、写入可审、外部 Agent 也不能绕过确认”。

## 录制前

- 分辨率 1920×1080，系统通知关闭；
- 使用已下载的 bge-m3 / reranker 和固定 Seed RAG 笔记；
- 打开 2026/7/16 22:59:20 的历史 Agent 聊天，避免现场生成模型抖动；
- MCP 默认关闭，演示时从“设置 → 本地 MCP”显式开启；
- 只把 Claude Code 配置写到临时文件，画面不显示 Bearer token；
- 记录开始前的笔记数；本次实录为 18。

## 时间轴与讲解词

| 时间 | 画面与操作 | 讲解词 |
|---:|---|---|
| 0:00–0:25 | Electron 笔记库、Seed RAG 索引绿点、Agent 面板 | “这是我从 2024 年开始自用的本地笔记工具。笔记在 Dexie，检索索引在 LanceDB；生成使用用户自己的 endpoint。” |
| 0:25–1:10 | 打开历史 `searchNotes`，展开 trace 与 citation | “这里不是只展示答案。trace 能看到 hybrid-rerank、vector/keyword 排名、RRF、rerank 分数和分阶段耗时；引用能回到具体证据。” |
| 1:10–1:50 | 展示 `proposeCreateNote` 卡片 | “Agent 的写工具只生成草稿。提案里有标题、原因和预览；没有用户确认，NotesDB 不变。定位失败或多处匹配也会拒绝执行。” |
| 1:50–2:05 | 设置页开启本地 MCP | “MCP 默认关闭，只监听 127.0.0.1，每次请求需要 safeStorage 加密保存的 Bearer token。” |
| 2:05–2:25 | Claude Code 终端结果 | “Claude Code 真实调用 `search_notes` 命中三条，再调用 `propose_create_note`。返回的是 queued proposal，不是 noteId。” |
| 2:25–2:45 | App 提案箱；先指向笔记数 18，再点击确认，变为 19 | “外部 Agent 仍走同一个确认边界。提案到达时笔记仍是 18；我点击确认后才创建，笔记数变成 19。” |
| 2:45–3:00 | Dogfooding 指标与质量门禁 | “当前七套离线测试 626/626、build 通过、生产依赖审计为 0。项目没有外部生产流量，所以 fixture 与 dogfooding 数字不会包装成线上准确率。” |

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

本次真实结果：`search_notes` 命中 3 条；`propose_create_note` 返回提案 `8232d29b…`。首次长等待被中断后仍完成了投递，因此提案箱出现两份演示草稿；验收时接受一份、拒绝一份，最终 pending 为 0。这也说明客户端中断不等于服务端事务回滚，演示标题必须可识别并在结束后清理重复项。

## 验收点

1. MCP 提案到达前后，侧栏均显示“笔记: 18”；
2. 提案箱显示来源 `MCP`、标题、理由、预览、拒绝和确认按钮；
3. 点击确认后出现“笔记已创建”，侧栏变为“笔记: 19”；
4. 重复演示提案已拒绝，badge 归零；
5. 指标页显示本次 30 天 MCP 提案原始计数，样本小于 20，不显示百分比；
6. 画面和仓库资产不包含 MCP token、API key 或私人笔记正文。

## 交付与降级

- 1080p 兜底视频：[`assets/unpressnote-demo-3min-1080p.mp4`](./assets/unpressnote-demo-3min-1080p.mp4)；
- README 动图：[`assets/unpressnote-demo-25s.gif`](./assets/unpressnote-demo-25s.gif)；
- 原始证据截图和可复算场景清单都在 [`assets/`](./assets/)；
- 视频为无声证据串片，按本页讲解词现场配讲；现场网络、模型或 Claude Code 失败时直接播放；
- 如果应用无法启动，只展示视频、匿名快照和测试结果，不临时改数据或展示 token。
