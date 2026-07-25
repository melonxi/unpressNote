# UnpressNote 前端设计系统（对齐 Craft Agents）

版本：v0.1
日期：2026-07-25
来源参考：[craft-ai-agents/craft-agents-oss](https://github.com/craft-ai-agents/craft-agents-oss) @ Apache-2.0，commit 取自 2026-07-24 的 `main`
适用范围：`src/` 下全部 Vue 组件、`src/styles/`、Element Plus 主题层
配套文档：[前端对齐实施计划](./frontend-craft-alignment-plan.md)

---

## 0. 这份文档要解决什么

当前前端的问题不是「组件不够」，而是**没有设计系统**：`src/styles/global.css` 里是 60 多个手工调出来的 hex 值（`--gray-1` 到 `--gray-5`、`--primary-light/dark`、`--hover-primary`…），彼此没有推导关系。改一个主色要手动调二十处，加暗色模式等于重写一遍色板。

Craft Agents 的做法正相反：**6 个基色 + 数学推导出全部层级**。这份文档把它的推导规则提取出来，改写成 UnpressNote 能直接用的形式。

### 0.1 必须先说清楚的边界

Craft Agents 是 **agent 工作台**（多会话并行、任务看板、消息网关），核心对象是 session；UnpressNote 是**本地优先的 AI 笔记应用**，核心对象是 note。两者信息架构不同，**不能整体照搬**。

具体到可借鉴程度：

| 层次 | 可借鉴度 | 说明 |
|---|---|---|
| 设计 token（色彩/阴影/层级/排版） | **完全可借鉴** | 纯 CSS 变量，框架无关，可 1:1 移植 |
| 布局几何（面板间距/圆角嵌套/resize） | **高** | 你的 SideBar/MainArea/NoteInfArea 与它的 LeftSidebar/MainContentPanel/RightSidebar 是同构的 |
| 动效规格（时长/缓动/弹性） | **高** | 数值可直接抄，实现换成 Vue Transition 或 @vueuse/motion |
| 编辑器交互 | **高** | **双方都用 Tiptap**，扩展思路甚至部分逻辑可移植 |
| 通用组件外观（按钮/输入/菜单/对话框） | 中 | 视觉规格可抄，实现要重写（React+Radix → Vue） |
| 信息架构（多会话、看板、workspace 切换） | **低** | 属于 agent 工作台形态，笔记应用套上去是错配 |
| 具体业务组件 | **不借鉴** | automations / messaging / browser 等与本项目无关 |

**结论：借鉴 token 层和布局层，不借鉴信息架构层。**

### 0.2 技术可行性

Craft 的 token 层重度使用 `oklch()`、`color-mix()` 和相对颜色语法 `oklch(from var(--x) l c h / 0.05)`。支持情况：

| 特性 | 最低 Chromium | 本项目 |
|---|---|---|
| `oklch()` | 111 | ✅ |
| `color-mix()` | 111 | ✅ |
| 相对颜色语法 `oklch(from ...)` | 119 | ✅ |

本项目 Electron 32.3.3 → Chromium 128，**三项全部支持**，且 Electron 是单一确定的运行时，不存在浏览器兼容包袱。这是能直接抄 token 层的前提。

---

## 1. 视觉语言原则

从 Craft 的实现里提炼出的七条，按重要性排序：

1. **6 色封顶。** 全应用只有 background、foreground、accent、info、success、destructive 六个基色。其余全部由这六个推导。禁止再引入第七个 hex 值。
2. **层级靠混合，不靠新色。** 需要「浅一点的灰」时用 `color-mix(in oklch, var(--foreground) 5%, var(--background))`，不新增 `--gray-6`。
3. **两种变体语义分明。** `/50` 是 alpha 透明（用于边框、hover、遮罩，会透出底下内容）；`-50` 是向背景混合的实色（用于需要不透明的场合）。混用会在叠加时出现脏色。
4. **组件直角，容器圆角。** 组件级 `--radius: 0`，但面板级有 10px / 14px 圆角。这个反差是 Craft 视觉辨识度的主要来源——内部锐利、外壳柔和。
5. **阴影承担边界职责。** 不用 1px border 描边，而是多层 box-shadow，第一层是 `0 0 0 1px rgba(foreground-rgb, 0.06)` 的 ring。暗色模式下阴影不透明度翻倍（0.08 → 0.15）。
6. **暗色是一等公民。** `.dark` class 切换，六个基色各给一套值，其余推导公式完全复用。
7. **z-index 语义化。** 从 `--z-base` 到 `--z-splash` 共 16 档，禁止裸写数字。

---

## 2. Token 层（可直接落地）

以下内容替换 `src/styles/global.css` 的色彩部分。**这一段是本文档最可直接执行的产出，逐字粘贴即可生效。**

### 2.1 基色与推导

```css
:root {
  /* === 6 基色 === */
  --background:  oklch(0.98 0.003 265);
  --foreground:  oklch(0.185 0.01 270);
  --accent:      oklch(0.58 0.22 293);   /* 紫 —— 品牌色、主操作 */
  --info:        oklch(0.75 0.16 70);    /* 琥珀 —— 提示、待确认 */
  --success:     oklch(0.55 0.17 145);   /* 绿 —— 就绪、成功 */
  --destructive: oklch(0.58 0.24 28);    /* 红 —— 错误、破坏性操作 */

  /* === RGB 副本（阴影 ring 用，CSS 无法从 oklch 直接取 rgb 分量） === */
  --foreground-rgb:  38, 36, 42;
  --accent-rgb:      104, 78, 133;
  --info-rgb:        180, 120, 40;
  --success-rgb:     34, 120, 60;
  --destructive-rgb: 180, 60, 50;

  /* === 文字变体（向 foreground 混合以保证对比度） === */
  --success-text:     color-mix(in oklab, var(--success) 50%, var(--foreground));
  --destructive-text: color-mix(in oklab, var(--destructive) 50%, var(--foreground));
  --info-text:        color-mix(in oklab, var(--info) 50%, var(--foreground));

  /* === 实色阶梯（向 background 混合） === */
  --foreground-2:  color-mix(in oklch, var(--foreground) 2%,  var(--background));
  --foreground-3:  color-mix(in oklch, var(--foreground) 3%,  var(--background));
  --foreground-5:  color-mix(in oklch, var(--foreground) 5%,  var(--background));
  --foreground-10: color-mix(in oklch, var(--foreground) 10%, var(--background));
  --foreground-20: color-mix(in oklch, var(--foreground) 20%, var(--background));
  --foreground-30: color-mix(in oklch, var(--foreground) 30%, var(--background));
  --foreground-40: color-mix(in oklch, var(--foreground) 40%, var(--background));
  --foreground-50: color-mix(in oklch, var(--foreground) 50%, var(--background));
  --foreground-60: color-mix(in oklch, var(--foreground) 60%, var(--background));
  --foreground-70: color-mix(in oklch, var(--foreground) 70%, var(--background));
  --foreground-80: color-mix(in oklch, var(--foreground) 80%, var(--background));
  --foreground-90: color-mix(in oklch, var(--foreground) 90%, var(--background));
  --foreground-95: color-mix(in oklch, var(--foreground) 95%, var(--background));

  /* === 语义别名 === */
  --border:  oklch(from var(--foreground) l c h / 0.05);
  --input:   oklch(from var(--foreground) l c h / 0.1);
  --ring:    oklch(from var(--foreground) l c h / 0.25);
  --muted:   oklch(from var(--foreground) l c h / 0.05);
  --muted-foreground: var(--foreground-50);
  --surface: var(--background);

  /* === 排版 === */
  --font-sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI",
               "PingFang SC", "Microsoft YaHei", Roboto, sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  --font-size-base: 15px;

  /* === 几何 === */
  --radius: 0rem;
  --spacing: 0.25rem;

  /* === 阴影不透明度 === */
  --shadow-border-opacity: 0.08;
  --shadow-blur-opacity: 0.06;
}

.dark {
  --background:  oklch(0.2 0.005 270);
  --foreground:  oklch(0.92 0.005 270);
  --accent:      oklch(0.65 0.20 293);
  --info:        oklch(0.70 0.16 70);
  --success:     oklch(0.60 0.17 145);
  --destructive: oklch(0.70 0.19 22);

  --foreground-rgb:  227, 226, 229;
  --accent-rgb:      118, 92, 147;
  --info-rgb:        200, 140, 60;
  --success-rgb:     50, 140, 80;
  --destructive-rgb: 200, 80, 70;

  --shadow-border-opacity: 0.15;
  --shadow-blur-opacity: 0.12;

  /* 阶梯与语义别名全部复用 :root 的公式，无需重写 —— 
     color-mix 会自动用新的 foreground/background 重新计算。
     唯一需要重声明的是上面这些不能推导的量。 */
}
```

> **注意暗色模式的省力点**：`--foreground-*` 阶梯和 `--border` / `--input` / `--ring` 在 `.dark` 里**不需要重写**，因为它们是基于 `var(--foreground)` 和 `var(--background)` 的公式，基色一换就自动重算。Craft 原文件里重复写了一遍是冗余（它需要兼容 Tailwind 的 `@theme inline` 静态提取）；我们没有这个约束，可以省掉一半。

### 2.2 阴影

```css
:root {
  --shadow-minimal:
    rgba(var(--foreground-rgb), 0.06) 0 0 0 1px,
    rgba(0,0,0, var(--shadow-blur-opacity)) 0 1px 1px -0.5px,
    rgba(0,0,0, var(--shadow-blur-opacity)) 0 3px 3px -1.5px;

  --shadow-flat:
    rgba(var(--foreground-rgb), 0.06) 0 0 0 1px;

  --shadow-medium:
    rgba(var(--foreground-rgb), 0.06) 0 0 0 1px,
    rgba(0,0,0,0.06) 0 1px 1px -0.5px,
    rgba(0,0,0,0.06) 0 3px 3px -1.5px,
    rgba(0,0,0,0.06) 0 6px 6px -3px,
    rgba(0,0,0,0.04) 0 12px 12px -6px;

  --shadow-hero:
    rgba(var(--foreground-rgb), 0.06) 0 0 0 1px,
    rgba(0,0,0,0.06) 0 1px 1px -0.5px,
    rgba(0,0,0,0.06) 0 3px 3px -1.5px,
    rgba(0,0,0,0.06) 0 6px 6px -3px,
    rgba(0,0,0,0.04) 0 12px 12px -6px,
    rgba(0,0,0,0.03) 0 24px 32px -12px,
    rgba(0,0,0,0.02) 0 48px 64px -24px;
}
```

用途约定：`--shadow-flat` 用于列表项/内联卡片；`--shadow-minimal` 用于下拉、popover；`--shadow-medium` 用于面板、对话框；`--shadow-hero` 只用于启动页和全屏浮层。

### 2.3 层级

```css
:root {
  --z-base: 0;        --z-local: 10;      --z-sticky: 20;
  --z-titlebar: 40;   --z-panel: 50;      --z-dropdown: 100;
  --z-tooltip: 150;   --z-modal: 200;     --z-overlay: 300;
  --z-fullscreen: 350;
  --z-floating-backdrop: 390;  --z-floating-menu: 400;
  --z-splash: 600;
}
```

Element Plus 的 popper 默认 z-index 从 2000 起跳，需要在初始化时压到本标度内，见 §5.2。

### 2.4 滚动条

```css
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--border); border-radius: 4px; }
::-webkit-scrollbar-thumb:hover { background: var(--muted-foreground); }

/* 悬停才显形的滚动条：给父元素加 .group */
.scrollbar-hover::-webkit-scrollbar { width: 4px; }
.scrollbar-hover::-webkit-scrollbar-thumb { background: transparent; }
.group:hover .scrollbar-hover::-webkit-scrollbar-thumb { background: var(--border); }
```

---

## 3. 旧变量映射表

`src/styles/global.css` 现有变量到新 token 的对应关系。**迁移时逐条替换，替换完删除旧变量**，不要长期并存。

| 旧变量 | 新 token | 备注 |
|---|---|---|
| `--white` / `--surface-color` | `var(--background)` | |
| `--gray-1` `#F8F9FA` | `var(--foreground-2)` | |
| `--gray-2` `#E9ECEF` | `var(--foreground-5)` | |
| `--gray-3` `#DEE2E6` | `var(--foreground-10)` | |
| `--gray-4` `#CED4DA` | `var(--foreground-20)` | |
| `--gray-5` `#373232` | `var(--foreground-90)` | |
| `--text-primary` `#32323C` | `var(--foreground)` | |
| `--text-secondary` `#78787E` | `var(--foreground-50)` | |
| `--text-inverted` | `var(--background)` | 暗色下自动反转，不必再手工指定 |
| `--border-color` `#C8C8DC` | `var(--border)` | |
| `--border-color-dark` | `var(--foreground-20)` | |
| `--primary-color` `#6667AB` | `var(--accent)` | 色相 285→293 基本一致，**饱和度由 0.11 提到 0.22**，会明显更鲜艳 |
| `--primary-light` | `color-mix(in oklch, var(--accent) 60%, var(--background))` | |
| `--primary-dark` / `--hover-primary` | `color-mix(in oklch, var(--accent) 85%, var(--foreground))` | |
| `--background-color` `#F0F2FF` | `var(--background)` | 旧值带蓝调，新值近中性，观感会变干净 |
| `--background-color-page` | `var(--foreground-2)` | |
| `--hover-background` | `var(--foreground-5)` | |
| `--error-color` | `var(--destructive)` | |
| `--success-color` | `var(--success)` | |
| `--warning-color` | `var(--info)` | **注意**：Craft 用 `info`（琥珀）表达警告，没有独立 warning |
| `--info-color` `#00BCD4` | — | **废弃**。青色不在 6 色系统内，原用途归并到 `--accent` 或 `--info` |
| `--secondary-color` 系列 | — | **废弃**。次要动作用 `--foreground-5` 底 + `--foreground` 字 |
| `--font-size-*` 九档 | 见下 | |

字号从九档命名制改为基于 15px 的相对标度：

| 旧 | 新 | rem |
|---|---|---|
| `--font-size-xxxsmall` 10px | `--text-2xs` | 0.667rem |
| `--font-size-xxsmall` 12px | `--text-xs` | 0.8rem |
| `--font-size-xsmall` 14px | `--text-sm` | 0.933rem |
| `--font-size-small` 16px | `--text-base` | 1rem（=15px，**基准变小 1px**） |
| `--font-size-medium` 18px | `--text-md` | 1.2rem |
| `--font-size-large` 20px | `--text-lg` | 1.333rem |
| `--font-size-xlarge` 24px | `--text-xl` | 1.6rem |
| `--font-size-xxlarge` 28px | `--text-2xl` | 1.867rem |
| `--font-size-xxxlarge` 32px | `--text-3xl` | 2.133rem |

---

## 4. 布局系统

### 4.1 面板几何

Craft 的常量（`apps/electron/src/renderer/components/app-shell/panel-constants.ts`），可直接采用：

```css
:root {
  --panel-gap: 6px;          /* 相邻面板间距 */
  --panel-edge-inset: 6px;   /* 最外层面板到窗口边缘 */
  --panel-radius-edge: 14px; /* 贴窗口边缘的圆角（macOS 原生圆角更大；Win/Linux 用 8px） */
  --panel-radius-inner: 10px;/* 面板之间的内部圆角 */
  --panel-min-width: 440px;  /* 内容面板最小宽度 */
  --sash-hit-width: 8px;     /* resize 热区宽度 */
  --sash-line-width: 2px;    /* resize 视觉线宽 */
}
```

非 macOS 平台把 `--panel-radius-edge` 覆盖为 8px（Craft 用 `isMac` 判断，我们可以在 `document.documentElement` 上挂 `data-platform`）。

**关键细节**：sash 插在两个 flex item 之间时，flex gap 会生效两次（item↔sash、sash↔item），所以 sash 两侧要用 `margin: -3px`（即 `-(gap/2)`）拉回，才能让视觉间距精确等于 6px。这个坑 Craft 在注释里专门写了。

### 4.2 与现有布局的对应

```
Craft                      UnpressNote 现状              动作
─────────────────────────────────────────────────────────────────
LeftSidebar             ↔  SideBar.vue                  面板化改造
NavigatorPanel          ↔  SidebarNoteList.vue          并入左栏或独立面板
MainContentPanel        ↔  MainArea.vue                 面板化 + 圆角
RightSidebar            ↔  NoteInfArea.vue              面板化 + 可折叠
（chat 在主面板内）      ↔  AiArea.vue                   保持，改用新 token
TopBar                  ↔  MainAreaTabBar.vue           视觉对齐
```

结构本身是同构的，**不需要重排信息架构**，主要工作是把「贴边填满」的排版改成「带间距的圆角面板」。

### 4.3 不采用的部分

- **PanelStackContainer 的多面板堆叠**：Craft 用它支持同屏多 session 并行，笔记应用没有这个需求，采用会徒增复杂度（该文件 274 行 + AppShell 3911 行的状态管理）。
- **WorkspaceSwitcher / CompactWorkspaceSwitcher**：多工作区切换，本项目无对应概念。
- **Kanban / ActiveTasksBar**：agent 任务编排 UI。

---

## 5. 组件规范

### 5.1 基础规格

| 元素 | 规格 |
|---|---|
| 按钮高度 | 28px（紧凑）/ 32px（默认）/ 40px（主操作） |
| 圆角 | 组件 0，面板 10/14px，滚动条 thumb 4px |
| 边框 | 不用 `border`，用 `box-shadow: var(--shadow-flat)` |
| 焦点环 | `outline: none` + `box-shadow: 0 0 0 1px var(--ring)` |
| 主按钮 | 底 `var(--accent)`，字 `var(--background)` |
| 次按钮 | 底 `var(--foreground-5)`，字 `var(--foreground)` |
| 危险按钮 | 底 `var(--destructive)`，字 `var(--background)` |
| 输入框 | 底 `var(--background)`，`box-shadow: 0 0 0 1px var(--input)` |
| 禁用态 | `opacity: 0.4`，不改色 |

### 5.2 Element Plus 适配

这是**最大的技术决策点**。47 个 Vue 文件在用 Element Plus，全量引入了 `element-plus/dist/index.css`。EP 的默认视觉（4px 圆角、蓝色主色、自带阴影体系、z-index 2000 起跳）与本设计系统冲突。

三条路线：

| 方案 | 做法 | 成本 | 能对齐到什么程度 |
|---|---|---|---|
| **A. 变量覆盖** | 用 EP 的 CSS 变量映射到新 token | 低（2–3 天） | 七成。EP 的圆角/间距/交互细节仍在 |
| **B. 全量替换** | 自研组件逐个替换 EP | 高（4–6 周） | 十成 |
| **C. 冻结 + 渐进退役**（推荐） | 存量 EP 先做 A；新组件一律自研；按屏幕逐个退役 | 中，可分摊 | 随时间趋近十成 |

方案 A 的覆盖层示例：

```css
:root {
  --el-color-primary: var(--accent);
  --el-color-success: var(--success);
  --el-color-warning: var(--info);
  --el-color-danger:  var(--destructive);
  --el-color-error:   var(--destructive);
  --el-bg-color:            var(--background);
  --el-bg-color-overlay:    var(--background);
  --el-text-color-primary:  var(--foreground);
  --el-text-color-regular:  var(--foreground-70);
  --el-text-color-secondary:var(--foreground-50);
  --el-border-color:        var(--border);
  --el-border-color-light:  var(--foreground-5);
  --el-border-radius-base:  0;
  --el-border-radius-small: 0;
  --el-fill-color-blank:    var(--background);
}
```

z-index 需要在 `main.ts` 初始化时压入本标度：

```ts
app.use(ElementPlus, { zIndex: 100 })  // 对齐 --z-dropdown
```

EP 的暗色模式依赖 `html.dark` class，与本设计系统的 `.dark` 约定一致，需额外 `import 'element-plus/theme-chalk/dark/css-vars.css'`。

### 5.3 动效规格

Craft 的 Island 组件（`packages/ui/src/components/ui/Island.tsx`）定义的主规格：

```
duration:        0.4s
spring bounce:   0.2
入场缩放:         0.25 → 1
入场模糊:         7px → 0
内容缓动:         cubic-bezier(0.2, 0.8, 0.2, 1)
```

Vue 侧实现建议：布局位移用 CSS `transition`（`transition: all 0.4s cubic-bezier(0.2,0.8,0.2,1)`）；需要弹性的浮层用 `@vueuse/motion` 的 spring preset。**不建议为此引入 GSAP**——规格里只有一个 spring 和一条 cubic-bezier，CSS + 一个轻量库足够。

---

## 6. 可直接移植的 Tiptap 资产

双方都用 Tiptap，这是整个借鉴里代码复用度最高的部分。Craft 侧相关文件：

```
packages/ui/src/components/markdown/tiptap-editor.css
packages/ui/src/components/markdown/extensions/animated-task-item.css
```

`animated-task-item` 是任务项勾选时的动画扩展，本项目的 flashcards / 任务列表可直接借鉴其 CSS 与扩展结构（注意 Apache-2.0 需保留 NOTICE 归属）。

---

## 7. 验收标准

设计系统落地的完成定义：

1. `src/styles/global.css` 中不存在裸 hex 值（`--foreground-rgb` 等 RGB 副本除外）。
2. 全局搜索 `#[0-9a-fA-F]{6}` 在 `src/**/*.vue` 的 `<style>` 块中零命中。
3. 明暗两套主题下，所有屏幕对比度符合 WCAG AA（正文 4.5:1，大字 3:1）。
4. z-index 裸数字在 `src/` 下零命中。
5. 切换 `.dark` class 后无需刷新，全应用即时响应。

---

## 8. 许可与归属

Craft Agents 采用 Apache-2.0。本项目若直接复制其 CSS 或代码片段，需要：

- 保留原始版权声明；
- 在项目 `NOTICE` 文件中标注来源；
- 修改过的文件注明「基于 craft-agents-oss 修改」。

本文档中的 token 数值属于「设计规格」，重新表述与改写不构成代码复制，但**直接粘贴 CSS 块的部分建议按上述要求归属**。
