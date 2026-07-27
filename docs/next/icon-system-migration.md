# 图标统一到 Lucide

现状是四层都乱：两套图标库混用（IconPark 38 个文件、Element Plus 8 个文件、1 处手写 SVG）；
同一个动作有多个图标（关闭 3 种、新增 4 种、删除 4 种）；尺寸没标准，全项目只有 5 处显式写过；
线宽随尺寸漂移，小图标看着细、大图标看着粗。

换成 Lucide 一套，顺便把重复的合并掉。

## 换完是什么样

- 库：`lucide-vue-next`（1705 个图标，MIT 许可，免费商用）
- 现有 **91 个图标 → 78 个**，合并掉 13 个同义重复
- 已逐个核对，78 个目标图标在 Lucide 里全部存在

## 用法规范

三档尺寸，定义在 tokens.css：

| 档位 | 尺寸 | 用在哪 |
|---|---|---|
| `--icon-sm` | 16px | 正文内联、卡片里的小图标、状态点 |
| `--icon-md` | 18px | 按钮内（窗口头、工具栏、卡片操作） |
| `--icon-lg` | 20px | 左侧导航条 |

**尺寸与线宽一律不写在调用处**，由 global.css 的 `.lucide` 统一给：

```css
.lucide          { width: var(--icon-md); height: var(--icon-md); stroke-width: 2; }
.lucide.icon-sm  { width: var(--icon-sm); height: var(--icon-sm); stroke-width: 2.25; }
.lucide.icon-lg  { width: var(--icon-lg); height: var(--icon-lg); stroke-width: 1.8; }
```

调用处只写图标本身，需要非默认档位时加一个 class：

```vue
<Search />                       <!-- 默认 18px -->
<Settings class="icon-lg" />     <!-- 导航条 20px -->
```

**为什么用全局样式而不是包一层 `UiIcon` 组件**：项目里有大量 `<el-button :icon="X">` 和
`<component :is="item.icon">` 的用法，图标是以「组件引用」的形式存在数据结构里的，
包不进自定义组件。全局样式能一并覆盖这些场景，替换风险也低得多。

那三个 stroke-width 数值是「1.5px 目标线宽」换算到 Lucide 的 24 画布的结果（1.5 × 24 ÷ 尺寸）。
不这么算的话，同一个 stroke-width 在 16px 上会缩成 1.0px、20px 上是 1.25px，一排图标粗细不一。
IconPark 缺的就是这个换算，所以旧界面里小图标看着发虚。

## 一个动作只准一个图标

- 关闭 → `X`（弹窗、标签页、标签删除全用它）
- 新增 → `Plus`
- 删除 → `Trash2`
- 编辑 → `Pencil`（改内容）/ `SquarePen`（新建并编辑）

## 对照表

### 文本格式

| 现在 | 来源 | 换成 |
|---|---|---|
| `TextBold` | IconPark | `Bold` |
| `TextItalic` | IconPark | `Italic` |
| `TextUnderline` | IconPark | `Underline` |
| `Strikethrough` | IconPark | `Strikethrough` |
| `HighLight` | IconPark | `Highlighter` |
| `Fill` | IconPark | `Baseline` |
| `ClearFormat` | IconPark | `RemoveFormatting` |
| `Code` | IconPark | `Code` |
| `ListTwo` | IconPark | `List` |

### 文件与笔记

| 现在 | 来源 | 换成 |
|---|---|---|
| `Book` | IconPark | `Book` |
| `Notebook` | IconPark | `Notebook` |
| `Notes` | IconPark | `StickyNote` |
| `FileText` / `Document` | 两套混用 | `FileText` ← 合并 |
| `DocumentFolder` | IconPark | `FolderOpen` |
| `FileAddition` / `FileAdditionOne` | IconPark | `FilePlus` ← 合并 |
| `FileEditingOne` | IconPark | `FilePenLine` |
| `Newlybuild` | IconPark | `SquarePen` |

### 增删改

| 现在 | 来源 | 换成 |
|---|---|---|
| `Add` / `Plus` | 两套混用 | `Plus` ← 合并 |
| `Close` / `CloseSmall` | 两套混用 | `X` ← 合并 |
| `CloseOne` | IconPark | `CircleX` |
| `Delete` / `DeleteOne` / `DeleteThree` / `DeleteFour` | IconPark | `Trash2` ← 合并 |
| `Edit`（两套各有一个同名的） | 两套混用 | `Pencil` ← 合并 |
| `EditOne` | IconPark | `SquarePen` |
| `Save` | IconPark | `Save` |

### 状态与反馈

| 现在 | 来源 | 换成 |
|---|---|---|
| `Check` | IconPark | `Check` |
| `CheckOne` / `CircleCheckFilled` | 两套混用 | `CircleCheck` ← 合并 |
| `FullSelection` | IconPark | `SquareCheckBig` |
| `Loading` | IconPark | `LoaderCircle` |
| `Attention` | IconPark | `CircleAlert` |
| `Info` | IconPark | `Info` |
| `Lock` | IconPark | `Lock` |

### 导航与布局

