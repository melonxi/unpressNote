# P0 任务报告：对外形象、仓库卫生与 CI

> 日期：2026-07-18  
> 状态：本地完成；远端 CI 待推送后确认

## 目标

让仓库首页、依赖元数据、安全默认值和质量门禁与真实实现一致，移除私人材料与已失效的 Flask 同步线。

## 完成结果

### 1. 对外材料

- 重写根 `README.md`：按“本地优先知识库 + 可审写 Agent”说明真实架构、评测、边界与启动方式；
- 新增 MIT `LICENSE`，修正 `package.json` 的名称、作者、仓库地址、Node 版本和构建元数据；
- 新增 `docs/portfolio/interview-one-pager.md`；
- 私人简历已从仓库工作树删除，并加入定向 ignore。仓库外备份：`/Users/zhaoxiwei/solo-dev/ai-note/portfolio-private/aidoc/xxx简历_Agent应用开发工程师_v4.2.html`；备份与 Git 原文件已用 `cmp` 校验一致。

### 2. 遗留同步线

- 删除 `backend/**` Flask 服务；
- 删除 `src/store/syncStore.js`、store export 和侧栏失效同步按钮；
- 删除只被该同步线使用的 `axios`；
- Git 历史仍保留旧实现，本轮没有改写历史。

### 3. Electron 安全

- 权限请求与权限检查改为默认拒绝；
- 删除全局忽略 TLS 证书和关闭站点隔离的启动参数；
- 主窗口阻止跳转到外部页面并拒绝新窗口；
- 内置远程 webview 禁用 Node integration，启用 context isolation 与 sandbox，禁止混合内容和弹窗；
- webview 使用的独立 session 同样安装默认拒绝权限策略；
- 新增 5 条安全回归测试。

### 4. 依赖安全

- `html2pdf.js` 升至 `0.14`，消除 PDF 导出链的 critical 告警；
- `@mozilla/readability` 升至 `0.6`，`uuid` 升至 `14`；
- 删除未使用的 `npm`、`quill`、`vue-quilly` 运行时依赖；
- 对 `onnxruntime-node` 精确 override `adm-zip@0.6.0`，不采用审计建议中会破坏现有本地推理的 Transformers 4.2 → 3.8 降级；
- `onnxruntime-node` 与 `@huggingface/transformers` 均已做模块加载检查；
- `npm audit --omit=dev`：0 个生产依赖漏洞。全量 audit 仍有开发工具链告警，不进入发行运行时。

### 5. CI

- 新增 ESLint 9 flat config，首版只覆盖作品集主路径；
- 新增 `lint:core`、`test:security`、`test:ci`；
- 新增 `.github/workflows/ci.yml`：Node 22 下执行 `npm ci`、core lint、五组离线测试和 Vite build；
- CI 不读取 API key，不启动 live LLM，不下载本地模型。

## 验证记录

| 检查 | 结果 |
|---|---:|
| `npm run lint:core` | 通过 |
| `npm run test:rag` | 69/69 |
| `npm run test:ai-generation` | 129/129 |
| `npm run test:rag-retrieval` | 335/335 |
| `npm run test:embedding` | 49/49 |
| `npm run test:security` | 5/5 |
| 五组核心测试合计 | 587/587 |
| `npm run build` | 通过 |
| `npm ci --dry-run --ignore-scripts` | 通过 |
| `npm audit --omit=dev` | 0 vulnerabilities |
| `git diff --check` | 通过 |

构建仍会提示 Vite CJS API、Sass legacy API 和约 5 MB vendor chunk 警告；它们不影响本次构建成功，后续应按性能/工具链任务单独处理。

## 边界与待办

- GitHub Actions 尚未实际运行，需推送分支后确认远端状态；
- 未做 Electron GUI 的人工回归，尤其是网页浏览/剪藏和 PDF 导出；自动测试与 production build 已通过；
- `.git` pack 约 134.78 MiB，历史包含旧模型和缓存大文件。本轮不做会改写 636 个提交的 history rewrite；
- 工作树开始时已有大量 RAG 修改。本任务没有回退或暂存这些改动，只在少量重叠文件中做 ESLint 兼容修正；提交前需要按任务边界人工分批检查。

## 下一任务

P1：本地 MCP Server。首版只提供 `search_notes`、`read_note`、`propose_create_note`；检索只读，创建必须回 App 人工确认。
