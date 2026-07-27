# 前端体验改造：当前实现状态与剩余工作

日期：2026-07-25  
状态：实施中，最终目标已确认  
范围：Vue 对等技术栈、Craft Agents 视觉高度一致、Element Plus 全量退役、Tiptap 精修与 Agent 交互

## 1. 总体结论

### 1.1 最终目标

本任务的最终目标不是只做一轮局部美化，而是：

> 保留 Vue，不照搬 React；其余采用 Vue 生态中的对等技术栈，并让主要界面的视觉质感、
> 组件形态、排版、状态层次和动效与 Craft Agents 高度一致。

目标技术栈映射如下：

| Craft Agents | 本项目目标 | 说明 |
|---|---|---|
| React 18 | Vue 3 | 唯一明确保留的平台差异 |
| Jotai | Pinia | 使用 Vue 生态的状态管理层 |
| Radix UI | Reka UI | 使用 Vue 生态的无样式、无障碍组件原语 |
| shadcn 组件源码 | shadcn-vue / 基于 Reka 的自研组件 | 组件源码进入项目，不依赖重型主题组件库 |
| Tailwind 4 | Tailwind 4 | Token、尺寸与工具类保持同源 |
| Tiptap | Tiptap | 编辑器层直接同栈 |
| React 动效实现 | VueUse Motion 等 Vue 对等实现 | 复刻动效原则和视觉结果 |

“视觉高度一致”包括：

- 色彩、间距、圆角、阴影和字号；
- 按钮、输入框、菜单、弹层和列表等组件形态；
- Tiptap 排版；
- 状态表达和渐进披露；
- 面板、菜单、列表和任务状态动效。

“视觉高度一致”不等于照搬 Craft 的产品信息架构。Craft 是 Agent 工作台，本项目是本地优先的
AI 笔记应用，因此 workspace、kanban、多 Agent 面板等功能形态不属于复刻范围。

### 1.2 当前里程碑

当前已经完成设计基础、v0.2 布局、高频编辑界面、全局搜索、笔记列表、笔记信息栏、
统一反馈层、侧栏管理区（垃圾箱 / 收藏夹 / 标签管理）和 Agent 会话面与 craft 的
逐项视觉对齐。应用已经从
“Element Plus 默认组件拼装”进入“具备自有设计语言和可持续验收机制”的阶段。

这只是最终目标中的阶段性里程碑，不能视为整个前端对齐任务基本完成。

尚未完成的核心工作包括：

1. Element Plus 全量退役；
2. 设置与导入页面的组件改造，以及 DocChatContent 单体拆分；
3. 系统性的装饰动效与性能验收；
4. 使用真实持久化数据完成端到端任务流验收；
5. Agent 成果闭环。

其中，Agent 成果闭环已经按当前产品决策暂缓，不属于近期继续推进的范围；技术栈对齐、
Element Plus 全量退役和视觉高度一致仍然是本任务的最终目标，不属于可选优化。

## 2. 已实现

### 2.1 设计基础

- 建立统一的颜色、字号、间距、圆角、阴影和层级 Token；
- 建立明暗主题及相应的语义色阶；
- 建立组件高度、焦点环、禁用态和文字对比度规范；
- 建立 CSS 自动守门，禁止新增字面色值、裸 `z-index` 和裸像素字号；
- 建立真实 Electron 页面取色的 WCAG AA 对比度审计。

主要实现位置：

- `src/styles/tokens.css`
- `src/styles/global.css`
- `src/styles/element-plus-theme.css`
- `scripts/check-css-tokens.ts`
- `scripts/check-contrast.ts`

### 2.2 v0.2 整体布局

应用已经改为：

```text
窄 Rail
  ├─ 笔记模式
  ├─ 会话模式
  └─ 提案模式

模式列表栏
  └─ 当前模式对应的列表

主内容栏
  └─ 编辑器 / 对话 / 提案详情

可选信息栏
  └─ 当前笔记的总结、标签、闪卡和关联对话
```

已完成：

- 固定窄 Rail；
- 笔记、会话、提案三种独立模式；
- 列表栏、主内容栏和信息栏的可调整宽度；
- 窄视口下按优先级自动折叠；
- 用户手动折叠意图与自动折叠状态分离；
- 面板宽度和模式持久化；
- 剪藏分屏与信息栏互斥协调。

主要实现位置：

