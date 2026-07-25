# Aidoc JavaScript → TypeScript 分阶段迁移施工路线图

版本：v0.1  
日期：2026-07-24  
状态：P0–P8 已完成；收口复检发现 3 个运行期回归，已修复并重新验证（2026-07-25）
适用范围：renderer、Electron main/preload/worker、共享业务模块、测试与评测脚本  
相关架构：[Agentic RAG 分阶段施工文档](./agentic-rag-implementation-plan.md)

当前已完成范围覆盖 renderer IPC client、AI/RAG 服务、Pinia Store、Dexie 边界、全部 Vue SFC、Electron main/preload/worker、测试、评测与诊断脚本。运行源码已不再保留 `.js`；根目录仅保留 `vite.config.mjs`（引入 Tailwind 后改为 ESM，因 `@tailwindcss/vite` 是 ESM-only）、`eslint.config.js` 两个构建配置，以及不可编辑的第三方 `public/pdf-worker/pdf.worker.min.mjs`。

### 实施完成记录（2026-07-25）

- **[已验证]** `src/`、`electron/`、`scripts/` 与 `slash/` 没有 JavaScript 源文件；全部含脚本的 Vue SFC 使用 `lang="ts"`。
- **[已验证]** renderer、Electron 和 scripts 的专用 tsconfig 都在 `strict: true` 下设置 `allowJs: false`；测试命令只匹配 `.test.ts`，不会再静默接受新的 JavaScript 测试。
- **[已验证]** Electron 从 `dist_electron/` CommonJS 编译产物启动；`electron:build` 已生成 macOS arm64 应用、DMG 与 ZIP。禁用本机签名自动发现后的验证包能在隔离用户数据目录中启动。
- **[已验证]** `typecheck`、`lint:types`、`lint:core`、`test:ci`、renderer build 和 Electron build 均在收口阶段通过。
- **[已验证]** 无签名 `.app` 冒烟：主窗口创建成功，rag/note/chat 三个向量库均完成初始化，日志无错误；AI 生成所需的 `dist_electron/src/rag/**` 已随 asar 一同打包。

### 收口复检修正（2026-07-25）

首轮收口把「编译通过」误当成「运行通过」，`.app` 冒烟并未真正执行。复检时实跑安装包，发现并修复了 3 个只在运行期暴露的迁移回归：

1. **主进程启动即崩溃。** `electron/eval/obbase-real-eval-lib.ts` 通过 `require('../../scripts/rag-recall-probe-lib')` 跨目录取共享函数，而 `scripts/` 既不参与 Electron 编译也不进打包白名单。`main.ts` 在建窗前无条件加载该模块，正式包和 `electron:dev` 都会崩溃。修正：把 `isCorpusFile` / `stripObsidianSyntax` 下沉到 `electron/eval/obsidianCorpus.ts`，由 `scripts/rag-recall-probe-lib.ts` 反向再导出，恢复 `scripts/ → electron/` 的单向依赖。
2. **AI 生成 IPC 无法加载共享 RAG 模块。** `ipcHandlers.ts` 里的 `await import(pathToFileURL(...).href)` 被 tsc 在 CommonJS 目标下降级成 `require('file:///...')`，必然抛 `MODULE_NOT_FOUND`。修正：编译产物本身就是 CommonJS，改为按普通路径 `require()`。
3. **三处 LanceDB 默认导入取到 `undefined`。** `@lancedb/lancedb` 标记了 `__esModule` 却没有 `default` 导出，`import lancedb from` 经 `__importDefault` 后得到 `undefined`，`noteVector` / `chatVector` / `migration/storeAdapters` 初始化时报 `Cannot read properties of undefined (reading 'connect')`。修正：统一改为 `import * as lancedb from`。

三个问题都属于「类型检查全绿但运行必炸」，因此同步补了两道门禁（见下节），而不是只改代码。
### 门禁补齐（2026-07-25）

- **CI 现在执行类型检查。** `.github/workflows/ci.yml` 增加 `npm run typecheck`、`npm run lint:types` 与 `npm run build:electron`，与迁移计划「把类型检查纳入 CI」对齐。
- **`test:ci` 补上 11 个此前从未执行的测试文件。** 新增 `test:runtime`（Electron eval/migration/runtimePaths/worker + 三个评测辅助脚本）与 `test:editor`（AI Rewrite + renderer eval），门禁测试数从 761 增至 852。
- **`test:gate-coverage`** (`scripts/check-test-gate-coverage.ts`)：枚举仓库全部 `*.test.ts` / `*.spec.ts`，逐一比对 `test:ci` 展开后的 glob，出现未覆盖文件即失败。`slash/index.spec.ts` 是 tiptap 官方示例自带的 Cypress E2E 用例（项目未装 Cypress，`slash/` 也未被任何源码引用），已在脚本内登记豁免并写明原因。
- **`check:electron-bundle`** (`scripts/check-electron-bundle.ts`)：`build:electron` 的收尾步骤，扫描 `dist_electron` 全部 JS，校验相对 `require`/`import` 均可解析，并检出「`__esModule` 为真但无 `default` 导出」的默认导入。两条规则分别对应上节问题 1 和问题 3，均已用人为注入的坏样本验证过确实会失败。

- **[边界]** 需要真实语料、模型文件或 API 凭据的 RAG/Agent 质量评测仍应在发布前按产品评测流程运行；它们不属于语言迁移的编译、打包或兼容性验证。
- **[外部阻断]** 本机自动选择的 Apple Development 证书被 macOS 评估为已撤销（`CSSMERR_TP_CERT_REVOKED`），因此正式签名分发需在 Apple 开发者账户中换用有效的 Developer ID / Development 证书；这不影响无签名验证包的迁移运行检查。

---

## 0. 摘要与执行结论

本项目适合迁移到 TypeScript，但不适合一次性改写。推荐采用以下总策略：

1. **分支与工作树同时使用**：每个阶段建立短生命周期分支，并在独立 worktree 中施工；阶段验收后尽快合并，不维护长期巨型迁移分支。
2. **先引入类型系统，不先改变运行方式**：renderer 先利用 Vite 原生支持 TypeScript；Electron 先做 `checkJs/JSDoc` 与契约类型化，待独立编译链完成后再把运行文件改为 `.ts`。
3. **契约优先，叶子优先，入口最后**：先迁移 Evidence、RAG、IPC payload、笔记数据等契约和纯函数，再迁服务、Store、Vue 组件；`main/preload/worker` 最后切换。
4. **不全局切 ESM**：迁移期不在根 `package.json` 增加 `"type": "module"`，Electron 产物继续使用 CommonJS；当前 `src` 内的 ESM 边界保持兼容。
5. **类型迁移与行为升级分离**：除修复被类型检查明确揭示且已有测试覆盖的问题外，迁移 PR 不调整产品行为、数据库 schema、RAG 算法或 Agent 策略。
6. **以可运行安装包作为最终标准**：`vue-tsc`、单元测试和 renderer 构建通过仍不足以证明 Electron 迁移成功；主进程、preload、worker、原生依赖和安装包路径必须单独冒烟。

推荐分为九个阶段：

