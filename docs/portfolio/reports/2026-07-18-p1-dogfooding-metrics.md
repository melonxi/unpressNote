# P1 任务报告：Dogfooding 指标与匿名快照

> 日期：2026-07-18  
> 状态：完成

## 目标

把“长期自用”和“human-in-the-loop”变成可复算证据，同时不导出笔记正文、标题、查询、noteId 或密钥。

## 完成结果

### 1. 数据字段

- 新 assistant message 持久化 `completedAt`、`usageInfo`、`provider`、`model`；
- 新聊天提案持久化 `proposedAt`、`resolvedAt`、`source`、`acceptAttempts`、`lastErrorCode`；
- MCP 提案同样记录 attempt、失败码和 resolved 时间；
- 提案执行失败保持 `pending`，不会误记为 accepted；
- 原有 tool call 的 `startedAt/endedAt/trace/status` 直接复用。

### 2. 聚合口径

`src/metrics/proposalMetrics.js` 是无 I/O 纯函数，输出：

- 非垃圾箱笔记数、Agent turns；
- `searchNotes/readNote/keywordSearchNotes` 次数；
- 检索耗时 nearest-rank p50/p95；
- prompt/completion/total token；
- proposal all-time 与 7/30/90 天窗口；
- 按 create/append/edit 与 chat/MCP source 分组。

固定公式：

```text
resolved_acceptance_rate = accepted / (accepted + rejected)
pending_rate             = pending / total_proposals
execution_success_rate   = accepted / accept_attempts
```

分母小于 20 时 rate 输出 `null`，界面只显示 `n` 和原始计数。pending 不进入 resolved 接受率分母；没有 `proposedAt` 的历史提案只进 all-time，不拿聊天更新时间冒充提案时间。

### 3. 本地界面

“设置 → 使用指标”显示：

- 7/30/90 天窗口；
- 核心计数、p50/p95、token；
- all-time action/source 分组；
- 样本不足提示和统计公式；
- 一键复制匿名 JSON，复制前不读取/返回正文。

### 4. 实际匿名快照

从 Electron renderer 内直接读取本机 IndexedDB，再在 renderer 内聚合；只把聚合结果写入：

`docs/portfolio/evidence/dogfooding-2026-07-18.json`

结果：

| 指标 | 值 |
|---|---:|
| 非垃圾箱笔记 | 15 |
| Agent turns | 16 |
| `searchNotes` | 6 |
| `readNote` | 0 |
| 检索耗时 p50 / p95 | 26 / 91 ms |
| 历史提案 accepted / rejected / pending | 5 / 0 / 0 |
| create / append / edit | 4 / 1 / 0 |
| resolved n | 5 |

resolved n=5，小于 20，因此不写“100% 接受率”。旧消息没有 `usageInfo`，token 为 0；旧提案没有 `proposedAt`，30 天窗口为 0。这两个 0 表示历史字段缺失，不表示没有使用。

## 隐私检查

匿名快照只包含固定 schema 下的数字、时间窗和枚举分组。测试使用带私密 marker 的正文/query/noteId fixture，确认序列化结果不包含 marker，也没有以下 key：

```text
content, title, query, noteId, apiKey
```

模型名和 provider 已写入本地消息，当前匿名快照不导出它们。

## 验证记录

| 检查 | 结果 |
|---|---:|
| `npm run test:metrics` | 6/6 |
| `npm run test:mcp` | 33/33 |
| `npm run test:ci` | 626/626 |
| `npm run lint:core` | 通过 |
| `npm run build` | 通过 |
| 快照 JSON parse | 通过 |
| 快照敏感 key/marker 检查 | 通过 |

当前仓库共 82 个 `*.test.js` 文件。

## 边界

- 当前 tool call 次数来自 App 内 Agent 消息；MCP 的 search/read 调用尚未持久化，MCP 只纳入 proposal source；
- 当前 profile 是开发版 `http://localhost:5173` 的 IndexedDB，不代表所有历史生产包 profile；
- 样本小，不做趋势、显著性或用户准确率推断；
- 后续快照必须继续从界面复制并人工审阅，不能手填数字。

## 下一任务

P2：3 分钟 demo 脚本、截图/录屏证据与降级路径。