- `src/views/NoteView.vue`
- `src/components/layout/AppRail.vue`
- `src/store/layoutStore.ts`

### 2.3 Tiptap 编辑器高频界面

已完成主要写作界面的视觉和交互精修：

- 长文标题、段落、列表、引用、代码块和表格排版；
- 编辑器工具栏；
- Bubble Menu；
- Slash Menu；
- 链接输入与笔记链接弹层；
- 图片控件和缩放交互；
- 表格上下文菜单；
- 搜索结果打开后的正文匹配位置跳转；
- 明暗主题长文内容态验收。

主要实现位置：

- `src/components/EditorCore/EditorCore.vue`
- `src/components/EditorCore/EditorToolbar.vue`
- `src/components/EditorCore/BubbleMenuContent.vue`
- `src/components/EditorCore/SlashCommandsList.vue`
- `src/components/EditorCore/NoteLinkModal.vue`
- `src/components/EditorCore/linkInputBox.vue`

### 2.4 全局搜索

全局搜索已经从简单结果列表升级为完整的检索入口。

已完成：

- 笔记与会话范围筛选；
- 标签过滤；
- 语义搜索开关；
- 标题、正文和混合命中的相关度排序；
- 安全的文本命中高亮；
- 结果来源、章节、更新时间和命中次数展示；
- 加载、索引、空结果、错误和重试状态；
- `↑`、`↓`、Enter、Escape 键盘操作；
- 点击正文结果后打开笔记并定位到接近匹配位置；
- 修复标题索引时间影响正文索引的缺陷；
- 搜索正文位置与最近标题单元测试。

主要实现位置：

- `src/components/SearchAll.vue`
- `src/store/searchStore.ts`
- `src/services/search/searchNavigation.ts`
- `src/store/searchStore.test.ts`

### 2.5 笔记列表

笔记列表的可见 Element Plus 树已经退役，替换为自研递归树。

已完成：

- 分层笔记树；
- 当前笔记状态；
- 收藏和知识库状态；
- 展开与折叠；
- 搜索时保留匹配结果的祖先层级；
- 多选与全选；
- 行级操作菜单；
- 新建子笔记；
- HTML5 拖放调整层级；
- Enter 和 Space 键盘打开；
- 空列表与无搜索结果状态；
- 树过滤、ID 展开和拖放目标逻辑单元测试。

主要实现位置：

- `src/components/SidebarSubcomponents/SidebarNoteList.vue`
- `src/components/SidebarSubcomponents/SidebarNoteTreeItem.vue`
- `src/components/SidebarSubcomponents/noteTreeView.ts`
- `src/components/SidebarSubcomponents/noteTreeView.test.ts`

### 2.6 笔记信息栏

总结、标签和闪卡三个区域的可见 Element Plus 控件已经退役。

已完成：

- 总结展示、空态、编辑和 AI 候选区；
- 标签展示、添加、删除、编辑和建议标签；
- 闪卡数量、候选、采用、丢弃、翻面和编辑对话框；
- 自研按钮、标签和无障碍对话框；
- 信息栏在明暗主题和真实内容密度下的视觉验收。

主要实现位置：

- `src/components/NoteInfArea.vue`
- `src/components/NoteInfAreaSubcomponents/SummarySection.vue`
- `src/components/NoteInfAreaSubcomponents/TagsSection.vue`
- `src/components/NoteInfAreaSubcomponents/FlashcardsSection.vue`
- `src/components/ui/UiButton.vue`
- `src/components/ui/UiTag.vue`
- `src/components/ui/UiDialog.vue`

### 2.7 Agent 界面

Agent 相关界面已经具备视觉和状态呈现基础：

- 工具执行状态；
- 引用与来源展示；
- 写入提案的列表与详情模式；
- 明暗主题 Agent 内容态；
- 确定性视觉 fixture。

这些实现解决了 Agent 工作区的视觉回归和状态表达问题，但不代表成果闭环已经完成。

#### 2.7.1 与 craft 会话面的逐项对齐

会话面（`DocChatContent.vue` + `AiHistoryList.vue`）已按 craft 源码逐项对齐。
参照文件：`packages/ui/src/lib/layout.ts`（`CHAT_LAYOUT`）、
`packages/ui/src/components/chat/{UserMessageBubble,TurnCard,SessionViewer}.tsx`、
`apps/electron/src/renderer/components/app-shell/{ChatDisplay,SessionItem}.tsx`、
`.../app-shell/input/{InputContainer,FreeFormInput}.tsx`、
`.../components/ui/entity-row.tsx`。