```mermaid
flowchart LR
    P0["P0 基线与协作隔离"] --> P1["P1 TS 工具链旁路接入"]
    P1 --> P2["P2 共享类型与 IPC 契约"]
    P2 --> P3["P3 纯模块与运行测试"]
    P3 --> P4["P4 Renderer 服务与 Store"]
    P4 --> P5["P5 Vue SFC"]
    P2 --> P6["P6 Electron 编译链与打包切换"]
    P6 --> P7["P7 Electron 业务模块迁移"]
    P5 --> P8["P8 脚本、严格化与灰度收口"]
    P7 --> P8
```

**推荐完成定义**：`src/` 与 `electron/` 的产品运行代码不再依赖未检查的 `.js`；Vue 业务组件使用 `<script setup lang="ts">`；IPC 有单一类型契约；Electron 从可复现的编译产物启动和打包；应用级 tsconfig 关闭 `allowJs`；现有测试、评测、开发模式和安装包冒烟全部通过。Vite、ESLint 等少量配置文件可以保留 JavaScript，但必须进入显式 allowlist。

### 0.1 粗略施工规模

下表是用于安排开发节奏的**初始估计，不是排期承诺**。应在 P3 完成两个真实试点后，用实际错误密度和迁移速度重新估算。

| 阶段 | 建议施工批次 | 相对风险 |
|---|---:|---|
| P0 基线 | 1 | 低 |
| P1 工具链 | 1–2 | 中 |
| P2 契约 | 2–4 | 中 |
| P3 纯模块 | 4–8 | 低至中 |
| P4 Renderer 状态层 | 6–10 | 高 |
| P5 Vue SFC | 8–15 | 中至高 |
| P6 Electron 编译与打包 | 3–5 | 最高 |
| P7 Electron 业务代码 | 8–14 | 高 |
| P8 脚本与收口 | 4–8 | 中 |

若以个人开发者持续兼顾功能迭代的方式执行，整个迁移更适合按数周到数月的持续工程管理，而不是压缩成一次短暂停更。

---

## 1. 标记、施工原则与禁止事项

### 1.1 标记约定

- **[已验证]**：已通过当前仓库文件、命令或代码调用关系确认。
- **[建议]**：本文推荐的施工方式，尚未实施。
- **[待验证]**：必须通过 typecheck、spike、测试或安装包验证确认。
- **[决策门]**：未完成该决策或验证前，不应进入依赖阶段。

### 1.2 施工原则

1. 一个 PR 只做一个清晰的迁移切片；机械重命名与业务逻辑改动不得混在同一提交。
2. 每次迁移都保留原测试语义；`.test.js` 改为 `.test.ts` 时，不顺手重写测试框架。
3. 外部输入、IPC、数据库、文件和模型输出一律先视为 `unknown`，通过 schema 或显式 narrowing 后再进入领域代码。
4. 类型声明不得成为第二套业务事实：已有 Zod schema 的工具输入优先 `z.infer`；无法共享运行 schema 时，必须用契约测试校验两端一致。
5. 不用大面积 `any`、`as unknown as` 或 `@ts-ignore` 换取“迁移完成”。必要豁免必须有原因、负责人和删除阶段。
6. 新增或已迁移的 TypeScript 文件从第一天使用 `strict`；渐进性由 `allowJs/checkJs` 控制，而不是把所有 TS 文件降为宽松模式。
7. Dexie schema、IPC channel 名、持久化 JSON 字段和工具返回字段在纯迁移阶段保持不变。
8. `main/preload/worker` 的编译入口切换必须独立成提交，确保可直接 revert。

### 1.3 本迁移明确禁止

- 不一次性把全部 `.js` 批量改名后再集中修错。
- 不在迁移期全局切换根包为 ESM。
- 不把 Electron 入口直接改为 `.ts` 后依赖运行时临时转译器发布产品。
- 不在生产包中依赖 `tsx/ts-node`；它们只可用于开发或测试。
- 不因 TypeScript 报错而修改现有数据库版本或清空用户数据。
- 不把 Electron 原生依赖、worker 或 preload 打进未经验证的单文件 bundle。
- 不以 IDE 无红线代替 `typecheck + test + build + packaged smoke`。

---

## 2. 当前基线与迁移难点

### 2.1 代码规模

**[已验证]** 当前仓库大致包含：

| 区域 | 当前数量 | 说明 |
|---|---:|---|
| `electron/**/*.js` | 145 | 包含 65 个测试文件 |
| `src/**/*.js` | 72 | 包含 17 个测试文件 |
| `src/**/*.vue` | 65 | 仅 `src/components/Text.vue` 已声明 `lang="ts"` |
| `scripts/**/*.js` | 41 | 约 1.2 万行，主要为 RAG 评测、诊断和报告脚本 |
| 独立 `.ts/.tsx/.d.ts` | 0 | 当前没有正式 TypeScript 工程配置 |

**[已验证]** 高冲突和高风险文件包括：

- `DocChatContent.vue`：约 2,100 行；
- `EditorCore.vue`：约 1,500 行；
- `AISettings.vue`：约 1,400 行；
- `docChatStore.js`：约 1,300 行；
- `noteStore.js`：约 1,200 行；
- `RagVector.js`：约 600 行；
- `electron/main.js`：约 500 行；
- 大型评测脚本和测试单文件可超过 800–1,400 行。

这些文件不能作为第一批迁移对象，应在其依赖类型稳定后单独迁移。

### 2.2 当前模块与构建边界

**[已验证]**：

- renderer 使用 Vue 3、Vite 5 和 ESM import/export，Vite 当前仅构建 `dist/`；
- Electron main、preload 和 worker 使用 CommonJS，根 `package.json` 的 `main` 指向 `electron/main.js`；
- `electron:dev` 直接执行 `electron .`，没有 Electron TypeScript 编译步骤；
- electron-builder 当前只明确收录 `dist` 与 `electron`；
- `src/rag`、`src/store`、`src/metrics`、`src/services/noteProposals` 通过局部 `package.json` 声明 `"type": "module"`；
- Electron AI 层存在从 CommonJS 动态导入 `src/rag/query` 和 `src/rag/citation` ESM 文件的跨边界调用；
- `main.js` 通过 `__dirname` 定位 preload、renderer `dist` 和 inference worker；`RagVector.js` 等还依赖原生 LanceDB 路径。

因此 renderer 和 Electron 必须采用不同的迁移节奏。renderer 可以直接让 Vite 处理 `.ts`；Electron 必须先建立编译输出、路径解析和打包清单。

### 2.3 类型价值最高的边界

**[已验证]** 当前类型收益最高的区域包括：

1. preload 暴露的 `window.electronAPI`：静态扫描约有 43 个 `ipcRenderer.invoke`，renderer 中约有 74 处直接调用；
2. AI/RAG 契约：`EvidenceItem`、`EvidenceState`、Ledger、工具参数、工具结果、stream 事件和 final guard；
3. 笔记与编辑器：Dexie 持久化对象、TipTap `JSONContent`、稳定 node ID 和 proposal；
4. 模型与 embedding：profile、manifest、worker request/response、LanceDB row；
5. Pinia Store：大量可空状态、异步流程和跨 Store 调用；
6. Vue 组件：props/emits/template ref 与 Element Plus 事件类型。

