# 前端对齐 Craft Agents 实施计划

版本：v0.3
日期：2026-07-25
状态：实施中。P0–P3 已完成，P4/P6 部分完成，P5 尚未系统实施
配套文档：[前端设计系统](./frontend-design-system.md) · [当前实现状态](./frontend-implementation-status.md)

> **最终目标**：保留 Vue，以 Pinia / Reka UI / Tailwind 4 / Tiptap 等 Vue 对等技术
> 替代 Craft 的 React / Jotai / Radix 实现，让主要界面的视觉质感、组件形态、排版和动效
> 与 Craft Agents 高度一致。
>
> **产品边界**：不照搬 Craft 的 workspace、kanban、多 Agent 面板等信息架构；这不影响
> 技术栈对齐和视觉高度一致。
>
> **里程碑说明**：P0 + P1 + P3 是已经完成的第一里程碑，不是最终任务范围。
> Element Plus 的 C 路线是“冻结 + 渐进退役直至清零”，不是长期保留兼容层。

---

## 0. 规模评估与结论

### 0.1 两侧体量

| | UnpressNote | Craft Agents |
|---|---|---|
| 前端组件 | 65 个 `.vue`，21753 行 | 326 个 `.tsx` |
| 技术栈 | Vue 3 + Pinia + Element Plus + Tiptap | React 18 + Jotai + Radix + Tailwind 4 + Tiptap |
| 样式 | 228 行手写 CSS 变量，60+ 裸 hex | 549 行 token 层 + 1489 行应用层 |
| 主题 | 仅浅色 | 明暗双套 |
| 单个最大组件 | DocChatContent.vue 2170 行 | AppShell.tsx 3911 行 |

### 0.2 结论：任务过大，必须分阶段

「完全借鉴 Craft 前端实现」如果理解为**逐屏对齐到像素级**，工作量约 **8–12 周**，且其中相当一部分（多会话工作台、看板、workspace 切换）**不应该做**——那是 agent 工作台的形态，套到笔记应用上是错配。

因此本计划的定位是：**借鉴其设计系统与布局语言，不借鉴其信息架构**。按此范围，分六个阶段，总计约 **4–6 周**，且**每个阶段都能独立交付、独立回滚**，随时可以喊停。

收益前置：P1 一个阶段（约 3–5 天）就能拿到全应用视觉观感的最大改善，后续阶段是精修。

---

## 1. 阶段划分

```mermaid
flowchart LR
    P0["P0 基线与护栏"] --> P1["P1 Token 层"]
    P1 --> P2["P2 EP 主题 + 暗色"]
    P1 --> P3["P3 布局面板化"]
    P2 --> P4["P4 组件规范统一"]
    P3 --> P4
    P4 --> P5["P5 动效"]
    P4 --> P6["P6 Tiptap 编辑器精修"]
```

P2 与 P3 无依赖关系，可并行或任选其一先做。

---

### P0 — 基线与护栏（0.5–1 天）

改视觉最大的风险是**改坏了没人发现**。先立护栏。

**动作**
1. 建分支 `feat/design-system`。
2. 用 Playwright 对关键屏幕截图存基线（项目已有 `playwright-cli` skill 可用）：笔记列表、编辑器、AI 对话、设置、搜索、标签页。明暗各一套（暗色此时还没有，留位）。
3. 加 `npm run lint:css` —— 用一条 grep 规则守住「`src/**/*.vue` 的 `<style>` 块里不得出现裸 hex」，此时先只报告不失败。
4. 在 `src/styles/` 下新建 `tokens.css`，`global.css` 暂时保留，两者并存。

**验收**：基线截图入库；`lint:css` 可运行并输出当前违规数（预期是个大数字，作为后续进度指标）。

---

### P1 — Token 层落地（3–5 天）★ 性价比最高

**动作**
1. 把[设计系统文档 §2](./frontend-design-system.md) 的 token 全量写入 `src/styles/tokens.css`，在 `main.ts` 中先于 `global.css` 引入。
2. 按[映射表 §3](./frontend-design-system.md) 逐条把 `global.css` 的旧变量改写成新 token 的别名：
   ```css
   --gray-2: var(--foreground-5);   /* 过渡期别名，P4 结束后删除 */
   ```
   这样**存量组件一行都不用改**就能吃到新色板——这是本阶段能快速见效的关键。
3. 处理三个无对应项：`--info-color`（青）、`--secondary-*`、`--warning-*`，逐个确认调用点后归并。
4. 基准字号 16px → 15px，全局排版会整体收紧一档，需人工过一遍密度。
5. **【自 P2 并入】Element Plus 变量覆盖层**（C 路线第一步）：新建 `src/styles/element-plus-theme.css`，按[设计系统 §5.2](./frontend-design-system.md) 把 EP 变量映射到新 token；`main.ts` 改为 `app.use(ElementPlus, { zIndex: 100 })`。
   > 不做这步的话，P1 结束时 EP 组件仍是蓝色主色 + 4px 圆角，与新色板明显割裂。这是跳过 P2 后的必要补丁。