| 项 | craft 规格 | 本项目 |
|---|---|---|
| 消息容器 | `max-w-[840px]` / `px-5 py-8` / `space-y-2.5` | 56rem（@15px 即 840px）/ 同 |
| 用户消息 | 右对齐 `max-w-80%`、圆角 16px、`--user-message-bubble`、无阴影 | 同，新增同名 token |
| 助手消息 | 左对齐 `max-w-90%`、圆角 8px、`bg-background` + `shadow-minimal` | 同 |
| 角色标签 | 无，靠对齐与气泡形态区分 | 已删除「你 / UNPRESS」 |
| 消息操作 | 气泡角上 `opacity-0 group-hover` 浮出 | 同 |
| 消息区遮罩 | 上下 32px `maskImage` 渐隐 | 同（2rem） |
| 活动区 | 默认折叠，chevron 旋转 90°，步数徽标 + 一行摘要，展开态按会话存 localStorage（LRU 100） | 同 |
| 活动行 | `gap-2 py-0.5` + `w-3 h-3` 状态图标 | 同（原为绝对定位圆点 + 时间轴连线） |
| 状态徽标 | `px-1.5 py-0.5 rounded-[4px] bg-background shadow-minimal text-[10px]`；成败用 `color-mix 5%` + `shadow-tinted` | 同，新增 `--shadow-tinted` token |
| 输入容器 | `rounded-[12px] bg-background`，`shadow-minimal` → 聚焦 `shadow-middle`，无边框 | 同，新增 `--shadow-middle` token |
| 输入工具条 | `px-2 py-2` + `border-t`，按钮 `h-7 rounded-[6px]` | 同 |
| 发送键 | `h-7 w-7 rounded-full` + `ArrowUp` | 同（原为纸飞机图标的方形键） |
| 会话列表项 | `EntityRow`：`rounded-[8px] py-3`、选中 2px 强调条 + 3% 底、标题 + 预览两行、`titleTrailing` 时间悬停让位给更多按钮 | 同（原为 `el-tree`） |

新增 token：`--user-message-bubble`、`--radius-bubble`、`--shadow-middle`、
`--shadow-tinted`（含暗色下退化为纯描边）。

一处刻意保留的偏差：craft 会话面正文用 `text-[13px]`，本项目字号标度收敛为九档
（设计系统 §3），13px 无对应档位，统一取 `--app-text-xs`（12px）。

**期间修掉的三个 bug**（均为既有问题，对齐时暴露）：

1. **发送按钮完全不可点**。`.chat-content` 用 `height: 100%`，在这条父链下解出 820px
   塞进 752px 的 `el-main`，父级 `overflow: hidden` 把底部 68px 裁掉 —— 正好是输入区
   工具条。改为 `flex: 1 1 0` + `min-height: 0`；`.messages` 也补了 `min-height: 0`，
   否则长对话同样会把输入区挤走。
2. **`.message` 有三组重复定义**（`.trace-cand-table` 更多，8 组），新规则只覆盖部分
   属性，旧的 `background-color` 与 `align-self` 会漏出来，曾把用户气泡画成通栏灰条。
   已删除过时的两组。
3. **来源项的 `el-tooltip` 浮层盖住来源标题**，对比度审计因此报 1.00:1。
   该文件的 8 处 `el-tooltip` 全部换成原生 `title`，Agent 视图已无 EP 浮层。

主要实现位置（本轮新增）：

- `src/components/AiAreaSubcomponents/AiBarSubcomponents/turnExpansion.ts` + 单测
- `src/components/AiAreaSubcomponents/AiHistorySubcomponents/sessionPreview.ts` + 单测

### 2.8 统一反馈层

`ElMessage` / `ElMessageBox` 已经全量退役，替换为自研的 Toast / Confirm / Prompt 服务。

已完成：

- 队列纯逻辑层：语气默认时长、重复反馈原地累加计数、溢出优先淘汰自动消失条目；
- 四种语气（成功、错误、警告、提示）的左色条 + 图标表达；
- 错误详情（等宽、可滚动）与可重试操作按钮；
- 长任务提示：确定进度、不确定进度扫动，结束时原地转为成功或失败；
- 鼠标悬停与焦点进入时暂停自动消失，离开后按剩余时间续计；
- Confirm / Prompt 的 Promise 化 API，取消走 `resolve(false)` / `resolve(null)`，
  不再 `reject('cancel')`，292 处调用点里的 `if (error !== 'cancel')` 哨兵判断全部删除；