### 2.4 已有质量门

**[已验证]** 当前已存在并应沿用：

```text
npm run test:ci
npm run lint:core
npm run build
npm run electron:build
npm run eval:rag:baseline
npm run eval:rag:retrieval
npm run eval:rag:agentic
npm run eval:rag:agentic-rollup
npm run eval:rag:fallback
npm run eval:rag:corpus-access
npm run eval:perf
```

TypeScript 迁移只能扩展这些质量门，不能用一套新的最小测试替代现有回归体系。

---

## 3. 目标、非目标与完成定义

### 3.1 目标

1. 为 renderer、Electron、IPC、测试和评测脚本建立可维护的 TypeScript 工程边界。
2. 让 IPC request/response/event 在 preload、main 和 renderer 三端共享同一契约。
3. 让 Evidence/RAG、笔记、Agent 工具和数据库模型在编译期可验证。
4. 保持当前 CommonJS Electron 运行语义，避免迁移同时引入 ESM 风险。
5. 将类型检查纳入 CI，并禁止新增未受控类型债务。
6. 支持迁移期间持续开发新功能，不要求冻结整个产品数周。
7. 最终让应用运行源码具备严格类型检查和可追踪的少量豁免。

### 3.2 非目标

1. 不在本计划中重构 Chat / Grounded RAG / Agent 产品边界。
2. 不同时改用新的状态管理、数据库、编辑器或测试框架。
3. 不以迁移为由引入全局 Router、LangGraph 或新的 Agent 框架。
4. 不强制把 Vite、ESLint 等所有配置立即改成 TypeScript。
5. 不要求第一阶段开启 `noUncheckedIndexedAccess` 等最高强度选项；这些在收口阶段单独决策。
6. 不追求“零类型断言”；目标是断言集中、可解释、位于真实边界。

### 3.3 最终完成定义（Definition of Done）

以下条件必须同时满足：

- `src/` 运行时 `.js` 清零，Vue 业务组件全部使用 `lang="ts"`；
- `electron/` 运行时 `.js` 清零，生产运行的是 `dist_electron/` 编译产物；
- 测试与评测脚本已迁移，或进入有负责人和截止阶段的明确 JS allowlist；
- renderer 和 Electron 分别以 `strict: true` 通过 typecheck；
- 应用 tsconfig 对运行源码设置 `allowJs: false`；
- `window.electronAPI`、IPC channel、AI/RAG 关键契约没有重复手写的冲突版本；
- `npm run test:ci`、`npm run lint:core`、`npm run build` 全部通过；
- Electron 开发模式和正式安装包均完成主窗口、preload、AI 流式事件、RAG、worker、MCP 的冒烟；
- RAG/Agent 关键基线没有因纯类型迁移发生不可解释退化；
- 没有未经登记的 `@ts-ignore`，新增 `any` 数量为零；
- 根包是否切 ESM另行决策，不作为本次 TypeScript 完成条件。

---

## 4. 推荐工程结构与工具链

### 4.1 配置拆分

**[建议]** 建立以下配置，而不是用一个 tsconfig 同时覆盖浏览器与 Node：

```text
tsconfig.base.json
tsconfig.renderer.json
tsconfig.electron.json
tsconfig.scripts.json
tsconfig.type-tests.json
src/env.d.ts
src/types/
shared/contracts/            # 进入 Electron 编译阶段后启用
dist_electron/               # 生成目录，不提交
```

推荐职责：

- `tsconfig.base.json`：`strict`、`noImplicitOverride`、一致的大小写和 source map 基础设置；
- `tsconfig.renderer.json`：`module: ESNext`、`moduleResolution: Bundler`、DOM lib、`vite/client`、Vue SFC；
- `tsconfig.electron.json`：Node/Electron lib，输出 CommonJS 到 `dist_electron`；
- `tsconfig.scripts.json`：Node 环境，供评测与维护脚本使用；
- `tsconfig.type-tests.json`：只做 `noEmit`，包含契约正反例。

迁移初期建议：

```text
strict: true
allowJs: true
checkJs: false
skipLibCheck: true
noEmit: true                 # renderer / 初期 Electron 检查
```

收口阶段再逐域启用或评估：

```text
allowJs: false
noUncheckedIndexedAccess: true
exactOptionalPropertyTypes: true
useUnknownInCatchVariables: true
```

### 4.2 新增开发依赖

**[建议]** 最小集合：

- `typescript`；
- `vue-tsc`；
- `@types/node`；
- `tsx`，仅用于 Node 测试和开发脚本执行；
- `typescript-eslint`；
- `eslint-plugin-vue` 与 `vue-eslint-parser`。

第三方 `@types/*` 不应一次性猜测安装，应由实际 typecheck 缺口驱动。优先使用依赖自带类型，确实缺失时再增加局部声明或社区类型包。

### 4.3 推荐 npm 命令

**[建议]** 最终形成：

```text
typecheck
typecheck:renderer
typecheck:electron
typecheck:scripts
test:types
build:renderer
build:electron
build
electron:dev
electron:build
```

其中：

- `typecheck` 聚合所有 typecheck，不产生文件；
- `build:electron` 生成 `dist_electron`；
- `build` 同时构建 renderer 与 Electron；
- `electron:dev` 并行运行 Vite、Electron 编译 watch，并在两个入口都 ready 后启动 Electron；
- `.test.ts` 使用 `tsx --test` 或等价的预编译 Node test 路径，继续保留 Node 原生测试语义。

### 4.4 类型与运行时 schema 的权威关系

推荐规则：

| 数据来源 | 运行时权威 | TypeScript 来源 |
|---|---|---|
| Agent 工具输入 | Zod schema | `z.infer<typeof Schema>` |
| IPC 内部 request/response | 中央 IPC contract + 必要的边界校验 | contract map |
| 外部 MCP 请求 | MCP/Zod/JSON schema | 从 schema 推导或 `satisfies` 校验 |
| Dexie 数据 | 数据库 schema + migration | `Table<Entity, Key>` 与持久化 DTO |
| TipTap 文档 | TipTap schema | `JSONContent` + 项目 attrs 扩展 |
| 模型 JSON 输出 | parser/schema | schema 推导后的领域类型 |
| LanceDB/Arrow row | 实际 row validator/normalizer | `RawRow` → `NormalizedRow` |

不允许一端改 Zod 字段、另一端只改 interface 而没有契约测试。

---

## 5. 分支、worktree 与持续开发策略

### 5.1 推荐工作方式

**[建议]** 不创建一个持续数月的 `typescript-migration` 巨型分支。使用一个独立 worktree，但每阶段创建短分支：

```text
refactor/ts-p0-baseline
refactor/ts-p1-toolchain
refactor/ts-p2-contracts
refactor/ts-p3-pure-modules
refactor/ts-p4-renderer-state
refactor/ts-p5-vue
refactor/ts-p6-electron-build
refactor/ts-p7-electron-runtime
refactor/ts-p8-strictness
```

首次可以这样建立工作树：

```bash
git worktree add ../aidoc-ts -b refactor/ts-p0-baseline main
```