**验收**：基线截图 diff 人工评审通过；无布局塌陷；`--gray-*` 等旧变量全部变成别名而非独立色值；EP 组件主色/圆角与新设计系统一致。

**风险**：主色饱和度从 0.11 提到 0.22，观感变化明显。若嫌过艳，可折中取 `oklch(0.58 0.16 293)`。**这是需要你拍板的审美决策，建议 P1 做两版截图对比后再定。**

---

### P2 — Element Plus 主题 + 暗色模式（1–1.5 周）

**动作**
1. 按[设计系统 §5.2](./frontend-design-system.md) 写 EP 变量覆盖层。
2. 引入 `element-plus/theme-chalk/dark/css-vars.css`。
3. `app.use(ElementPlus, { zIndex: 100 })` 压 z-index。
4. 实现主题切换：`useTheme` composable + 持久化到 settingsStore + 跟随系统选项。
5. 全量清理 `src/**/*.vue` 的 `<style>` 中的裸 hex（这是本阶段主要工作量，47 个文件）。
6. `lint:css` 从「只报告」转为「失败」，纳入 `lint:core`。

**验收**：明暗两套主题下所有屏幕可用；对比度达 WCAG AA；`lint:css` 零违规并进 CI。

**风险**：EP 的暗色覆盖不完整是常见坑，尤其 Message/Notification/Popconfirm 这类脱离文档流的组件。建议逐个组件类型过一遍，别只看主界面。

---

### P3 — 布局重新设计（6.5 天）

> **本阶段已单独出方案**：详见 **[布局重新设计](./frontend-layout-redesign.md)**。
> 结论是**不照搬 craft 的布局，而是基于笔记应用的功能重新设计**。
>
> ⚠️ 下述 6 步（四栏并列：导航 280 / 编辑器 flex·min440 / 上下文 280 / AI 对话 400）
> **已全部实施完成**，但该布局结论已被布局文档 **v0.2 取代**——改为「窄导航条 + 模式 + 两栏」，
> 理由是四栏全开需 1270px 而主进程 `minWidth` 仅 780px，从未真正成立。
> v0.2 的实施步骤见该文档 §6；本节以下内容作为已完成工作的记录保留。

该文档盘出当前布局的 **10 个结构性问题**，其中三个是硬伤：右栏三选一互斥导致 AI 对话与笔记上下文不能同屏、NoteInfArea 被渲染两次、布局状态靠 12 个 `provide` 散播且不持久化。

拆为 6 步，每步独立可提交：

| 步 | 内容 | 估计 |
|---|---|---:|
| 3.1 | 建 `layoutStore` 收编 12 个 `provide`，行为不变 | 1 天 |
| 3.2 | 抽 `PanelShell.vue` + 用 Reka UI `Splitter` 替换手写 resizer | 1 天 |
| 3.3 | 右栏拆成「上下文」与「AI 对话」两个独立面板 | 1.5 天 |
| 3.4 | 消除重复渲染（NoteInfArea / Flashcards / ProposalInbox 归位） | 1 天 |
| 3.5 | Browser / LinkPreview 纳入标签页体系 | 1 天 |
| 3.6 | 响应式降级 + `userCollapsed`/`autoCollapsed` 双标志 + 持久化 | 1 天 |

**验收**：见[布局设计 §7](./frontend-layout-redesign.md)，共 8 条，含「窗口 1400→700→1400 往返后状态可预测恢复且不覆盖用户手动折叠」。

**明确不做**：多面板堆叠（PanelStackContainer）、workspace 切换、kanban。理由见[设计系统 §4.3](./frontend-design-system.md)。

---

### P4 — 组件规范统一（1–2 周，可分摊）

按屏幕推进，不按组件类型推进——这样每次改动都能独立验收，也更容易喊停。

建议顺序（按用户停留时长）：
1. 编辑器主屏（MainArea + EditorCore + BubbleMenuContent）
2. 笔记列表（SidebarNoteList，866 行）
3. AI 对话（DocChatContent，2170 行 —— **最大单体，建议先拆分再改**）
4. 笔记信息栏（TagsSection / SummarySection / FlashcardsSection）
5. 设置（AISettings 1457 行 + StorageSettings）
6. 搜索（SearchAll，725 行）

每屏动作：按[设计系统 §5.1](./frontend-design-system.md) 对齐按钮高度/圆角/焦点环/禁用态；新组件一律自研不用 EP；能退役的 EP 组件顺手退役。

**验收**：每屏截图 diff 评审 + 交互自测清单。

---

### P5 — 动效（3–5 天）