- 同一时刻只渲染一个对话框，其余请求排队；
- 对话框支持 `data-autofocus`，输入型对话框直接聚焦并全选输入框；
- 提示走 `--z-overlay`，压在 `--z-modal` 的对话框之上；
- `prefers-reduced-motion` 下关闭进出场、位移与扫动动画；
- 确定性视觉 fixture + 明暗两套 WCAG AA 对比度审计。

主要实现位置：

- `src/services/feedback/feedbackQueue.ts`
- `src/services/feedback/index.ts`
- `src/components/ui/UiToastStack.vue`
- `src/components/ui/UiPromptDialog.vue`
- `src/components/ui/UiFeedbackHost.vue`
- `src/views/FeedbackLayerEvalView.vue`
- `src/services/feedback/feedbackQueue.test.ts`
- `src/services/feedback/feedbackService.test.ts`

反馈层刻意不走 Pinia：它要在 store 内部和组件上下文之外被调用，那些位置不保证已有
active pinia 实例；模块级 `shallowRef` 没有这个前提，调用方式也与旧的 `ElMessage`
一致，替换调用点时不必改控制流。

`src/services/feedback/` 下带一个 `{"type": "module"}` 的 `package.json`，与
`aiGeneration` / `noteProposals` 等同级目录一致 —— 缺了它，`src/store/*.ts`
在 `node:test` 下会以 CJS 链接该模块，命名导入直接报
`does not provide an export named 'toast'`。

### 2.9 侧栏管理区（垃圾箱 / 收藏夹 / 标签管理）

三个管理页面的 Element Plus 组件已全量退役，头部结构与笔记列表统一。

已完成：

- 垃圾箱：扁平列表、搜索、全选与批量永久删除、行内恢复与永久删除、清空垃圾箱、
  更新时间、两种空态；
- 收藏夹：可点击打开笔记（含当前笔记高亮与键盘可达）、搜索、全选与批量取消收藏、
  行内星标切换、两种空态；
- 标签管理：标签云、搜索、**标签使用次数**、全选与批量删除、新建标签走 prompt 对话框
  （含空名与重名即时校验）、两种空态；
- 全应用残留的 18 处英文提示文案统一为中文（收口原 §4.2 的遗留项）。

一并修掉的三个既有缺陷：

1. **`el-tree` 被当成列表用**：`trashNotes` / `favoriteNotes` 都是扁平数组，模板却把
   缩进设为 0、隐藏展开图标。改为普通列表后，过滤与全选不再需要通过组件实例方法
   （`filter()` / `setCheckedKeys()`）绕一圈；
2. **「清空垃圾箱」是死代码**：`emptyTrash` 在组件里定义了，但模板没有任何入口、
   也没有 `defineExpose`，功能根本点不到；
3. **头部信息架构错位**：全选框被塞进搜索框的 `#prepend` 插槽，且一旦有选中就把整个
   搜索框替换成只读的 `"3 selected"` 假输入框。

以及三处布局缺陷（原本就存在，行样式统一后被放大）：

| 位置 | 问题 |
|---|---|
| `SideBar.vue` 的 `.divider` | `var(--border)`（5% alpha）再叠 `opacity: 0.6` ≈ 3%，肉眼不可见；两段列表贴在一起会被读成同一个列表 |
| `SideBar.vue` 的 `.management-area` | `flex: 0 0 33.33%` 把高度死锁在 1/3，内容少时下方空一大片 |
| `SidebarManagement.vue` / `SidebarNoteList.vue` | 根元素都写了 `height: 100%`，在 flex 容器里等于声明「我要全高」，把管理区挤压出滚动条 |

主要实现位置：

- `src/components/SidebarSubcomponents/SidebarTrash.vue`
- `src/components/SidebarSubcomponents/SidebarFavorites.vue`
- `src/components/SidebarSubcomponents/SidebarTags.vue`
- `src/components/ui/UiCheckbox.vue`（含 indeterminate 三态）
- `src/components/ui/UiSearchField.vue`
- `src/components/ui/UiTag.vue`（新增 `selected` 反相选中态）
- `src/utils/datetime.ts` + `datetime.test.ts`
- `src/views/ManagementWorkspaceEvalView.vue`

