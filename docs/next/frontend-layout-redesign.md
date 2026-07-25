# UnpressNote 布局重新设计

版本：v0.1
日期：2026-07-25
状态：方案已选定（四栏并列），待实施
配套文档：[前端设计系统](./frontend-design-system.md) · [对齐实施计划](./frontend-craft-alignment-plan.md)

---

## 1. 现状盘点

### 1.1 当前结构

```
App.vue
├── InferenceStatusBanner          全局横幅
├── router-view → NoteView.vue
│   ├── SideBar            300px   ToolBar / Management(可选) / NoteList / StatusBar
│   ├── resizer            3px     手写 mousedown
│   ├── MainArea           flex:1  TabBar / [NoteEditor + LinkPreview + Browser + NoteInfArea⚠] / StatusBar
│   ├── resizer            3px
│   └── PluginBar          600px   默认关闭，三选一：
│       ├── AiArea                 └ AiHistory 200px + AiBar
│       ├── NoteInfArea    ⚠       与 MainArea 内重复
│       └── FlashcardsSection ⚠    同时又是 NoteInfArea 的 section
├── SettingsDialog                 全局对话框
└── AgentProposalInbox             全局浮层
```

### 1.2 问题清单

| # | 问题 | 证据 | 影响 |
|---|---|---|---|
| 1 | 右栏三选一互斥 | `NoteView.vue:18-27` `currentPlugin` | **看 AI 对话时看不到摘要/标签**，而"边问边看上下文"是核心动作 |
| 2 | NoteInfArea 双处渲染 | `NoteView.vue:24` + `MainArea.vue:17-21` | 同组件两个宿主，状态与职责不清 |
| 3 | FlashcardsSection 双重身份 | `NoteView.vue:26` + NoteInfArea 的 section | 入口重复，用户不知该从哪进 |
| 4 | 布局状态靠 12 个 `provide` 散播 | `NoteView.vue:72-109` | 无单一事实来源，跨组件改状态困难 |
| 5 | 宽度不持久化 | `NoteView.vue:53-55` 硬编码 ref | 重启回到 300/600 |
| 6 | 手写 resizer | `NoteView.vue:116-142` | 3px 热区偏窄；`.resizer` 用 absolute 但无定位值，靠 DOM 顺序 |
| 7 | ~~Browser / LinkPreview 与编辑器并列~~ | `MainArea.vue:14-19` | **判断有误，见 §6 的 P3.5 修订**：LinkPreview 是死代码，Browser 的分屏形态是合理设计 |
| 8 | AiHistory 是 AiArea 内的 200px 侧栏 | `AiArea.vue` | 在 600px 里勉强，栏宽收窄后放不下 |
| 9 | AgentProposalInbox 是全局浮层 | `App.vue:5` | 与它所属的笔记割裂 |
| 10 | Management 覆盖在笔记列表上方 | `SideBar.vue` `showManagement` | 收藏/标签/回收站与笔记树是遮挡关系而非平级 |

---

## 2. 设计原则

针对**笔记应用**（而非 agent 工作台）确立：

1. **编辑器是主体，永不被挤到次要位置。** 任何侧栏展开都不得让编辑器低于 440px。
2. **上下文与会话分离。** 「笔记上下文」（摘要/标签/闪卡/相关/提案）依附当前笔记，是**元数据**；「AI 对话」跨笔记持续，是**会话**。两者性质不同，不该互斥切换。
3. **一个功能只有一个入口。** 消灭双处渲染和双重身份。
4. **布局状态集中且持久。** 单一 `layoutStore`，宽度/折叠态跨重启保持。
5. **降级可预测。** 窗口变窄时按固定优先级收起，不做"智能"猜测。
6. **标签页承载所有主区内容。** 笔记、浏览器、链接预览都是 tab 的一种类型。

---

## 3. 新布局

### 3.1 总体