每个阶段合并后，在该 worktree 中同步 `main` 并切换到下一短分支。这样既保留目录隔离，也避免长期分支积累大量冲突。

### 5.2 合并纪律

- 单 PR 推荐 5–20 个相关文件；超大 Vue/Store 文件一文件一 PR 也可以。
- `noteStore`、`docChatStore`、`main`、`preload`、`RagVector` 迁移时设置短期冲突冻结窗口。
- 功能分支若必须修改正在迁移的文件，优先先合并迁移 PR，再基于 TS 版本开发功能。
- 每阶段至少每天同步一次主分支；禁止最后统一解决数周冲突。
- 文件重命名提交尽量不做格式化，以保留 Git rename detection 和 blame。

### 5.3 开始迁移前的仓库条件

1. 当前功能改动已经提交；
2. 工作树干净；
3. 记录基线 commit；
4. `test:ci/lint/build` 通过；
5. 至少完成一次当前正式包冒烟；
6. 对大型在研功能约定文件所有权。

---

## 6. 阶段 P0：基线冻结与迁移清单

### 6.1 目标

建立可比较、可回滚的迁移起点，冻结行为基线和文件迁移顺序。

### 6.2 前置条件

- 当前功能分支已经合并或明确排除；
- 当前工作树无未提交实现；
- 能运行现有 Node、Vite 和 Electron 工具链。

### 6.3 涉及模块与职责

- `package.json`：只记录现有命令，不在本阶段切换入口；
- CI 配置（如存在）：保存现有质量门；
- `DOCS/next/`：记录基线、豁免和迁移 ownership；
- 评测报告目录：保存迁移前 RAG/Agent 指标。

### 6.4 数据模型/API/IPC 变更

无。P0 不修改运行契约。

### 6.5 详细实施步骤

1. 记录基线 commit、Node/npm/Electron 版本和操作系统。
2. 运行并保存 `test:ci`、`lint:core`、`build` 结果。
3. 构建当前 Electron 安装包，冒烟 main/preload/worker/RAG/MCP。
4. 运行稳定且成本可接受的 RAG/Agent 评测，保存摘要和配置 fingerprint。
5. 生成迁移 inventory：文件、行数、owner、风险、依赖层、目标阶段。
6. 为 `any/@ts-ignore` 建立零基线，后续只允许显式登记。
7. 标记五个冲突热点：`noteStore`、`docChatStore`、`EditorCore`、`main/preload`、`RagVector`。

### 6.6 测试与评估

```text
npm run test:ci
npm run lint:core
npm run build
npm run electron:build
```

至少手工验证：启动、打开笔记、编辑保存、重启恢复、三种聊天模式、RAG 索引、Agent 工具事件、MCP 状态、模型 worker 初始化。

### 6.7 验收条件

- 有可引用的基线 commit 和测试结果；
- inventory 覆盖 `src/electron/scripts`；
- 每个高风险文件有目标阶段；
- 未修改运行逻辑。

### 6.8 回滚与兼容

本阶段只有文档与记录，可直接 revert。

### 6.9 风险与未决问题

- **[待验证]** 正式包当前是否已覆盖 Electron→`src` 动态导入路径；若没有，必须先记录为既有问题，不能把它误归因于 TS。
- **[决策门]** 明确需要支持的打包平台：仅 macOS，还是同时 Windows/Linux。

---

## 7. 阶段 P1：TypeScript 工具链旁路接入

### 7.1 目标

加入 TypeScript、Vue typecheck 和 TS lint 能力，但不改变任何生产入口和运行文件。

### 7.2 前置条件

- P0 验收；
- lockfile 可正常更新；
- Node 版本满足当前 `>=20` 要求。

### 7.3 涉及模块与职责

- `package.json` 与 lockfile：依赖和 typecheck 命令；
- `tsconfig.base.json`、`tsconfig.renderer.json`、初期 `tsconfig.electron.json`；
- `src/env.d.ts`：Vite、Vue、静态资源和 `window.electronAPI` 临时入口；
- `eslint.config.js`：识别 TS 与 Vue，但保持现有 JS 规则；
- `.gitignore`：忽略 `dist_electron`、tsbuildinfo 与覆盖率产物。

### 7.4 契约变更

不改变 IPC 和业务数据。`src/env.d.ts` 初期可以给 `electronAPI` 一个最小占位类型，但不得长期使用 `any`；P2 必须替换。

### 7.5 详细实施步骤

1. 增加并锁定 TypeScript、`vue-tsc`、`tsx`、Node types 和 TS ESLint 依赖。
2. 建立 base/renderer/electron 配置；renderer 先 `noEmit`。
3. 保持 `allowJs: true`、`checkJs: false`，确保旧 JS 不产生海量阻塞错误。
4. 将现有 `Text.vue` 纳入 Vue typecheck，新增一个极小的 TS smoke module 验证 alias 和 test runner。
5. 添加 `typecheck:renderer`、`typecheck:electron` 和聚合 `typecheck`。
6. 将 typecheck 加入 CI，但仅在配置和 smoke 样例稳定后设为 required。
7. 记录第三方缺失类型，不在本阶段用全局声明把所有库抹成 `any`。

### 7.6 测试与评估

- `npm run typecheck`；
- 原 `test:ci/lint/build`；
- Vite dev server 启动；
- TS smoke test 由 Node test runner 执行。

### 7.7 验收条件

- TS 文件、Vue `lang="ts"` 和 `.test.ts` 均可被工具链识别；
- 生产入口仍是原 JS；
- 现有构建产物无变化；
- CI 能稳定复现 typecheck。

### 7.8 回滚与兼容

移除新增依赖、配置和脚本即可；不涉及运行时回滚。

### 7.9 风险与未决问题

- **[待验证]** 选择与 Vue 3.5、Vite 5 和 Electron 32 相容的 TypeScript/`vue-tsc` 版本并固定。
- 初期 `skipLibCheck: true` 是第三方兼容措施，不代表可以忽略项目自身声明错误。

---

## 8. 阶段 P2：共享领域类型与 IPC 契约

### 8.1 目标

先解决最有价值的跨进程与跨模块契约，使后续迁移不再重复猜测对象形状。

### 8.2 前置条件

- P1 typecheck 稳定；
- 当前 IPC channel 和 AI/RAG schema 已冻结；
- 明确哪些对象可通过 structured clone。

### 8.3 涉及模块与职责

建议新增：

```text
src/types/ids.ts
src/types/note.ts
src/types/editor.ts
src/types/ai.ts
src/types/evidence.ts
src/types/proposal.ts
src/types/ipc.ts
src/env.d.ts
```

现有对照模块：

- `electron/preload.js`；
- `electron/aiGeneration/ipcHandlers.js`；
- `src/services/aiGeneration/ipcClient.js`；
- `src/services/knowledgeRetrieval/ipcClient.js`；
- `electron/aiGeneration/tools/evidenceContracts.js`；
- `src/store/noteStore.js` 与 proposal store。

### 8.4 数据模型/API/IPC 变更

**[建议]** 建立中央 contract map：

