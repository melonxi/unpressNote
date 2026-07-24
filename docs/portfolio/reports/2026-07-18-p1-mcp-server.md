# P1 任务报告：本地 MCP Server

> 日期：2026-07-18  
> 状态：实现、自动验收与真实 Claude Code 开发版全链路完成；打包版人工验收待执行

## 目标

把 UnpressNote 的本地知识能力通过标准 MCP 提供给外部 Agent，同时保持“检索只读、写入必须回 App 人工确认”的边界。

## 完成结果

### 1. 三个工具

| MCP tool | 实现 | 边界 |
|---|---|---|
| `search_notes` | 复用现有 LanceDB hybrid retrieval，返回证据、note/chunk 标识和 trace | 不调用云 LLM；limit 1–10 |
| `read_note` | 复用现有 note rows、目录与 opaque cursor 分页纯函数 | 单页 1000–6000 字；不提供全库枚举 |
| `propose_create_note` | 归一化 Markdown 草稿后投递 proposal bridge | 不调用 NotesDB；renderer 持久化 ack 成功后才返回 queued |

协议使用 `@modelcontextprotocol/sdk@1.29.0` 的 Streamable HTTP。HTTP 服务采用 stateless transport；真实 smoke 已用官方 client 完成 initialize、list tools 和 tool call。

### 2. Electron 生命周期

- MCP 默认关闭；设置存储在 Electron `userData/mcp-settings.json`；
- App ready 后按设置启动，退出、关闭、旋转 token 时关闭 server/transport；
- preload 只暴露状态、启停、旋转、复制配置、proposal event/ack；
- IPC 只接受主 renderer 的 sender；普通 webview 没有 MCP preload；
- proposal inbox 未显式 ready、窗口销毁或 10 秒内未 ack 时 fail closed。

### 3. 安全

- 强制 bind `127.0.0.1`，不允许 `0.0.0.0`；
- 固定端口默认 `19421`，冲突明确报错；
- 每个请求校验 loopback source、Host、Origin 和 Bearer token；
- token 为 256-bit 随机值，用 Electron `safeStorage` 加密落盘；系统凭据加密不可用时拒绝启用；
- token 比较使用固定长度 SHA-256 digest + `timingSafeEqual`；
- 请求体限制、每分钟 rate limit；不开放 wildcard CORS；
- 设置页只有用户点击“复制 Claude Code 配置”时才把 token 返回主 renderer；状态接口不返回 token；
- token、proposal 标题、正文和 noteId 不写日志；
- `npm audit --omit=dev`：0 vulnerabilities。

### 4. Human-in-the-loop 提案箱

- 新增独立 Dexie `AgentProposalDB`，持久化 `pending/accepted/rejected` 与时间；
- 重复投递、接受/拒绝均幂等，重启后恢复；
- 全局 `AgentProposalInbox` 展示 badge、标题、理由和纯文本预览；
- 用户接受后才调用共享 `executeNoteProposal`；拒绝不写 NotesDB；
- 原聊天 create/append/edit 提案也改用同一个 executor，编辑定位失败继续 fail closed。

### 5. 设置与客户端配置

- “设置 → 本地 MCP”支持启停、固定端口、状态、复制 Claude Code JSON、吊销并重发 token；
- 复制格式使用官方支持的 HTTP + Authorization header：

```json
{
  "mcpServers": {
    "unpressnote": {
      "type": "http",
      "url": "http://127.0.0.1:19421/mcp",
      "headers": {
        "Authorization": "Bearer <local-token>"
      }
    }
  }
}
```

参考：

- [Claude Code MCP 配置](https://code.claude.com/docs/en/mcp)
- [MCP TypeScript SDK server guide](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/server.md)

## 验证记录

| 检查 | 结果 |
|---|---:|
| `npm run test:mcp` | 33/33 |
| `npm run mcp:smoke` | 通过；真实 HTTP client/server，3 tools，`search_notes` ok |
| `npm run test:ci` | 626/626（含后续 metrics suite） |
| `npm run lint:core` | 通过 |
| `npm run build` | 通过 |
| `npm audit --omit=dev` | 0 vulnerabilities |
| Electron `npm run electron:dev` | App、preload、Vue、本地索引启动成功 |
| Claude Code 2.1.205 | 真实调用 `search_notes` 命中 3 条，再调用 `propose_create_note` 返回 queued |
| App 人审闭环 | 提案前后笔记数保持 18；人工接受后变为 19 |
| `git diff --check` | 通过 |

当前仓库共 82 个 `*.test.js` 文件。MCP 新增覆盖：认证/Host/Origin/rate limit、配置加密、生命周期、IPC sender、search/read cap、工具注册、proposal ack/timeout/window close、Dexie 恢复与幂等、共享 proposal executor。

## 边界与待办

- 尚未验证 electron-builder 产物中的同一路径，当前通过的是 Vite production build 与 Electron dev 启动；
- Electron 启动时观察到原有 `hasChatInVectorStore` 早于 chat vector 初始化的竞态日志，不属于 MCP，本任务未扩 scope 修复；
- MCP 首版不提供 update/delete、append/edit、Resources、全库枚举和公网部署。

## 下一任务

P1 dogfooding 指标：补 usage/proposal 时间字段、纯函数聚合、匿名 snapshot，并把 MCP proposal 纳入同一口径。