```
┌─────────────────────────────────────────────────────────────────────────┐
│ TopBar（可选，承载全局搜索入口 / 推理状态 / 设置）                            │
├──────────┬──────────────────────────┬─────────────┬─────────────────────┤
│ 导航      │ 编辑器                     │ 上下文       │ AI 对话              │
│ 280px    │ flex, min 440px          │ 280px       │ 400px               │
│          │                          │             │                     │
│ ┌──────┐ │ ┌──────────────────────┐ │ ┌─────────┐ │ ┌─────────────────┐ │
│ │工具栏 │ │ │ 标签页               │ │ │ 摘要     │ │ │ 会话切换器       │ │
│ ├──────┤ │ ├──────────────────────┤ │ ├─────────┤ │ ├─────────────────┤ │
│ │分段  │ │ │                      │ │ │ 标签     │ │ │                 │ │
│ │笔记树 │ │ │   Tiptap 编辑器       │ │ ├─────────┤ │ │   消息流         │ │
│ │收藏  │ │ │   / 浏览器            │ │ │ 闪卡     │ │ │                 │ │
│ │标签  │ │ │   / 链接预览          │ │ ├─────────┤ │ │                 │ │
│ │回收站 │ │ │                      │ │ │ 相关对话 │ │ ├─────────────────┤ │
│ ├──────┤ │ │                      │ │ ├─────────┤ │ │   输入框         │ │
│ │列表  │ │ │                      │ │ │ 提案 ⭐  │ │ │                 │ │
│ ├──────┤ │ ├──────────────────────┤ │ └─────────┘ │ └─────────────────┘ │
│ │状态栏 │ │ │ 状态栏                │ │             │                     │
│ └──────┘ │ └──────────────────────┘ │ [可收起]     │ [可收起]             │
└──────────┴──────────────────────────┴─────────────┴─────────────────────┘
```

### 3.2 尺寸规格

| 面板 | 默认 | 最小 | 最大 | 可收起 | 持久化 |
|---|---:|---:|---:|:---:|:---:|
| 导航 | 280 | 240 | 400 | ✅ | ✅ |
| 编辑器 | flex | **440** | — | ❌ | — |
| 上下文 | 280 | 240 | 420 | ✅ | ✅ |
| AI 对话 | 400 | 320 | 640 | ✅ | ✅ |

面板几何沿用[设计系统 §4.1](./frontend-design-system.md)：间距 6px、边缘留白 6px、边缘圆角 14px(mac)/8px、内部圆角 10px、sash 热区 8px / 视觉线 2px。

四栏全开的最小窗口宽度：
```
240 + 440 + 240 + 320  = 1240   (面板)
+ 3×6 (间距) + 2×6 (边缘留白) = 30
= 1270px
```

### 3.3 响应式降级

固定优先级，不做启发式判断：

| 窗口宽度 | 行为 |
|---|---|
| ≥ 1270px | 四栏全开（受用户手动折叠状态约束） |
| 1000–1270px | **自动收起「上下文」栏**，保留右上角浮出按钮 |
| 780–1000px | **再自动收起「AI 对话」栏**，保留浮出按钮 |
| < 780px | 「导航」转为抽屉式（覆盖而非挤压） |

**关键规则**：自动收起**不覆盖**用户的手动设置——记录 `userCollapsed`（用户显式收起）与 `autoCollapsed`（因窗口变窄）两个独立标志。窗口恢复宽度时，仅还原 `autoCollapsed` 的面板，用户手动收起的保持收起。这是当前实现完全没有的语义，也是"降级可预测"的落点。

---

## 4. 组件归属重排

### 4.1 迁移对照