```ts
type InvokeContract = {
  'aiGeneration:generate': { request: GenerateRequest; response: GenerateResult }
  'aiGeneration:stream': { request: StreamRequest; response: { requestId: string } }
  'knowledgeRetrieval:grounded': { request: GroundedRequest; response: GroundedResult }
  // 其余 channel 逐项登记
}

type EventContract = {
  'aiGeneration:chunk': AiChunkEvent
  'aiGeneration:tool-call': ToolCallEvent
  'aiGeneration:tool-result': ToolResultEvent
  'aiGeneration:done': AiDoneEvent
  'aiGeneration:error': AiErrorEvent
}
```

同时定义 `ElectronAPI`，由 `Window` 全局声明引用。类型只描述现有 API，不在本阶段改 channel 名或 preload 结构。

### 8.5 详细实施步骤

1. 从稳定 ID、Note、TipTap JSON、AI profile、Evidence、Tool result 开始定义领域类型。
2. 明确持久化 DTO 与 UI view model 的区别，例如 `StoredNote`、`NoteTreeItem`、`OpenNote` 不共用一个宽泛对象。
3. 为每个 IPC channel 记录 request/response/event，不允许 `Record<string, any>`。
4. 用 `satisfies ElectronAPI` 检查 preload 暴露对象；preload 仍可保持 JS 并通过 JSDoc import type 接入。
5. renderer IPC client 改为泛型包装，业务 Store 不再直接猜测 response 结构。
6. Zod 工具 schema 使用 `z.infer`；Evidence 等已有运行 normalization 的对象增加 type-level contract test。
7. 增加 structured-clone type：禁止函数、Vue Proxy、Error 实例等直接进入 IPC payload。
8. 为 nullable 与 optional 字段写清语义，尤其是 `null`、缺失和空数组不能互换的地方。

### 8.6 测试与评估

- type-level 正例/反例，反例使用 `@ts-expect-error`；
- preload API key 与 contract map 的一致性测试；
- IPC serializer 运行测试；
- AI/RAG 工具结果和 Evidence snapshot 契约测试；
- 全量现有测试。

### 8.7 验收条件

- `window.electronAPI` 不再是全局 `any`；
- AI/RAG/Note/Proposal 的核心对象有单一命名；
- 新增 IPC channel 必须先登记 contract；
- 没有运行行为或 channel 名变化。

### 8.8 回滚与兼容

类型层可独立 revert；运行时 schema 和 payload 未改变。

### 8.9 风险与未决问题

- **[决策门]** 类型契约放在 `src/types` 仅供编译使用，还是建立可被两进程构建的 `shared/contracts`；P6 前必须确定最终位置。
- **[建议]** 初期使用 type-only `src/types`，避免 CommonJS Electron 在编译链建立前运行时加载 `.ts`。

---

## 9. 阶段 P3：纯函数、叶子模块与 TypeScript 测试

### 9.1 目标

用低运行风险模块验证真实迁移节奏、测试执行和 import 规则。

### 9.2 前置条件

- P2 核心类型可用；
- `.test.ts` runner 稳定；
- 约定文件重命名与格式化规范。

### 9.3 涉及模块与迁移顺序

优先候选：

- `src/rag/chunking/contentHash.js`、`tokenEstimate.js`；
- `src/rag/editing/blockMatch.js`；
- `src/rag/nodes/stableNodeIds.js`、`nodeIndex.js`；
- `src/metrics/evidenceMetrics.js`、`proposalMetrics.js`；
- renderer IPC client 和 proposal executor 中的纯 helper。

暂不迁移大型 Store、Vue 组件和 Electron 入口。`src/rag/query/standalone.js`、`expand.js` 与 `src/rag/citation/grounding.js` 当前被 Electron 运行时动态导入，必须等 P6 建立共享编译边界后再改扩展名；不能把它们当作普通 renderer 叶子提前迁移。

### 9.4 契约变更

- 输入由隐式对象变为明确参数类型；
- 输出结构保持字段兼容；
- 哈希、citation、node ID 和 query 结果必须保持字节级/深相等行为。

### 9.5 详细实施步骤

1. 每次选择一个依赖叶子，先跑原测试。
2. `.js` 与对应测试在同一提交改为 `.ts`。
3. 将隐式 `undefined`、动态对象和数组索引显式化。
4. 外部数据使用 `unknown`，内部纯函数尽量消除可空分支。
5. 保持原 export 名、参数顺序和返回 shape。
6. 避免全文件自动格式化；让 diff 聚焦类型变化。
7. 每个批次记录新增类型断言和理由。

### 9.6 测试与评估

- 原模块单元测试；
- hashing、citation、chunking 和 stable node snapshot；
- ESM/CJS contract test；
- `typecheck + test:rag + test:metrics + build`。

### 9.7 验收条件

- 至少一条从 TS 源码到测试和 renderer build 的完整路径已证明；
- 纯模块输出无行为差异；
- 新 TS 文件在 strict 下无豁免；
- 形成可复用的迁移 PR 模板。

### 9.8 回滚与兼容

每个叶子模块独立提交，可按文件回滚；保留相同 export，调用方无需同步大改。

### 9.9 风险与未决问题

- Node ESM 测试会受到局部 `package.json` 边界影响；改扩展名时必须同时验证 Node test 与 Vite。
- `JSON.stringify`、对象属性枚举顺序和 hash 输入不能被“类型清理”改变。

---

## 10. 阶段 P4：Renderer 服务、Pinia 与 Dexie

### 10.1 目标

迁移 renderer 的业务服务和状态层，让 Vue 组件获得可靠的 Store 与 IPC 类型。

### 10.2 前置条件

- P2 契约稳定；
- P3 已验证 ESM TS 测试路径；
- Dexie 数据模型和 TipTap 内容类型已定义。

### 10.3 涉及模块与推荐顺序

1. `src/services/aiGeneration`、`knowledgeRetrieval`、`noteProposals`；
2. `ragResultFormatting`、`globalStore`、`settingsStore`、`promptStore`；
3. `ragStore`、proposal store/repository、overview/tag/search store；
4. `aiChatStore`；
5. `noteStore`；
6. `docChatStore` 最后。

### 10.4 数据模型/API 变更

**[建议]** 为每个 Dexie DB 建立显式类与 Table：

```ts
class NotesDatabase extends Dexie {
  notes!: Table<StoredNote, string>
  nodeIndex!: Table<NodeIndexRecord, string>
  nodeIdMigrations!: Table<NodeIdMigrationRecord, number>
}
```

约束：

- 不修改现有 `db.version(...)`；
- `boolean` 与 IndexedDB 索引代理字段继续区分；
- 读取旧记录时用 normalization，不假设历史数据自动符合新 interface；
- Vue reactive 对象通过 IPC 前继续转 plain data。

### 10.5 详细实施步骤

1. 先迁 IPC client，给 Store 提供稳定返回类型。
2. 为每个 Store 写 state、computed、action 的公开类型，不导出内部 Dexie 实例。
3. 将错误捕获变量作为 `unknown` 处理，统一提取 error message。
4. 将计时器类型写为 `ReturnType<typeof setTimeout/setInterval>`，避免 Node/DOM 冲突。
5. 将 `JSON.parse`、localStorage 和 Dexie 读取结果通过 normalizer。
6. `noteStore` 单独迁移：TipTap JSON、稳定节点、数据库 transaction 和 Store ref 分批提交。
7. `docChatStore` 单独迁移：模式 union、message union、tool-call state、Evidence 与 proposal 分批提交。
8. 在大型 Store 内先提取纯 helper，再迁 Store 本体，降低单文件类型噪声。