| 现在 | 来源 | 换成 |
|---|---|---|
| `ExpandLeft` | IconPark | `PanelLeftClose` |
| `ExpandRight` | IconPark | `PanelLeftOpen` |
| `RightBar` | IconPark | `PanelRight` |
| `AllApplication` | IconPark | `LayoutGrid` |
| `Inbox` | IconPark | `Inbox` |
| `MoreOne` | IconPark | `Ellipsis` |
| `MoreTwo` | IconPark | `EllipsisVertical` |
| `ArrowDown` | Element Plus | `ChevronDown` |
| `ArrowUp` | IconPark | `ChevronUp` |
| `ArrowLeft` / `Left` | 两套混用 | `ArrowLeft` ← 合并 |
| `DoubleDown` | IconPark | `ChevronsDown` |
| `DoubleUp` | IconPark | `ChevronsUp` |
| `Right` | IconPark | `ArrowRight` |
| `FullScreen` | IconPark | `Maximize2` |
| `OffScreen` | IconPark | `Minimize2` |

### 会话与 AI

| 现在 | 来源 | 换成 |
|---|---|---|
| `Message` / `ChatLineRound` | 两套混用 | `MessageCircle` ← 合并 |
| `Communication` | IconPark | `MessagesSquare` |
| `Robot` | IconPark | `Bot` |
| `Magic` | IconPark | `Sparkles` |
| `MagicWand` | IconPark | `Wand` |
| `Send` | IconPark | `Send` |
| `AfferentTwo` | IconPark | `Share2` |

### 其它

| 现在 | 来源 | 换成 |
|---|---|---|
| `Search` | IconPark | `Search` |
| `Refresh` | IconPark | `RefreshCw` |
| `Play` | IconPark | `Play` |
| `VideoPlay` | Element Plus | `CirclePlay` |
| `PauseOne` | IconPark | `Pause` |
| `Star` | IconPark | `Star` |
| `FolderFocus` | IconPark | `FolderHeart` |
| `TagOne` | IconPark | `Tag` |
| `Setting` | IconPark | `Settings` |
| `Monitor` | IconPark | `Monitor` |
| `Browser` | IconPark | `Globe` |
| `Platte` | IconPark | `Palette` |
| `Clipboard` | IconPark | `Clipboard` |
| `CardTwo` | IconPark | `Layers` |
| `NewspaperFolding` | IconPark | `Newspaper` |
| `Warehousing` | IconPark | `Archive` |
| `ScreenshotTwo` | IconPark | `Camera` |
| `AfferentThree` | IconPark | `Import` |
| `DataAll` / `Datab` | IconPark | `Database` ← 合并 |
| `DataFile` | IconPark | `FileCode` |
| `LinkOne` / `LinkFour` | IconPark | `Link` ← 合并 |
| `Unlink` | IconPark | `Unlink` |
| `Redo` | IconPark | `Redo2` |
| `Connection` | Element Plus | `Plug` |
| `DataAnalysis` | Element Plus | `ChartColumn` |
| `UploadFilled` | Element Plus | `Upload` |

## 迁移顺序

已经做完，按以下顺序：

1. 装 `lucide-vue-next`，在 global.css 里定下 `.lucide` 规则
2. 用 `scripts/migrate-icons-to-lucide.ts` 批量替换 42 个文件（改 import、换标签、删 theme、去掉逐处的 size）
3. 手工收拾脚本处理不了的边角（见下节）
4. `DragHandleComponent.vue` 的手写 SVG 换成 Lucide 的 grip-vertical 图形
5. 卸载 `@icon-park/vue-next`。`@element-plus/icons-vue` 保留 —— 我们不再直接引用，
   但 element-plus 组件库自己依赖它（下拉箭头等内部图标）

## 加一条护栏

项目里已经有 `lint:css` 在管「不许写死颜色」，照着加一条管图标的：

- 禁止从 `@icon-park/vue-next` 和 `@element-plus/icons-vue` 引入
- 禁止绕过 `UiIcon` 直接写尺寸

已加进 `scripts/check-css-tokens.ts`（`npm run lint:css`），两条规则：
禁止从旧库 import、禁止在标签上直接写 `size` / `stroke-width`。

不加护栏的话，过几个月又会漂回去。

## 批量替换踩到的坑

脚本做的是全局标识符替换，会误伤同名的非图标标识符。以下是实际踩到并修掉的，
日后再做类似迁移可以直接对照：

| 误伤 | 后果 | 修法 |
|---|---|---|
| `event.key === 'ArrowUp'` 被换成 `'ChevronUp'` | 搜索框和斜杠命令的上下键导航失效 | 改回键盘事件的标准值 |
| TipTap 的 `import Document from '@tiptap/extension-document'` 被换成 `FileText` | 功能没坏，但变量名与实际内容对不上，且会和真的 FileText 图标撞名 | 改回 `Document`、`OrderedList` |
| 工具栏 `label: 'H1'` 被换成 `'Heading1'` | 三个标题按钮显示成重叠的长文字 | 改回 `H1` / `H2` / `H3` |
| 注释里的 `Refresh` / `Add` 被换掉 | 无功能影响，但读起来莫名其妙 | 改回中文注释 |

还有两类脚本处理不了、需要人工过的：

- **带别名的 import**（`Edit as WritingFluentlyIcon`）：模板里用的是别名，脚本只认原名。
  尤其是同一个文件里有好几行同源 import 时，只解析第一行会漏掉后面的。
- **语义映射不准**：机械替换只保证「有个图标」，不保证「是对的图标」。
  实际调整过两处 —— 发送按钮从 `ChevronUp` 改回 `ArrowUp`（chevron 是展开折叠的语汇），
  上标/下标从 `ChevronsUp/Down` 改成 Lucide 专门的 `Superscript` / `Subscript`。