**动作**
1. 引入 `@vueuse/motion`（项目已有 `@vueuse/core`，同源）。
2. 按[设计系统 §5.3](./frontend-design-system.md) 定义全局动效 token：0.4s / bounce 0.2 / `cubic-bezier(0.2,0.8,0.2,1)`。
3. 应用范围：面板展开折叠、对话框进出场、下拉菜单、消息流式追加、任务项勾选。
4. 尊重 `prefers-reduced-motion`。

**验收**：动效不掉帧（Electron DevTools Performance 面板 60fps）；开启减少动效后全部降级为瞬时。

---

### P6 — Tiptap 编辑器精修（3–5 天）

双方同栈，本阶段代码复用度最高。

**动作**
1. 对照 `packages/ui/src/components/markdown/tiptap-editor.css` 校准排版（行高、段距、列表缩进、代码块、引用块）。
2. 借鉴 `animated-task-item` 扩展，用于任务列表/flashcards 勾选动画。
3. BubbleMenu / SlashMenu 视觉对齐新规范。
4. 按 Apache-2.0 要求在 `NOTICE` 标注来源。

**验收**：编辑器排版与设计系统一致；Markdown 往返转换无回归（已有测试覆盖）。

---

## 2. 工作量汇总

下表是**初始估计，不是排期承诺**。建议 P1 完成后用实际速度重估。

| 阶段 | 初始估计 | 可独立交付 | 当前状态 |
|---|---:|:---:|:---:|
| P0 基线与护栏 | 0.5–1 天 | — | ✅ 完成 |
| P1 Token 层（含 EP 变量覆盖） | 4–6 天 | ✅ | ✅ 完成 |
| P2 暗色模式 + 裸 hex 清理 | 1 周 | ✅ | ✅ 完成 |
| P3 布局面板化 | 1–1.5 周 | ✅ | ✅ 完成 |
| P4 组件规范统一 | 1–2 周 | ✅ 按屏 | 🚧 部分完成 |
| P5 动效 | 3–5 天 | ✅ | 🚧 仅有局部基础动效 |
| P6 Tiptap 精修 | 3–5 天 | ✅ | 🚧 主要写作路径完成 |

---

## 3. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| 视觉改坏无人察觉 | 高 | P0 的截图基线 + 每阶段 diff 评审 |
| EP 暗色覆盖不全 | 中 | 逐组件类型过，重点查脱离文档流的浮层 |
| DocChatContent 2170 行难改 | 中 | P4 前先拆分，拆分本身单独提交 |
| 主色变艳不合口味 | 低 | P1 出两版对比，你拍板 |
| 基准字号 16→15 影响信息密度 | 低 | P1 人工过一遍，不合适可保留 16px |
| Apache-2.0 归属遗漏 | 低但合规相关 | P6 统一补 NOTICE，直接复制 CSS 的地方逐个标注 |

---

## 3.5 返工项（2026-07-25 追加）

[设计系统 v0.2](./frontend-design-system.md) 重写后发现 v0.1 有两处误读，已落地的视觉需返工。
清单见该文档 §12，按成本排序：

| 项 | 成本 | 说明 |
|---|---|---|
| 组件圆角 0 → 5.63px | 极低 | 改 `--radius` 一处 |
| 主按钮 accent → foreground | 低 | 改 EP 主题层几行 |
| 禁用态 0.4 → 0.5 | 极低 | 同上 |
| 组件高度 32 → 33.75 | 低 | 改 `--el-component-size` |
| 输入框改透明底 + 细边框 | 中 | EP 变量 + 少量规则 |
| 状态 alpha 台阶细化 | 中 | 需引入 /3 /15 /25 等档 |
| 按钮补 outline/ghost/link 变体 | 中 | EP 无对应，需自建类 |
| accent 退回高亮用途 | 中 | 需逐屏判断哪些该改回中性 |

前四项加起来不到半天，且改完观感变化最明显，建议优先。

## 4. 决策记录

| 决策 | 结论 | 日期 |
|---|---|---|
| 最终范围 | **Vue 对等技术栈 + Craft 视觉高度一致**；P0 + P1 + P3 只是第一里程碑 | 2026-07-25 |
| 产品边界 | 不复制 workspace / kanban / 多 Agent 面板等错配信息架构 | 2026-07-25 |
| Element Plus 路线 | **C：冻结 + 渐进退役直至清零**；变量覆盖仅为迁移期兼容 | 2026-07-25 |
| 主色饱和度 | 使用 0.16 折中值 | 2026-07-25 |

当前继续项：完成 P4、P5、P6，移除 Element Plus 依赖与过渡兼容层。

---

## 5. 参考来源

- 仓库：[craft-ai-agents/craft-agents-oss](https://github.com/craft-ai-agents/craft-agents-oss)，Apache-2.0，6.9k stars
- Token 层：`packages/ui/src/styles/index.css`（549 行）
- 面板几何：`apps/electron/src/renderer/components/app-shell/panel-constants.ts`
- 动效规格：`packages/ui/src/components/ui/Island.tsx`
- 编辑器：`packages/ui/src/components/markdown/tiptap-editor.css`