### 10.6 测试与评估

- fake-indexeddb 下的 repository、迁移和回滚测试；
- IPC abort/listener cleanup；
- Chat / Grounded RAG / Agent 三模式 Store 测试；
- 笔记创建、编辑、复制、删除、回收站与稳定 node ID；
- `typecheck:renderer`、`test:ci`、`build`。

### 10.7 验收条件

- Store API 不再向组件泄漏 `any`；
- Dexie key、持久化 DTO 和 UI model 可区分；
- `noteStore/docChatStore` strict 通过；
- 用户现有数据库无需升级或清空；
- 三种聊天模式行为保持一致。

### 10.8 回滚与兼容

- 文件级迁移保持相同 Store id 和导出名；
- 不提升 Dexie version，因此回滚到 JS 版本仍能读取数据；
- 大型 Store 切换各自独立提交。

### 10.9 风险与未决问题

- Pinia setup store 的 ref 自动解包容易造成“声明类型”和组件实际读取类型不一致。
- TipTap attrs 扩展需要 module augmentation；不得把文档整体降成 `any`。
- 历史 IndexedDB 记录可能缺字段，interface 不能代替运行时兼容代码。

---

## 11. 阶段 P5：Vue 单文件组件迁移

### 11.1 目标

让 Vue template、props、emits、refs 和 Store 调用进入 `vue-tsc` 覆盖。

### 11.2 前置条件

- P4 Store 与 service 类型稳定；
- Element Plus、TipTap、router 和静态资源声明可用；
- Vue lint/typecheck 已进入 CI。

### 11.3 迁移顺序

1. 无状态展示组件和小型设置组件；
2. 只有 props/emits 的业务子组件；
3. Sidebar、搜索、笔记信息区；
4. AI 历史、状态栏和 proposal UI；
5. Editor 子组件；
6. `AISettings.vue`；
7. `EditorCore.vue`；
8. `DocChatContent.vue` 最后。

### 11.4 组件契约变更

- `defineProps`、`defineEmits`、slot 和 expose 使用明确类型；
- 组件事件与 Store action 参数共享类型；
- DOM/Element Plus 事件明确区分 `Event`、`MouseEvent` 和组件值；
- template ref 使用组件实例或 HTMLElement 类型，不用全局 `any`。

### 11.5 详细实施步骤

1. 每个组件先盘点 props、emits、refs、watch 和外部 Store。
2. 增加 `lang="ts"`，先解决公开边界，再解决内部局部变量。
3. 对 nullable DOM ref 使用守卫，不用非空断言覆盖生命周期问题。
4. 对动态组件、第三方组件 expose 建立局部最小接口。
5. 复杂 composable 先提取到 `.ts` 并单测，再缩小 SFC script。
6. `EditorCore` 需要单独声明 TipTap commands/storage/extension options augmentation。
7. `DocChatContent` 需要为模式、message、tool trace、proposal 和 evidence 建立 discriminated union。
8. 每批迁移执行 template typecheck，不能只运行 Vite build。

### 11.6 测试与评估

- `vue-tsc --noEmit`；
- 组件现有测试和必要的交互 smoke；
- 浏览器/桌面 UI 冒烟：笔记编辑、菜单、AI 模式切换、工具 trace、proposal 确认；
- 生产 renderer build。

### 11.7 验收条件

- 所有业务 Vue 组件使用 TypeScript；
- template 无隐式不存在属性；
- 组件 props/emits 无 `any`；
- 大型组件行为无回归。

### 11.8 回滚与兼容

逐组件提交；对超大组件保留一次可独立 revert 的迁移提交，不与 UI 重构混合。

### 11.9 风险与未决问题

- Vue template 类型错误可能揭示真实运行 bug，修复必须单独提交并说明行为差异。
- 第三方组件类型不完整时优先写窄 adapter，不创建覆盖整个模块的宽泛 `declare module`。

---

## 12. 阶段 P6：Electron 编译链、路径与打包入口

### 12.1 目标

建立可发布的 Electron TypeScript 编译产物，并在不迁完整业务代码前证明 main/preload/worker/原生依赖链路。

### 12.2 前置条件

- P1/P2 完成；
- P0 的开发和正式包冒烟脚本可重复；
- 明确目标平台；
- 已盘点所有 `__dirname`、worker、动态 import 和 native module 路径。

### 12.3 推荐技术选择

**[建议]** 使用 TypeScript 编译为 CommonJS、保持多文件结构并输出到 `dist_electron/`，不在首轮引入 Electron 全量 bundling。原因是当前存在：

- LanceDB 等原生依赖；
- worker 独立入口；
- 基于 `__dirname` 的资源定位；
- CommonJS 与局部 ESM 混合；
- Electron main/preload 的安全边界。

**[不建议]** 首轮同时迁到 `electron-vite` 或把 main 打为单 bundle。未来可以单独评估，但不应与语言迁移耦合。

### 12.4 涉及模块与职责

- `tsconfig.electron.json`：emit 配置；
- `package.json`：`main`、build files、dev/build scripts；
- `electron/main`、`preload`、`inferenceWorker`：多入口；
- `electron/runtimePaths`（建议新增）：统一 renderer、preload、worker、model/native 路径；
- 当前 Electron→`src/rag` 动态 import：迁移为可被两侧构建的共享模块；
- source map 与 crash stack 路径。

### 12.5 数据/API/IPC 变更

IPC channel 和 payload 不变。仅改变 Electron 运行文件的物理位置：

```text
开发/生产入口：dist_electron/electron/main.js
preload：dist_electron/electron/preload.js
worker：dist_electron/electron/inference/inferenceWorker.js
共享编译模块：dist_electron/shared/...
renderer：dist/index.html
```

最终路径可由 spike 调整，但必须在 contract test 中固定。

### 12.6 详细实施步骤

1. 建立 Electron `noEmit` typecheck，先覆盖少量入口依赖。
2. 建立 `dist_electron` emit，并保留 CommonJS 输出。
3. 把 Electron 与 renderer 共同使用的纯 RAG/query/citation 模块迁到 `shared/` 或等价编译边界；禁止 Electron 运行时继续穿透 renderer 源目录。
4. 新增 `runtimePaths`，分别处理 source/dev、compiled dev 和 packaged 三种环境。
5. 编译 main、preload 和 worker，验证输出目录结构。
6. 调整开发脚本：Vite ready + Electron compiler ready 后才启动应用。
7. 单独提交 `package.json.main` 与 electron-builder `files` 切换。
8. 在正式包内验证 `dist`、preload、worker、LanceDB 和模型资源路径。
9. 验证 source map 能把 main/worker 异常映射回 TS 源码。
10. 旧 `electron/main.js` 入口只保留到新安装包验收；之后删除，避免双实现漂移。

### 12.7 测试与评估

新增必须覆盖：