| 当前位置 | 新位置 | 动作 |
|---|---|---|
| `SideBar` → ToolBar / Management / NoteList / StatusBar | **导航栏** | Management 从「覆盖层」改为**分段导航**：笔记树 / 收藏 / 标签 / 回收站 平级切换（解决问题 10） |
| `MainArea` → TabBar / NoteEditor / StatusBar | **编辑器栏** | 保持 |
| `MainArea` → Browser | **编辑器栏（作为 tab 类型）** | 从并列渲染改为 tab 的一种 `kind: 'browser'`（解决问题 7） |
| `MainArea` → LinkPreview | **编辑器栏（作为 tab 类型）** | 同上，`kind: 'link-preview'` |
| `MainArea` → NoteInfArea ⚠ | **删除此处渲染** | 解决问题 2 |
| `PluginBar` → NoteInfArea | **上下文栏**（唯一宿主） | |
| `PluginBar` → FlashcardsSection ⚠ | **删除独立插件身份** | 仅保留为上下文栏的一个 section（解决问题 3） |
| `PluginBar` → AiArea | **AI 对话栏** | |
| `AiArea` → AiHistory（200px 内嵌侧栏） | **AI 栏顶部的会话切换器 + 抽屉式历史** | 400px 栏内放不下 200px 侧栏（解决问题 8） |
| `App.vue` → AgentProposalInbox | **上下文栏的「提案」section** | 有待审提案时该 section 高亮徽标（解决问题 9） |
| `App.vue` → InferenceStatusBanner | **TopBar 内的状态指示** | 从占位横幅改为不挤压布局的指示器 |
| `SearchAll`（Ctrl+Shift+F 对话框） | 保持全局对话框 | 加 TopBar 入口 |
| `SettingsDialog` | 保持全局对话框 | |

### 4.2 上下文栏的 section 体系

统一为可折叠 section，折叠态持久化：

| Section | 数据来源 | 空态行为 |
|---|---|---|
| 摘要 | `noteOverviewStore` | 显示「生成摘要」动作 |
| 标签 | `tagStore` | 显示「添加标签」 |
| 闪卡 | `FlashcardsSection` | 显示「生成闪卡」 |
| 相关对话 | `docChatStore` | 整个 section 隐藏 |
| 提案 ⭐ | `agentProposalStore` | 无提案时隐藏；有提案时**展开 + 徽标** |

当前 NoteInfArea 用 `editingSection` 做「编辑态独占全栏」（`NoteInfArea.vue:3-9`）。新设计保留该机制，但改为**该 section 就地展开**，不再整栏替换——整栏替换会让用户丢失其他 section 的上下文。

---

## 5. 布局状态管理

新建 `src/store/layoutStore.ts`，替换 `NoteView.vue` 的 12 个 `provide`（问题 4、5）：

```ts
interface PanelState {
  width: number
  userCollapsed: boolean   // 用户显式收起
  autoCollapsed: boolean   // 因窗口变窄自动收起
}

interface LayoutState {
  nav: PanelState          // 280
  context: PanelState      // 280
  chat: PanelState         // 400
  navSegment: 'tree' | 'favorites' | 'tags' | 'trash'
  contextSections: Record<string, boolean>   // section 折叠态
  chatHistoryOpen: boolean
}
```

- 持久化到 `settingsStore`（已有 electron-store 通道），debounce 300ms 写入。
- `visible = !userCollapsed && !autoCollapsed` 作为唯一可见性判据。
- 窗口 resize 由单个 `useResizeObserver` 统一驱动，按 §3.3 的断点表设置 `autoCollapsed`。

---

## 6. 实施步骤

本设计对应[实施计划](./frontend-craft-alignment-plan.md)的 **P3 阶段**，细化为六步，每步可独立提交：