原语按「从真实场景里长出来」的方式抽取，不预先设计：`UiSearchField` / `UiCheckbox`
在改垃圾箱时落成共用组件，收藏夹与标签管理作为第二、第三个消费者检验 API，
同时把笔记列表也切了过去，避免留下两份逐渐漂移的实现。侧栏日期用
`formatCompactDate`（`7/22`）而非搜索面板的 `formatUpdatedAt`（`7月22日`）——
后者在 270px 宽的侧栏里要吃掉三成宽度，标题全变省略号。

## 3. 部分实现

### 3.1 Element Plus 渐进退役

高频笔记编辑路径已经开始使用自研组件，但 Element Plus 尚未全量退役。

当前仍有 35 个 Vue 文件包含 `<el-*>` 模板组件（阶段起点 38），主要集中在：

- AI 对话与 AI 历史；
- 设置页；
- 导入与网页剪藏；
- 少数编辑器辅助界面；
- 提案列表与详情；
- 状态栏和部分顶层壳组件。

直接导入 Element Plus 的源码文件已从 34 个降到 12 个：消息与确认服务退役后，
剩下的全部是真正在用 `<el-*>` 组件的文件（外加 `main.ts` 里的插件注册）。
导入 `@element-plus/icons-vue` 的文件同期从 12 个降到 10 个。

下列文件已经彻底不再引用 Element Plus：

- `src/components/NoteInfAreaSubcomponents/` 的四个 section
- `src/components/SidebarSubcomponents/` 的 `SidebarNoteList` / `SidebarTrash` /
  `SidebarFavorites` / `SidebarTags`
- `src/store/noteStore.ts`、`docChatStore.ts`、`aiChatStore.ts`、`tagStore.ts`

因此当前还不能删除 Element Plus 依赖和主题兼容层，但阻塞点已经只剩模板组件本身。

按组件类型看，剩余 `<el-*>` 用量集中在少数几个原语上，它们决定了后续阶段的实际工作量：

| 组件 | 剩余处数 | 替代物 |
|---|---:|---|
| `el-button` | 113 | `UiButton`（已就绪） |
| `el-icon` | 45 | 多数可直接换 icon-park 组件，无需包装 |
| `el-tooltip` | 39 | 尚缺 |
| `el-input` | 33 | 尚缺通用版（`UiSearchField` 只覆盖搜索场景） |
| `el-table` / `el-form` / `el-slider` / `el-select` | 设置页专有 | 留到第三阶段 |

### 3.2 Tiptap 精修

主要写作路径已经完成，但以下辅助组件仍保留部分旧实现：

- AI 内容框；
- AI Writer；
- 编辑器文内搜索；
- 笔记目录；
- 部分图片交互；
- 少数旧弹层和状态反馈。

Markdown 往返和编辑器核心测试目前没有回归，但 P6 仍不能视为完全结束。

### 3.3 装饰动效

当前已有：

- 基础 transition；
- 对话框进出场；
- 搜索面板和部分菜单动效；
- `prefers-reduced-motion` 降级。

尚未形成统一的 P5 动效阶段，面板、列表、消息和任务状态的动画仍不一致。

### 3.4 Agent 提案

当前已有提案模式、列表、详情和状态模型。

尚未完成完整的产品闭环：

```text
对话产生结果
  → 展示证据
  → 展示写入差异
  → 用户接受或拒绝
  → 写入笔记
  → 可撤销、可追踪
```

## 4. 尚未实现

### 4.1 Agent 成果闭环

这是当前最重要但已明确暂缓的产品能力。

缺少：

- 对话结果到写入提案的稳定入口；
- 提案与引用证据的完整绑定；
- 写入前差异预览；
- 接受、拒绝和部分接受；
- 写入后的撤销；
- 提案状态的持久化与追踪；
- 完整端到端测试。

### 4.2 反馈层的剩余接线

统一反馈层本身已经完成（见 §2.8），但下列接线仍待补：

- 业务代码仍有大量 `catch` 只打 `console.error` 加一句笼统失败提示，
  没有把 `detail` 与「重试」操作接上，`toast.task` 的长任务能力目前只有
  网页剪藏和 RAG 重建两处在用。

英文提示文案已全部收口为中文，此项不再是遗留问题。

### 4.3 剩余设置与导入页面

管理区三页已完成（见 §2.9）。尚需改造：

