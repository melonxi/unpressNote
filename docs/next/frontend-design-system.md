# UnpressNote 前端设计系统（对齐 Craft Agents）

版本：v0.2
日期：2026-07-25
来源：[craft-ai-agents/craft-agents-oss](https://github.com/craft-ai-agents/craft-agents-oss) @ Apache-2.0
配套：[布局重设计](./frontend-layout-redesign.md) · [对齐实施计划](./frontend-craft-alignment-plan.md)

> **v0.2 是一次重写。** v0.1 基于对 craft 的粗略阅读，导致两处关键误读，已在 §0.1 勘误。
> 本版每条规格都标注了出处文件，凡是推断而非直接摘录的都会写明。

---

## 0. 怎么读这份文档

### 0.1 v0.1 的两处误读（务必先看）

**误读一：把 `--radius: 0` 当成"组件全直角"。**

craft 的 `packages/ui/src/styles/index.css:142` 确实写着 `--radius: 0rem`，但那是 **shadcn 的变量**，只作用于显式引用 `var(--radius)` 的地方。而它的组件用的是 Tailwind 内置的圆角标度：

```tsx
// apps/electron/src/renderer/components/ui/button.tsx
"... rounded-md ..."
// apps/electron/src/renderer/components/ui/input.tsx
"flex h-9 w-full rounded-md border border-foreground/15 ..."
```

craft **没有覆盖** `--radius-md`（Tailwind 默认 `0.375rem`）。所以它的按钮和输入框是**圆角**，不是直角。v0.1 据此把全项目组件圆角归零，是错的。

**误读二：把 accent 当主按钮色。**

craft 自己的 token 注释（`packages/ui/src/styles/index.css:16`）：

```
- accent: Brand purple (highlights, Auto mode)
```

accent 是**高亮色**。主按钮用的是 foreground：

```tsx
// button.tsx
default: "bg-foreground text-background hover:bg-foreground/90"
```

浅色下黑底白字，深色下白底黑字。v0.1 把所有主操作做成紫色，是错的。

### 0.2 接手须知（从这里开始）

**只读这一个文件就能开工。** 下面是全部你需要知道的坐标。

#### 相关文件

| 文件 | 作用 |
|---|---|
| [产品体验审计与路线](./frontend-ux-audit-and-roadmap.md) | **层次更高，建议先读**：哪些该复刻、产品层有什么问题、第一步做什么 |
| 本文件 | 设计规格的唯一事实来源 |
| [布局重设计](./frontend-layout-redesign.md) | 信息架构与面板几何。v0.2 已改为「窄导航条 + 模式 + 两栏」；附录保留四栏时期的实施记录与 5 处被证伪的判断 |
| [对齐实施计划](./frontend-craft-alignment-plan.md) | 分阶段计划、决策记录、§3.5 返工清单 |
| `src/styles/tokens.css` | token 实现，改色改尺寸都在这里 |
| `src/styles/element-plus-theme.css` | Element Plus 适配层，EP 组件的视觉都由它决定 |
| `src/styles/global.css` | 旧变量 → token 的兼容别名层，各屏改造完可整体删除 |
| `src/styles/markdown-theme.css` | markdown 渲染的配色（排版沿用 github-markdown-css） |

#### 三道护栏，改完必须全绿

```bash
npm run lint:css        # 字面色值 / 裸 z-index / 裸 px 字号，--strict，已在 CI
npm run lint:contrast   # WCAG AA，启动真实 Electron 逐场景取色，本地跑
npm run baseline:capture -- --out docs/design-xxx   # 19 个场景截图，含明暗、Agent、编辑器、搜索与信息栏内容态
npm run baseline:capture -- --scene 03-chat         # 只重截一个场景
```

`docs/design-baseline/`（改造前）与 `docs/design-current/`（当前）是成对的 1440×900 对照图。
改动视觉后重截 `design-current` 做 diff 评审。

⚠️ `lint:contrast` 不在 CI —— 它要启动真实 Electron，而 CI 的 core job 设了
`ELECTRON_SKIP_BINARY_DOWNLOAD`。发版前手动跑。

#### 当前状态一句话

**Token、布局和第一批高频组件已经落地，组件全量迁移尚未完成。**
编辑器、全局搜索、笔记列表和信息栏已经采用自研或 Vue 对等组件；
AI 对话、设置、管理、导入等区域仍有约 38 个 Vue 文件包含 Element Plus 模板组件。
最终目标不是长期维护适配层，而是完成 Vue 对等技术栈迁移，并让主要界面的视觉效果与 Craft 高度一致。

#### 四条硬约束

1. **Tailwind 4 已引入，但刻意不含 preflight。** 见 `src/styles/tailwind.css`。
   preflight 会清 margin/padding/border、把 ol/ul 的 list-style 归零、img 改 display:block，
   会直接冲击 Element Plus 与现有组件。Tailwind 4 分层发布，只取 theme 与 utilities 即可。
   根字号已设为 15px，因此 `h-9`、`rounded-md` 等类与 craft 规格逐一对应。
2. **Element Plus 的上限约七成。** 变量能改色彩与圆角，改不动间距节奏和交互细节。
   完整对齐必须继续迁移到 shadcn-vue / Reka UI / 自研源码组件；目前 Splitter 和第一批
   自研按钮、标签、对话框、搜索与笔记树已经落地。
3. **彩色混中性色必须 `in oklab`。** 见 §2.3，用 oklch 会绕色相。
4. **别直接拿 `--foreground-40/-50` 当文字色。** 见 §7.2，暗色下不满足 WCAG AA。

#### 想查证 craft 原始规格时

```bash
gh repo clone craft-ai-agents/craft-agents-oss /tmp/craft-oss -- --depth=1
```

| 要找什么 | 去哪 |
|---|---|
| token 定义 | `packages/ui/src/styles/index.css` |
| 组件规格（72 个） | `apps/electron/src/renderer/components/ui/*.tsx` |
| 浮层样式、阴影全集 | `apps/electron/src/renderer/index.css:536-730` |
| 面板几何常量 | `apps/electron/src/renderer/components/app-shell/panel-constants.ts` |
| 动效参数 | `packages/ui/src/components/ui/Island.tsx` |
| 编辑器排版（主要路径已对齐） | `packages/ui/src/components/markdown/tiptap-editor.css` |

**读组件规格时切记先换算**：craft 根字号是 15px，`h-9` 是 33.75px 不是 36px（§1）。

### 0.3 边界

craft 是 **agent 工作台**（多会话、任务看板），UnpressNote 是**本地优先的 AI 笔记应用**。
本项目要高度对齐其设计系统、组件视觉、排版与动效，但不照搬其信息架构。
属于 agent 形态的部分（workspace 切换、多面板堆叠、kanban）明确不做，理由见 §10.3。

---

## 1. 尺寸基准：1rem = 15px

这是整个体系的地基，必须先立。

```css
/* packages/ui/src/styles/index.css:143, 288-290 */
--font-size-base: 15px;
html { font-size: var(--font-size-base); }
```

craft 把根字号设为 15px，因此**所有 Tailwind 的 rem 类都按 15 换算**，而不是通常的 16：

| 类 | rem | 实际 px |
|---|---|---:|
| `h-8` | 2 | **30** |
| `h-9` | 2.25 | **33.75** |
| `h-10` | 2.5 | **37.5** |
| `text-xs` | 0.75 | **11.25** |
| `text-sm` | 0.875 | **13.13** |
| `text-base` | 1 | **15** |
| `rounded-sm` | 0.25 | **3.75** |
| `rounded-md` | 0.375 | **5.63** |
| `rounded-lg` | 0.5 | **7.5** |
| `px-3` | 0.75 | **11.25** |
| `py-1.5` | 0.375 | **5.63** |
| `py-2` | 0.5 | **7.5** |
| `gap-2` | 0.5 | **7.5** |

**本项目已引入 Tailwind 4 并把根字号设为 15px**（`src/styles/global.css` 的 `html` 规则），
因此上表的类可直接使用，取值与 craft 一致。实测：`rounded-sm` 3.75px、`rounded-md` 5.625px、
`rounded-lg` 7.5px、`h-9` 33.75px、`px-3` 11.25px。

⚠️ **唯一有意偏离的是字号**：本项目标度为中文做过本地化，比 craft 大 5~6%
（`text-sm` = 14px 而非 13.13px）。中文字形笔画密，13px 偏小。
自有标度命名为 `--app-text-*` 以与 Tailwind 命名空间分离，再由 `tailwind.css` 的
`@theme` 显式把 `--text-*` 指过去——两组名字本来就会撞，与其让它悄悄生效不如写明白。

---

## 2. 色彩系统

### 2.1 六个基色及其用途

```css
/* packages/ui/src/styles/index.css:33-42 */
--background:  oklch(0.98 0.003 265);   /* 浅色面 */
--foreground:  oklch(0.185 0.01 270);   /* 文字与图标，也是主按钮底色 */
--accent:      oklch(0.58 0.22 293);    /* 品牌紫：高亮、特定模式标识 */
--info:        oklch(0.75 0.16 70);     /* 琥珀：提示、警告 */
--success:     oklch(0.55 0.17 145);    /* 绿：已连接、完成 */
--destructive: oklch(0.58 0.24 28);     /* 红：错误、失败 */
```

**用途是规格的一部分，不能只抄色值**：

| 色 | craft 的用法 | 不该拿来做什么 |
|---|---|---|
| `foreground` | 文字、图标、**主按钮底** | — |
| `accent` | 高亮、模式标识 | ❌ 不是主按钮色 |
| `info` | 警告横幅、Ask 模式 | — |
| `success` | 连接成功、勾选 | — |
| `destructive` | 错误、破坏性操作 | — |

### 2.2 两类变体，语义不同

```
/50  = 50% alpha（透明）—— 边框、hover、遮罩，会透出底下内容
-50  = 向 background 混合 50%（实色）—— 需要不透明的场合
```

混用会在叠加时出现脏色。

### 2.3 混合的插值空间（踩过坑）

```css
/* 中性色之间：oklch，色相差异可忽略 */
--foreground-5: color-mix(in oklch, var(--foreground) 5%, var(--background));

/* 彩色与中性色之间：必须 oklab */
--success-text: color-mix(in oklab, var(--success) 50%, var(--foreground));
```

`oklch` 会沿**最短弧**插值色相。琥珀（70°）混向背景（265°）时最短路径是逆时针绕过 0°，14% 处直接落进紫色区——本项目的推理横幅曾因此整块变紫。`oklab` 是笛卡尔空间，不做色相插值。

### 2.4 阶梯

`--foreground-2/3/5/10/20/30/40/50/60/70/80/90/95`，均为 `color-mix(in oklch, foreground N%, background)`。

⚠️ **不要直接拿低档当文字色**。本项目实测：暗色下 `-50` 只有 3.76:1、`-40` 只有 2.88:1，均低于 WCAG AA。应另设文字专用档（§7.2）。

### 2.5 暗色

只需重声明六个基色 + RGB 副本 + 阴影不透明度；阶梯与语义别名是基于 `var()` 的公式，会自动重算。

```css
.dark {
  --background: oklch(0.2 0.005 270);
  --foreground: oklch(0.92 0.005 270);
  --accent:     oklch(0.65 0.20 293);
  --shadow-border-opacity: 0.15;   /* 浅色 0.08 */
  --shadow-blur-opacity: 0.12;     /* 浅色 0.06 */
}
```

---

## 3. 圆角

**两套变量并存，别混淆**：

| 变量 | 值 | 作用范围 |
|---|---|---|
| `--radius` | `0rem` | shadcn 组件中显式引用 `var(--radius)` 的地方 |
| Tailwind `--radius-sm/md/lg` | 未覆盖，用默认 | 组件类 `rounded-sm/md/lg` |

实际观感由后者决定：

| 元素 | 类 | px（15 基准） |
|---|---|---:|
| 按钮、输入框、选择器、badge | `rounded-md` | 5.63 |
| 下拉项、kbd | `rounded-sm` | 3.75 |
| tabs 容器 | `rounded-lg` | 7.5 |
| 浮层（dialog/popover/dropdown） | `.popover-styled` | **8**（写死） |
| switch | `rounded-full` | 全圆 |
| 面板外壳 | 见 §10.1 | 14 / 10 |

---

## 4. 阴影

不用 `border` 描边，第一层 ring 承担边界职责。

```css
/* 浮层统一样式，apps/electron/src/renderer/index.css:714-728 */
.popover-styled {
  background: var(--background);
  color: var(--foreground);
  border-radius: 8px;
  border: none;
  box-shadow:
    rgba(var(--foreground-rgb), 0.06) 0 0 0 1px,
    rgba(0,0,0, calc(var(--shadow-blur-opacity) * 0.67)) 0 1px 1px -0.5px,
    rgba(0,0,0, calc(var(--shadow-blur-opacity) * 0.67)) 0 3px 3px 0,
    rgba(0,0,0, calc(var(--shadow-blur-opacity) * 0.33)) 0 6px 6px 0,
    rgba(0,0,0, calc(var(--shadow-blur-opacity) * 0.33)) 0 12px 12px 0,
    rgba(0,0,0, calc(var(--shadow-blur-opacity) * 0.33)) 0 24px 24px 0;
}
```

要点：**层数多、每层很淡、不透明度随主题变**。craft 另有 `shadow-thin / minimal / middle / medium / strong / hero / tinted / dragging / panel-focused` 一整套（`index.css:590-728`），按浮起高度递进。

---

## 5. 层级

```css
--z-base:0  --z-local:10  --z-sticky:20  --z-titlebar:40  --z-panel:50
--z-dropdown:100  --z-tooltip:150  --z-modal:200  --z-overlay:300
--z-fullscreen:350  --z-floating-backdrop:390  --z-floating-menu:400
--z-island:400  --z-island-popover:410  --z-splash:600
```

并通过 `@theme inline` 暴露成 `z-panel`、`z-modal` 等工具类（`index.css:452-455`），组件里不写数字。

---

## 6. 组件规格

以下均摘自 `apps/electron/src/renderer/components/ui/`，px 值按 15 基准换算。

### 6.1 按钮 `button.tsx`

基础：
```
inline-flex items-center justify-center gap-2 whitespace-nowrap
rounded-md text-sm font-medium transition-colors select-none
focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring
disabled:pointer-events-none disabled:opacity-50
[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:pointer-events-none
```

| 变体 | 规格 |
|---|---|
| `default` | `bg-foreground text-background hover:bg-foreground/90` |
| `destructive` | `bg-destructive text-destructive-foreground hover:bg-destructive/90` |
| `outline` | `border border-foreground/15 bg-background hover:bg-foreground/3` |
| `secondary` | `bg-foreground/5 text-foreground hover:bg-foreground/10` |
| `ghost` | `hover:bg-foreground/3` |
| `link` | `text-foreground underline-offset-4 hover:underline` |

| 尺寸 | 规格 | 高度 px |
|---|---|---:|
| `default` | `h-9 px-4 py-2` | 33.75 |
| `sm` | `h-8 rounded-md px-3 text-xs` | 30 |
| `lg` | `h-10 rounded-md px-8` | 37.5 |
| `icon` | `size-9` | 33.75 见方 |

### 6.2 输入框 `input.tsx` / `textarea.tsx`

```
h-9 w-full rounded-md border border-foreground/15 bg-transparent px-3 py-1
text-base md:text-sm transition-colors
placeholder:text-muted-foreground
focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground/30
disabled:cursor-not-allowed disabled:opacity-50
```

textarea 另有 `min-h-16 py-2 shadow-xs dark:bg-foreground/5 field-sizing-content`。

**注意底色是 `bg-transparent`，边框 `foreground/15`**——不是实色底 + 阴影。

### 6.3 选择器 `select.tsx`

```
h-9 w-full rounded-md border border-foreground/15 bg-transparent px-3 py-2 text-sm
focus:ring-1 focus:ring-foreground/30  disabled:opacity-50
```

与 input 同规格，仅内部布局不同。

### 6.4 浮层 `dialog` / `popover` / `dropdown-menu`

三者内容区都挂 `.popover-styled`（§4），差异只在定位与动画：

- 遮罩：`fixed inset-0 z-modal bg-black/50`
- dialog 内容：`fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-modal grid gap-4 p-6 max-w-[calc(100%-2rem)]`
- 菜单项：`rounded-sm py-1.5 pr-2 pl-8 text-sm focus:bg-foreground/5 data-[disabled]:opacity-50`
- 危险项：`data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10`

### 6.5 其他

| 组件 | 关键规格 |
|---|---|
| `badge` | `rounded-md border px-2.5 py-0.5 text-xs font-semibold`；default 为 `bg-foreground text-background shadow hover:bg-foreground/80`；secondary 为 `bg-foreground/5` |
| `switch` | 轨 `h-[1.15rem] w-8 rounded-full`，选中 `bg-foreground`、未选中 `bg-foreground/15`（暗色 `/12`）；柄 `size-4 rounded-full bg-background` |
| `tabs` | 容器 `h-9 rounded-lg bg-muted p-1`；项 `rounded-md px-3 py-1 text-sm`，选中 `data-[state=active]:bg-background` |
| `kbd` | `h-5 min-w-5 rounded-sm px-1 text-xs font-medium bg-muted text-muted-foreground` |

---

## 7. 状态模式（这是"像不像"的关键）

craft 的层次感来自**成体系的 alpha 台阶**，而不是几个固定色：

| 场景 | 值 |
|---|---|
| 幽灵按钮 hover | `foreground/3` |
| 次要按钮底 | `foreground/5` |
| 次要按钮 hover | `foreground/10` |
| 菜单项 focus | `foreground/5` |
| 输入框边框 | `foreground/15` |
| switch 未选中轨 | `foreground/15` |
| 输入框聚焦环 | `ring-1 ring-foreground/30` |
| 按钮聚焦环 | `ring-1 ring-ring`（`ring` = `foreground/25`） |
| 实色按钮 hover | 本色 `/90` |
| badge hover | 本色 `/80` |
| **禁用** | `opacity-50`（不改色） |

在 craft 的 72 个 UI 组件里，这些台阶的实际出现频次（`grep -o "foreground/N"`）：

```
foreground/5   45 次   ← 主力：次要按钮底、菜单项 focus
foreground/10  20 次   ← hover 加深
foreground/30  13 次   ← 输入类聚焦环
foreground/3   10 次   ← 幽灵按钮 hover，最轻的一档
foreground/15   9 次   ← 边框
foreground/25   2 次   ← --ring
foreground/90   1 次   ← 实色按钮 hover
foreground/80   1 次   ← badge hover
```

可见层次几乎全靠 `3 / 5 / 10 / 15` 四档撑起来——**都很淡**。这是 craft 观感克制的直接原因，
也是本项目当前用固定色阶（`--foreground-5/10/20`）显得"块状感重"的对照点。

### 7.1 焦点环统一为 1px

`focus-visible:ring-1`，非 2px。`--ring-width: 1px`、`--ring-offset: 0px`。

### 7.2 文字色（本项目补充，非 craft 原文）

craft 用 `text-muted-foreground`（= `--foreground-50`）作次要文字。本项目实测该档在暗色下仅 3.76:1，不满足 WCAG AA，故另设：

```css
--foreground-muted: var(--foreground-80);    /* 次要文字 */
--foreground-subtle: var(--foreground-70);   /* 占位符 */
```

这是**有意偏离**，原因是可访问性；craft 未做此校准。

---

## 8. 动效

```
duration:      0.4s
spring bounce: 0.2
入场缩放:       0.25 → 1
入场模糊:       7px → 0
内容缓动:       cubic-bezier(0.2, 0.8, 0.2, 1)
```

出处 `packages/ui/src/components/ui/Island.tsx:94-101,135`。组件级过渡多为 `transition-colors`；浮层用 `animate-in/out` + `fade-0` + `zoom-95` + `slide-in-from-*-2`。

---

## 9. 排版

```css
--font-sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, ...;
--font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
--font-size-base: 15px;
```

组件默认 `text-sm`（13.13px），正文 `text-base`（15px），辅助 `text-xs`（11.25px）。字重只用 `font-medium`(500) 与 `font-semibold`(600)。

---

## 10. 布局

### 10.1 面板几何

```
PANEL_GAP            6px    相邻面板间距
PANEL_EDGE_INSET     6px    最外层面板到窗口边缘
RADIUS_EDGE          14px (macOS) / 8px  贴窗口边缘的角
RADIUS_INNER         10px   面板之间的角
PANEL_MIN_WIDTH      440px  内容面板最小宽度
SASH_HIT_WIDTH       8px    拖拽热区
SASH_LINE_WIDTH      2px    视觉线
```

出处 `apps/electron/src/renderer/components/app-shell/panel-constants.ts`。

**坑**：sash 作为 flex item 插在两个面板之间时，父级 gap 会生效两次，需在 sash 两侧各加 `-(gap/2)` 负 margin 才能让视觉间距精确等于 6px。

### 10.2 内外圆角反差

贴窗口边缘用 14px、面板之间用 10px、组件用 5.63px——**由外向内递减**。这个反差是 craft 视觉辨识度的主要来源。

### 10.3 明确不采用

| craft 的 | 不采用的原因 |
|---|---|
| `PanelStackContainer` 多面板堆叠 | 服务于多 session 并行，笔记应用无此需求 |
| workspace 切换器 | 本项目无多工作区概念 |
| kanban / ActiveTasksBar | agent 任务编排 UI |
| shader 背景（`@paper-design/shaders`） | 与笔记应用的安静基调不符 |

---

## 11. 落到本项目

本项目是 **Vue 3 + Element Plus**，没有 Tailwind。落地方式：

1. **token 层**（§2/§3/§4/§5）→ `src/styles/tokens.css`，纯 CSS 变量，可 1:1 移植。
2. **Tailwind 接入层** → `src/styles/tailwind.css`，把 token 经 `@theme inline` 暴露成工具类。
   用 `inline` 是为了让工具类引用 `var(--x)` 而非复制其值——只有这样切换 `.dark` 时
   `bg-foreground` 之类才会跟着重算。有了它就能直接写 craft 那套 `/3 /5 /10 /15` alpha 台阶。
3. **组件规格**（§6/§7）→ 两条路并行：
   - 存量 Element Plus：`src/styles/element-plus-theme.css` 用 EP 变量逼近，上限约七成——
     EP 的间距节奏与交互细节改不动。
   - 新组件：用 **shadcn-vue**（基于 reka-ui，与 craft 同为 shadcn 体系），
     组件类名与变体结构可逐条对照移植，不必再手工翻译成 CSS。

### 11.0 为什么引入 Tailwind

v0.1 曾把「不引入 Tailwind」列为硬约束，但那条约束没有论证过，且与同一份文档推荐
shadcn-vue 自相矛盾（shadcn-vue 的 dependencies 里就有 tailwindcss）。

真正的理由是**消除翻译层**：craft 的规格本身就是 Tailwind 类名，不引入就得逐条手工译成
CSS，而 v0.1 的两处误读恰恰发生在翻译环节。§7 那套 alpha 台阶有 8 档、遍布 72 个组件，
手写意味着上百条 `oklch(from ...)`；用原子类则是 `bg-foreground/5` 一句。

### 11.1 EP 变量对照（关键项）

| craft 规格 | EP 变量 |
|---|---|
| 主按钮 `bg-foreground text-background` | `--el-button-bg-color: var(--foreground)`；`--el-button-text-color: var(--background)` |
| 圆角 5.63px | `--el-border-radius-base` |
| 输入框透明底 + `foreground/15` 边框 | `--el-fill-color-blank: transparent`；`--el-border-color: oklch(from var(--foreground) l c h / 0.15)` |
| 组件高度 33.75px | `--el-component-size` |
| 禁用 `opacity-50` | 需额外规则，EP 默认改色不改透明度 |

⚠️ EP 部分规则（如 `.el-pager li.is-active{color:var(--el-color-white)}`）与覆盖规则特异性相同，需提高一级选择器才压得住。

---

## 12. 现状与差距

### 已落地

- §2 色彩（含 oklab 修正）、§4 阴影、§5 层级、§10.1 面板几何
- 暗色双主题、字面色值与裸 px 字号清零、WCAG AA 明暗全达标
- **v0.1 误读返工（2026-07-25）**：见下表

| 项 | 原状 | 现状 |
|---|---|---|
| 组件圆角 | 0（全直角） | `--radius-component: 0.375rem` = 5.625px，映射到 `--el-border-radius-base` |
| 主按钮 | accent 紫底 | `foreground` 底 + `background` 字，hover 用 `/90` alpha |
| 输入框 | EP 实色底 | `--el-input-bg-color: transparent` + `foreground/15` 边框，focus ring `foreground/30` |
| 组件高度 | 28/32/40 | `2rem` / `2.25rem` / `2.5rem` = 30/33.75/37.5 |
| 禁用态 | `opacity: 0.4` | `opacity: 0.5` |
| 分段控件选中 | accent 紫底 | `background` 底 + `foreground` 字（craft tabs 规格 §6.5） |
| 分页选中 | accent 紫底 | `foreground` 底 + `background` 字 |
| 开关选中 | accent（继承 EP primary） | `foreground`，未选中 `foreground/15`（§6.5） |

**关于 `--radius`**：它保持 `0`，这是**正确的**。craft 的 `--radius` 确实为 0（§3），
组件观感来自 Tailwind 的 `rounded-md`。v0.1 把两者读成一件事，才有了「全直角」。
EP 组件无法用工具类，故另设 `--radius-component` 供覆盖层使用。

返工后 `lint:css` 通过、`lint:contrast` 全部明暗场景 **0 处低于 AA**、`docs/design-current/`
19 张对照图已重截，其中 09/14 是确定性 Agent 内容态，10/15 是确定性长文编辑器内容态，
16/17 是确定性全局搜索内容态，18/19 是确定性笔记列表与信息栏内容态；
这些 fixture 都只修改内存状态，不写入 IndexedDB。

### 未落地

| 项 | 当前 | 应为 | 阻碍 |
|---|---|---|---|
| `--el-color-primary` | 仍是 accent | craft 中激活态用 `foreground` | 牵动 checkbox / radio / slider / progress / link 一批控件，且这些组件的 craft 规格尚未逐个查证。面积最大的四处（主按钮、分段、分页、开关）已单独改掉 |
| 按钮变体 | 4 种 EP type | 6 种（含 outline/ghost/link） | EP 变量做不到，需 shadcn-vue |
| 状态 alpha 台阶 | 固定档位 | §7 的 `/3 /5 /10 /15 /30 /80 /90` 体系 | 需逐组件改造 |

### 未开始

§8 动效、Tiptap 编辑器排版（`packages/ui/src/components/markdown/tiptap-editor.css`）、
间距节奏统一、**图标体系**（本文档尚无图标章节；craft 用 `lucide-react`，本项目是
`@icon-park/vue-next` 28 个文件 + `@element-plus/icons-vue` 17 个文件混用）。

---

## 13. 许可

craft-agents-oss 为 Apache-2.0。直接复制其 CSS 或代码片段需保留版权声明、在 `NOTICE` 标注来源、并在修改过的文件注明"基于 craft-agents-oss 修改"。本文档中的数值属设计规格，重新表述不构成代码复制。