| 步 | 内容 | 估计 | 独立验收点 |
|---|---|---:|---|
| 3.1 | 建 `layoutStore`，把 12 个 `provide` 迁进来，行为保持不变 | 1 天 | 现有布局功能无回归 |
| 3.2 | 抽 `PanelShell.vue`（圆角/阴影/间距）+ 接入 Reka UI `Splitter` 替换手写 resizer | 1 天 | 拖拽手感改善，8px 热区 |
| 3.3 | 拆分右栏：PluginBar → 上下文栏 + AI 栏两个独立面板 | 1.5 天 | 两者可同屏，问题 1 解决 |
| 3.4 | 消除重复渲染：删 MainArea 内的 NoteInfArea、删 Flashcards 独立插件、AgentProposalInbox 移入上下文栏 | 1 天 | 问题 2/3/9 解决 |
| 3.5 | ~~Browser / LinkPreview 纳入标签页体系~~ → 改为删除死代码 | 0.2 天 | 见下方修订说明 |
| 3.6 | 响应式降级 + `userCollapsed`/`autoCollapsed` 双标志 + 持久化 | 1 天 | 按 §3.3 断点表逐档验证；重启保持 |
| | **合计** | **6.5 天** | |

导航栏的分段化改造（问题 10）和 AiHistory 抽屉化（问题 8）体量较小，可并入 3.3 / 3.4。

### P3.5 修订说明（实施中发现）

原计划把 Browser 与 LinkPreview「纳入标签页体系」。实施时查证发现前提不成立：

- **LinkPreview 是死代码。** `showLinkPreview` 声明为 `ref(false)`，全仓库没有任何赋值，
  旁边的注释「添加缺失的变量」表明它只是为了让模板不报错而补的占位。该分支永远不会渲染。
- **Browser 的分屏是合理设计，不该改标签页。** 它是 `width: 50%` 与编辑器并排，
  服务于剪藏场景——左边看网页、右边记笔记。改成标签页会失去「边看边记」的能力，
  属于功能倒退。

原判断来自只读 `MainArea.vue` 模板看到三者并列，未查证各自的实际形态。
修订后的 3.5 = 删除 LinkPreview 死代码 + 保留 Browser 分屏，并把浏览器区
与直角设计系统冲突的 8px 圆角对齐到 token。

### 实施中一并修正的其他文档判断

| 原文问题编号 | 修订 |
|---|---|
| 问题 2「NoteInfArea 双处渲染」 | 更准确的说法是：插件栏那一处是**无法触达的死分支**（无人调用 `switchPlugin('noteInfArea')`），真实入口一直是 MainArea 内部的底部横向面板 |
| 问题 3「FlashcardsSection 双重身份」 | 它**从来不是** NoteInfArea 的 section，只是被放在该目录下当独立插件用；真正的问题是目录归属与实际使用不符 |
| §4.2 提案作为 NoteInfArea 的 section | 提案不依附当前笔记，而 NoteInfArea 受 `v-if="currentNote"` 约束，故改为置于上下文栏顶部、与 sections 平级 |
| §3.3 `< 780px` 导航抽屉化 | 主进程已设 `minWidth: 780`，该档不可达，未实现 |

---

## 7. 验收标准

1. 上下文栏与 AI 对话栏可同屏显示（问题 1）。
2. 全局搜索 `NoteInfArea` 在模板中仅一处引用（问题 2）。
3. `FlashcardsSection` 仅作为上下文栏 section 存在（问题 3）。
4. `NoteView.vue` 中 `provide` 调用数为 0（问题 4）。
5. 四栏宽度与折叠态重启后保持（问题 5）。
6. 编辑器在任意组合下不低于 440px。
7. 窗口从 1400px 缩到 700px 再拉回，面板状态按 §3.3 规则可预测地恢复，且不覆盖用户手动折叠。
8. 拖拽 sash 时视觉间距恒为 6px（注意 flex gap 双倍的坑，见设计系统 §4.1）。

---

## 8. 明确不做

- **多面板堆叠**（craft 的 `PanelStackContainer`）：服务于多 session 并行，笔记应用无此需求。
- **workspace 切换器**：本项目无多工作区概念。
- **AI 浮岛（Island）**：方案 C 已否决；但 Island 组件本身可在后续用于设置、搜索等浮层。