- AI 设置；
- MCP 设置；
- 存储设置；
- 外观设置；
- 导入；
- 网页剪藏。

这一批的门槛不在页面本身，而在缺失的两个原语：通用 `UiInput`（33 处 `el-input`）
与 `UiTooltip`（39 处 `el-tooltip`）。仍按「从真实场景里长出来」的方式，
在改第一个设置页时落成，不预先设计。

管理区还剩一处未做：三个视图靠工具栏图标的高亮区分，面板本身没有标题，
点开后不清楚当前在哪个视图。这属于 `SidebarToolBar` 的职责，三页都改完后统一处理。

### 4.4 AI 对话区域

会话面已按 craft 逐项对齐（见 §2.7.1）：消息气泡、活动区、输入区、会话列表项
四块的视觉规格已经一致。剩余项：

- **`DocChatContent.vue` 仍是 2905 行单体**。`frontend-craft-alignment-plan.md` §P4
  写明「最大单体，建议先拆分再改」。本轮是在不拆分的前提下改的视觉，
  再往下（结构化输入、多附件、流式缓冲）不拆会很难收敛。
  建议拆成「消息渲染 / 输入区 / trace 面板」三个组件，拆分单独一次提交、不改视觉。
- 该文件仍有 `el-input` / `el-button` / `el-segmented` / `el-select` / `el-dialog`
  等 EP 组件（`el-tooltip` 已清零），要等 `UiInput` / `UiSelect` 建好后替换；
- 流式、停止、失败与重试的反馈尚未接到统一反馈层的 `toast.task` 与 `action` 上；
- 长回答滚动行为、完整键盘与无障碍检查未做。

craft 有而我们**没有对应数据形态**、因此没有实现的部分（不是遗漏）：

- **错误 / 系统消息气泡**：craft 的 `SystemMessage` 有 error / warning / info 三态
  （`destructive 3%` 底 + `shadow-tinted`）。我们的消息流里没有 `error` 角色，
  凭空加 UI 无意义；`--shadow-tinted` token 已备好，等真有错误态时直接用。
- **多窗口 pop-out、附件预览、子任务树连接线**：分别依赖多窗口、附件与子 agent，
  本项目都没有。

### 4.5 系统性动效

还需要统一：

- 面板展开与折叠；
- 弹层、菜单和下拉框；
- 列表新增、删除和重排；
- 流式消息追加；
- 任务项完成；
- 信息区渐进披露；
- 减少动效模式；
- Electron Performance 面板下的 60fps 验收。

### 4.6 真实数据端到端验收

目前视觉场景使用不写入 IndexedDB 的确定性 fixture，适合视觉回归，但不能替代真实任务流。

仍需使用真实持久化数据完整验证：

1. 新建笔记并写入中文长文；
2. 插入代码块、表格和公式；
3. 使用 AI 对话完成一次检索回答；
4. 检查引用能否回到真实笔记；
5. 生成总结、标签和闪卡；
6. 使用全局搜索找回正文；
7. 剪藏真实网页；
8. 切换暗色主题重走关键流程；
9. 重启应用后确认状态恢复。

### 4.7 文档收口

本次已经同步修正核心实施计划与产品路线，不再把 P0 + P1 + P3 的第一里程碑写成最终范围。

后续仍需检查其他历史记录中引用的旧 P0–P6 状态，确保它们都遵循同一口径：

- 最终目标是 Vue 对等技术栈与 Craft 视觉高度一致；
- P0 + P1 + P3 只是已经完成的第一里程碑；
- P4、P5、P6 仍属于必须继续完成的任务；
- Element Plus 兼容层是迁移状态，不是最终架构。

### 4.8 构建与性能技术债

当前生产构建通过，但仍存在非阻塞警告：

- Vite vendor chunk 超过 5 MB；
- Sass legacy JS API 弃用警告；
- Worker plugin 配置弃用提示；
- `editor.ts` 同时被静态和动态导入，无法独立拆包。

这些问题不阻塞当前交付，但应在正式发版优化阶段处理。

## 5. 验证状态

当前自动化结果：