- 编译产物存在性和入口解析；
- preload 被实际加载且 `window.electronAPI` 完整；
- inference worker 能启动、发消息和退出；
- LanceDB/native 模块能加载；
- Electron→共享模块 import 正常；
- 开发模式和正式包均能加载 renderer；
- 安全测试仍确认 context isolation、navigation 和 permission 策略。

同时运行：

```text
npm run typecheck:electron
npm run build:electron
npm run test:ci
npm run electron:build
```

### 12.8 验收条件

- 开发模式不依赖 `ts-node/tsx` 执行生产入口；
- 正式包只运行已构建 JS；
- main/preload/worker/native dependency 全部冒烟通过；
- IPC 与安全策略无变化；
- Electron 编译产物不提交到 Git。

### 12.9 回滚与兼容

- `main` 与 builder files 的切换单独提交，可直接 revert 回 `electron/main.js`；
- 不改变用户数据库和配置目录；
- 正式发布前保留上一可用安装包。

### 12.10 风险与未决问题

- **[决策门]** `shared/` 的物理位置与双端编译方式必须通过最小 spike 决定。
- **[待验证]** CommonJS emit 对当前动态 import、AI SDK 和 ESM-only 依赖的实际行为。
- **[待验证]** macOS 之外的平台资源路径和原生包布局。
- 这是全迁移中风险最高的单一阶段，禁止与业务功能发布捆绑。

---

## 13. 阶段 P7：Electron 业务模块与入口迁移

### 13.1 目标

在已验证的编译链上逐域把 Electron 业务代码迁为 TypeScript，最后迁 main/preload。

### 13.2 前置条件

- P6 安装包通过；
- IPC contract 已稳定；
- native/worker 路径已有自动检查。

### 13.3 推荐迁移顺序

1. 纯 contract/normalizer：model options、final guard、Evidence contracts；
2. AI/RAG 纯算法：assessment、ledger、query preparation、retrieval metrics；
3. embedding、index profile、migration helper；
4. knowledge service、security、MCP helper；
5. Agent tools 和 grounded retrieval；
6. profile adapter、generation client、IPC handler；
7. inference client/manager/worker；
8. `RagVector`、note/chat vector store；
9. `preload`；
10. `main` 最后。

### 13.4 类型契约重点

- AI SDK tool generic、`onStepFinish`、tool-call/result union；
- Zod input 与 tool execute 输出；
- Arrow/LanceDB raw row 和 normalized row；
- worker request/response/error discriminated union；
- MCP external request 与 proposal bridge；
- `BrowserWindow | null`、AbortSignal 和 listener cleanup；
- Electron IPC event sender 的信任校验。

### 13.5 详细实施步骤

1. 每个目录先迁纯函数和测试，再迁状态类和 IO adapter。
2. CommonJS `require` 可在过渡期保留；只在模块已完整验证时转换为 TS import。
3. 对 ESM-only 依赖保留动态 import adapter，不全局切模块系统。
4. 所有 row/file/env/model 输出先 normalize，避免用 interface 假定真实性。
5. `preload` 使用 `satisfies ElectronAPI`，事件订阅统一返回 unsubscribe。
6. `ipcHandlers` 用 channel contract 约束 payload/result，并保持 sender/abort 安全逻辑。
7. `RagVector` 单独迁移，重点验证 schema、native type、Arrow number 和资源目录。
8. `main` 最后迁移，只做类型和编译入口适配，不顺手拆文件或改生命周期。

### 13.6 测试与评估

- 每个 Electron 子域原测试；
- `test:security`、`test:mcp`、`test:ai-generation`、`test:rag-retrieval`；
- worker protocol test；
- index rebuild 和旧 sidecar 兼容；
- dev 与 packaged smoke；
- RAG/Agent 评测对比 P0 基线。

### 13.7 验收条件

- `electron/` 生产源码全部进入 TypeScript check；
- main/preload/worker 从编译产物运行；
- 无未经登记的 `any/@ts-ignore`；
- native、worker、MCP、AI stream 和 abort 正常；
- 评测差异在既定容差内或有非迁移原因说明。

### 13.8 回滚与兼容

按目录和入口分提交；P6 的旧入口切换提交仍是最终兜底。任何持久化格式保持不变，因此运行版本可回退。

### 13.9 风险与未决问题

- AI SDK 类型升级可能暴露依赖版本耦合，迁移阶段不得顺手升级主版本。
- 原生依赖类型声明可能与运行 row 不一致，应信任 normalization 和测试，而非直接断言。
- `main` 的大量 IPC 注册适合后续拆分，但拆分应作为迁移后的独立重构。

---

## 14. 阶段 P8：评测脚本、严格化、灰度与收口

### 14.1 目标

迁移开发脚本，关闭 JS 兼容口，提升严格度，并以真实安装包完成发布收口。

### 14.2 前置条件

- P5 与 P7 完成；
- 产品运行代码已全部由 TS 覆盖；
- 基线和灰度检查可重复执行。

### 14.3 涉及模块

- `scripts/` 的 41 个 RAG/诊断/报告脚本；
- 根级维护脚本；
- 所有 tsconfig 与 ESLint 配置；
- CI、electron-builder 和 release 流程；
- JS allowlist。

### 14.4 契约与配置变更

- `src/electron` 应用配置切换为 `allowJs: false`；
- `scripts` 可暂时有独立 `allowJs` 窗口，但最终应清零或进入永久配置 allowlist；
- `noUncheckedIndexedAccess` 与 `exactOptionalPropertyTypes` 分域开启；
- 任何保留 JS 必须说明为什么不属于应用迁移范围。

### 14.5 详细实施步骤

1. 先迁评测库，再迁 CLI 入口，最后迁大型 agentic/retrieval 脚本。
2. 保持 CLI 参数、退出码、输出 JSON/Markdown schema 和文件名不变。
3. 为报告 schema、manifest、progress、records 建立类型与运行验证。
4. 在 `src`、`electron` 分别关闭 `allowJs`。
5. 清理临时 `.d.ts`、重复 interface、无 owner 豁免和失效 package 边界。
6. 分批开启更严格选项，每个选项单独 PR，禁止一次制造数百个不可审查修复。
7. CI 强制 `typecheck + lint + test:ci + build`。
8. 候选版本先 dogfood，再发布给更广范围；比较 crash、IPC error、RAG/Agent 指标和启动时间。
9. 更新开发文档、贡献指南和新文件模板：新运行代码默认 TS。

### 14.6 测试与评估

- 所有 typecheck；
- `test:ci`；
- 所有评测脚本的 schema/fixture 回归；
- renderer 与 Electron production build；
- 正式安装包 smoke；
- P0 对比：启动、内存、RAG、Agent、worker、MCP、错误率。

### 14.7 验收条件

- 达到第 3.3 节完成定义；
- JS allowlist 为空或仅包含认可的构建配置；
- 迁移文档中的临时决策已关闭；
- 新功能开发不再新建未检查 JS；
- 至少一个灰度周期没有 TS 编译链相关 P0/P1 问题。

### 14.8 回滚与兼容

- 严格选项按独立提交回滚，不回滚已经稳定的 TS 文件；
- 发布回滚使用上一安装包；
- 无数据库 schema 变化，因此数据保持兼容。

### 14.9 风险与未决问题

- 大型评测脚本迁移可能改变 JSON 序列化细节，必须做 golden comparison。
- `exactOptionalPropertyTypes` 会影响大量 IPC 与持久化 DTO，应在 schema 明确后启用。

---

## 15. 跨阶段质量门与验收矩阵

| 质量门 | P1 | P2–P3 | P4–P5 | P6–P7 | P8 |
|---|---:|---:|---:|---:|---:|
| `typecheck:renderer` | 必须 | 必须 | 必须 | 必须 | 必须 |
| `typecheck:electron` | smoke | 必须 | 必须 | 必须 | 必须 |
| `typecheck:scripts` | 可选 | 可选 | 可选 | 建议 | 必须 |
| `test:ci` | 必须 | 必须 | 必须 | 必须 | 必须 |
| `lint:core` / TS+Vue lint | 必须 | 必须 | 必须 | 必须 | 必须 |
| renderer production build | 必须 | 必须 | 必须 | 必须 | 必须 |
| Electron dev smoke | 无变化 | 抽样 | 抽样 | 每批 | 必须 |
| Electron packaged smoke | 基线 | 里程碑 | 里程碑 | 每次入口变更 | 必须 |
| RAG/Agent 评测 | 基线 | 契约批次 | Store 收口 | Electron 收口 | 最终对比 |
| DB 兼容验证 | 基线 | 无变化 | 必须 | 必须 | 必须 |

### 15.1 每个迁移 PR 的最小清单

- [ ] 迁移范围单一且可回滚；
- [ ] 没有顺手业务重构；
- [ ] 原测试已迁移并通过；
- [ ] strict typecheck 通过；
- [ ] 无新增未登记 `any/@ts-ignore`；
- [ ] public export、IPC、持久化 shape 未改变；
- [ ] 文件重命名可被 Git 识别；
- [ ] 若触及 Electron 路径，已运行对应 smoke；
- [ ] 若触及 RAG/Agent，已运行对应评测或说明为何不需要。

---

## 16. 风险清单与控制措施

| 风险 | 影响 | 控制措施 |
|---|---|---|
| CommonJS/ESM 混用 | Electron 启动或动态 import 失败 | 不全局切 ESM；建立 adapter；单独 package smoke |
| Electron 编译后路径变化 | preload、worker、renderer、模型资源找不到 | `runtimePaths`；dev/compiled/packaged 三环境测试 |
| native 模块被错误打包 | LanceDB/ONNX 加载失败 | 首轮不 bundle；保留 external/native 资源策略 |
| IPC 两端类型漂移 | 编译通过但运行 payload 不兼容 | 单一 contract map + preload `satisfies` + runtime schema |
| Vue/Pinia 自动解包误判 | UI 运行错误或类型断言泛滥 | Store 先迁、组件后迁；组件公开类型测试 |
| Dexie 历史数据不符合 interface | 老用户启动失败 | 读取 normalization；不改 schema；fixture 覆盖旧记录 |
| TipTap 扩展 attrs 缺类型 | 编辑器被降级为 `any` | module augmentation + 最小 adapter |
| 大文件迁移冲突 | 功能开发阻塞、blame 丢失 | worktree + 短分支 + 冻结窗口 + 不混格式化 |
| 类型断言掩盖真实问题 | 形式完成、风险不降 | 豁免 ledger；新增 any=0；阶段 P8 清零 |
| 测试 runner 改变语义 | 测试遗漏或 ESM 行为不同 | 保持 Node test，使用 `tsx --test` 或预编译 |
| 评测输出细节改变 | 无法与历史报告比较 | golden JSON/Markdown、退出码和文件名回归 |
| 长期迁移分支漂移 | 最终难以合并 | 每阶段短 PR，持续合并 main |

---

## 17. 决策门与待确认事项

开始相应阶段前必须关闭：

1. **P1**：TypeScript、`vue-tsc`、`tsx` 的固定版本。
2. **P2**：中央 IPC contract 的最终目录和导出规则。
3. **P3**：`.test.ts` 使用 `tsx --test` 还是统一预编译。
4. **P5**：是否在迁移同时拆分超大 Vue 文件；本文建议不同时拆分。
5. **P6**：`shared/` 双端编译结构、`dist_electron` 目录布局和 source map 策略。
6. **P6**：支持的正式包平台和 packaged smoke 环境。
7. **P7**：ESM-only 依赖的 adapter 规则；禁止临时各文件自行处理。
8. **P8**：脚本与构建配置是否要求 100% TypeScript；本文建议产品和评测脚本迁完，构建配置允许显式 JS allowlist。
9. **P8**：`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes` 的启用顺序。

---

## 18. 推荐首批施工任务

建议不要直接从 `noteStore` 或 `main` 开始。首批按以下顺序执行：

1. P0：保存当前全量测试、构建与安装包基线；
2. P1：加入 TypeScript/`vue-tsc`/`tsx` 和拆分 tsconfig，不改入口；
3. P2：建立 `Note/Evidence/IPC/ElectronAPI` 类型契约；
4. P3 试点一：迁移 `contentHash`、metrics 或 stable-node 纯模块及测试；
5. P3 试点二：为 `evidenceContracts/finalAnswerGuard` 建立共享 type-only contract 与 JSDoc 检查，Electron 运行文件在 P6 前仍保持 JS；
6. 评审试点结果，再决定 P4 与 P6 是否并行。

首批完成后应举行一次短评审，回答四个问题：

- 类型错误主要来自真实缺陷、第三方声明还是模块边界？
- 迁移一个典型 200 行模块的实际成本是多少？
- `.test.ts` 与现有 Node test 是否稳定？
- Electron 的 no-emit check 是否已经暴露 CommonJS/ESM 阻塞？

只有这些问题有证据后，才应估算全项目工期并安排大型 Store/组件。

---

## 19. 迁移完成后的维护规则

1. 新运行代码默认使用 TypeScript；新增 JS 必须在评审中说明原因。
2. 新 IPC channel 必须同时增加 contract、preload、handler、client 和测试。
3. 新外部输入必须有 runtime validation，不因已有 interface 而省略。
4. 新 `any/@ts-ignore` 必须失败 CI，除非进入有期限的豁免清单。
5. 类型升级、依赖升级和模块系统升级分别进行。
6. 每季度清理第三方临时声明和类型豁免。
7. 大型 Store/SFC 的后续拆分作为独立可测试重构，不再借语言迁移顺带进行。

---

## 20. 最终建议

对 aidoc 来说，TypeScript 的最大收益不是“代码看起来更现代”，而是把当前已经存在的复杂契约变成可验证的工程边界：IPC、Evidence、Agent 工具、Dexie、TipTap、worker 和原生索引都能在修改时尽早暴露不一致。

最安全且长期成本最低的路线是：**先让类型系统旁路进入，再迁契约和纯模块；renderer 与 Electron 分线推进；Electron 先解决编译和打包，再迁业务；最后关闭 JS 兼容口。** 这条路线允许产品持续开发，也能让每一阶段都产生独立收益，而不是等到一次大改完成后才获得结果。