| 检查 | 结果 |
|---|---:|
| Store / UI 逻辑测试 | 94 / 94 通过 |
| Editor / Eval 测试 | 40 / 40 通过 |
| `npm run test:ci` 全量 | 全部通过，0 失败 |
| 测试门禁覆盖自检 | 116 个测试文件，1 个已登记豁免 |
| Electron 明暗对比度场景 | 24 个场景全部达到 WCAG AA |
| 低于 WCAG AA 的文字 | 0 处 |
| 视觉基线 | 29 张 |
| TypeScript / Vue 类型检查 | 通过 |
| ESLint | 通过 |
| CSS Token 护栏 | 通过 |
| Renderer 生产构建 | 通过 |
| Electron 构建产物检查 | 97 个 JS 文件通过 |

新增的列表与信息栏内容态：

- `docs/design-current/18-sidebar-info-workspace.png`
- `docs/design-current/19-sidebar-info-workspace-dark.png`

新增的统一反馈层内容态：

- `docs/design-current/20-feedback-layer.png`
- `docs/design-current/21-feedback-layer-dark.png`

新增的侧栏管理区内容态：

- `docs/design-current/22-trash-workspace.png`
- `docs/design-current/23-trash-workspace-selected.png`（已选态工具栏）
- `docs/design-current/24-trash-workspace-dark.png`
- `docs/design-current/25-favorites-workspace.png`
- `docs/design-current/26-favorites-workspace-dark.png`
- `docs/design-current/27-tags-workspace.png`
- `docs/design-current/28-tags-workspace-dark.png`

Agent 会话面对齐后的内容态：

- `docs/design-current/09-agent-workspace.png`（活动区折叠态，craft 默认）
- `docs/design-current/29-agent-activity-expanded.png`（活动区展开态）
- `docs/design-current/14-agent-workspace-dark.png`

管理区的开合是 `SideBar.vue` 的局部状态，fixture 无法直接置位，因此
`ManagementWorkspaceEvalView` 只喂数据，进入视图靠场景表里的 `clicks`
（`i-icon-all-application` 打开管理区，再点 `i-icon-folder-focus` / `i-icon-tag-one`
切换视图）。`23-trash-workspace-selected` 的第二次点击命中 `ui-checkbox__input`，
用来拍已选态。

> 跑 Electron 验证脚本前必须用 `cross-env ELECTRON=true vite build` 构建。
> `npm run build` 走的是 web base（`/assets/...` 绝对路径），Electron 以 `file://`
> 加载会整页白屏，而对比度审计在空白页上会「全部达标」—— 假绿灯。
> `baseline:capture` 有 20 KB 白屏兜底检查，`check-contrast` 没有。

## 6. 推荐后续顺序

### 第一阶段：统一反馈层（已完成）

Toast、Confirm、Prompt 已建立，`ElMessage` 与 `ElMessageBox` 已全量退役，
详见 §2.8。后续页面改造直接用 `@/services/feedback`，不要再引入新的反馈实现。

### 第二阶段：管理页面（已完成）

垃圾箱、收藏夹、标签管理三页已改造完毕，详见 §2.9。产出的共用原语
`UiCheckbox` / `UiSearchField` / `UiTag（selected）` 与 `formatCompactDate`
可直接用于后续页面。

推进纪律（沿用 `frontend-craft-alignment-plan.md` §P4 的口径）：**按屏推进，
不按组件类型推进**，每屏独立可验收；但原语在第一次真实需要时就落成
`src/components/ui/` 下的共用组件，不留页面内局部样式等日后收敛。

### 第三阶段：设置、导入和剪藏

依次改造：

1. 设置页；
2. 导入；
3. 网页剪藏。

开工前先补 `UiInput` 与 `UiTooltip`（见 §4.3），它们是这一批的实际门槛。

### 第四阶段：AI 对话区域

集中处理：

- 会话列表；
- 对话工具栏；
- 消息区；
- 流式与错误状态；
- 剩余 Element Plus 控件。

### 第五阶段：系统性装饰动效

在主要组件形态稳定之后统一加入动效，并完成减少动效与性能验收。

### 第六阶段：真实数据验收和文档收口

使用真实数据走完整任务流，修复行为问题并更新所有规划文档。

### 暂缓项

Agent 成果闭环继续保持暂缓，除非产品优先级重新调整。

## 7. 当前交付边界

当前完成的是：

> 可复现、可测试、具有统一设计语言的主要笔记工作区，搜索、编辑器、列表、信息栏和
> 侧栏管理区的高频体验，以及全应用统一的 Toast / Confirm / Prompt 反馈层。

当前尚未完成的是：

> 设置与 AI 对话区域的组件退役、完整动效、真实数据端到端验证，
> 以及 Agent 结果写回知识库的完整产品闭环。
