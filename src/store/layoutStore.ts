import { computed, ref, watch, type Ref } from 'vue'
import { defineStore } from 'pinia'

/**
 * 布局状态的单一事实来源。
 *
 * 此前这些状态散在 NoteView.vue 里，通过 12 个 provide 向下传播，导致：
 * 没有统一读写入口、跨组件改状态困难、宽度不持久化（重启回到默认值）。
 *
 * 本 store 起于 P3.1，v0.2 布局（窄导航条 + 模式 + 两栏）在此基础上加了
 * activeMode。设计见 docs/next/frontend-layout-redesign.md §5。
 */

const STORAGE_KEY = 'layoutState'

/**
 * 顶级模式。决定第二、三栏的全部内容，是 v0.2 布局的一等概念。
 *
 * 'chat'      跨笔记的 agent 会话（会话列表 + 消息流）
 * 'notes'     笔记（笔记列表 + 编辑器 + 上下文抽屉）
 * 'proposals' 待审提案（提案列表 + diff 预览）
 */
export type LayoutMode = 'chat' | 'notes' | 'proposals'

const LAYOUT_MODES: readonly LayoutMode[] = ['chat', 'notes', 'proposals']

function isLayoutMode(value: unknown): value is LayoutMode {
  return typeof value === 'string' && (LAYOUT_MODES as readonly string[]).includes(value)
}

/** 与 docs/next/frontend-layout-redesign.md §3.1 的尺寸规格一致。 */
export const RAIL_WIDTH = 48
export const LIST_MIN_WIDTH = 240
export const LIST_MAX_WIDTH = 400
export const CONTEXT_MIN_WIDTH = 240
export const CONTEXT_MAX_WIDTH = 420
export const EDITOR_MIN_WIDTH = 440

// 会话栏尺寸。6.4 把 AiHistory 升为第二栏后，这两个常量随 chatWidth 一并退役。
export const CHAT_MIN_WIDTH = 320
export const CHAT_MAX_WIDTH = 640

interface PersistedLayout {
  activeMode: LayoutMode
  listWidth: number
  contextWidth: number
  chatWidth: number
  aiHistoryWidth: number
  showList: boolean
  showContext: boolean
  showChat: boolean
}

const DEFAULTS: PersistedLayout = {
  activeMode: 'notes',
  listWidth: 280,
  contextWidth: 280,
  chatWidth: 400,
  aiHistoryWidth: 200,
  showList: true,
  showContext: false,
  showChat: false,
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/**
 * 读取持久化布局，并兼容两代旧格式。
 *
 * 第一代（P3.3 之前）：右侧是单个「插件栏」，用 currentPlugin 在 AI 对话 /
 * 笔记信息 / 闪卡之间三选一。pluginBarWidth 归给对话栏，showPluginBar 按当时
 * 选中的插件归位。
 *
 * 第二代（四栏并列，v0.1）：sidebarWidth / showSidebar 是最左侧的导航栏。
 * v0.2 把它改成「第二栏」（三个模式共用），故改名 listWidth / showList；
 * 同时 showChat 不再是面板可见性，而是「上次停在会话模式」的意图，迁移为
 * activeMode: 'chat'。
 */
function loadPersisted(): PersistedLayout {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULTS }
    const parsed = JSON.parse(raw) as Record<string, unknown>

    const legacyPluginBarOpen = booleanOr(parsed.showPluginBar, false)
    const legacyPlugin = typeof parsed.currentPlugin === 'string' ? parsed.currentPlugin : null
    const legacyWidth = typeof parsed.pluginBarWidth === 'number' ? parsed.pluginBarWidth : null

    const showChat = booleanOr(parsed.showChat, legacyPluginBarOpen && legacyPlugin === 'aiArea')

    return {
      // 没有 activeMode 的旧数据：上次开着对话栏就落到会话模式，否则回笔记模式。
      activeMode: isLayoutMode(parsed.activeMode)
        ? parsed.activeMode
        : (showChat ? 'chat' : 'notes'),
      listWidth: numberOr(parsed.listWidth, numberOr(parsed.sidebarWidth, DEFAULTS.listWidth)),
      contextWidth: numberOr(parsed.contextWidth, DEFAULTS.contextWidth),
      chatWidth: numberOr(parsed.chatWidth, legacyWidth ?? DEFAULTS.chatWidth),
      aiHistoryWidth: numberOr(parsed.aiHistoryWidth, DEFAULTS.aiHistoryWidth),
      showList: booleanOr(parsed.showList, booleanOr(parsed.showSidebar, DEFAULTS.showList)),
      showContext: booleanOr(
        parsed.showContext,
        legacyPluginBarOpen && legacyPlugin !== null && legacyPlugin !== 'aiArea',
      ),
      showChat,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

export const useLayoutStore = defineStore('layout', () => {
  const persisted = loadPersisted()

  // 头尾高度是固定值，保留为 ref 是因为大量子组件通过 inject 拿到的就是 Ref<string>，
  // 迁移期保持同一类型可以让调用方零改动。
  const noteHeaderHeight = ref('50px')
  const noteFooterHeight = ref('30px')

  /** 当前模式。rail 上的三个位置与之一一对应。 */
  const activeMode = ref<LayoutMode>(persisted.activeMode)

  const listWidth = ref(persisted.listWidth)
  const contextWidth = ref(persisted.contextWidth)
  const chatWidth = ref(persisted.chatWidth)
  const aiHistoryWidth = ref(persisted.aiHistoryWidth)

  // 折叠状态分两层：userCollapsed 是用户的显式意图（持久化），
  // autoCollapsed 是窗口太窄时的临时降级（不持久化）。
  // 二者分开记录，窗口重新变宽时才能只还原自动收起的、而不覆盖用户的选择。
  const listUserCollapsed = ref(!persisted.showList)
  const contextUserCollapsed = ref(!persisted.showContext)
  const chatUserCollapsed = ref(!persisted.showChat)

  const listAutoCollapsed = ref(false)
  const contextAutoCollapsed = ref(false)
  const chatAutoCollapsed = ref(false)

  /**
   * 剪藏分屏占位导致的抽屉收起（布局文档 §1.4-3）。
   *
   * 刻意**不复用** `contextAutoCollapsed`：那个标志由视口宽度驱动，窗口一变宽
   * `applyViewportWidth` 就会把它清掉，而此时浏览器分屏可能还开着，抽屉会挤回来
   * 变成三层面板。两个原因必须各记一个标志。
   */
  const contextBrowserCollapsed = ref(false)

  const showList = computed(() => !listUserCollapsed.value && !listAutoCollapsed.value)
  const showContext = computed(() =>
    !contextUserCollapsed.value && !contextAutoCollapsed.value && !contextBrowserCollapsed.value)
  const showChat = computed(() => !chatUserCollapsed.value && !chatAutoCollapsed.value)

  const showAiHistory = ref(false)   // 会话内状态，不持久化
  const showSearchDialog = ref(false)

  /**
   * 切换模式。
   *
   * 模式切换不动任何面板的折叠态：用户在笔记模式收起过上下文抽屉，去会话模式
   * 转一圈回来，抽屉应该还是收起的。
   */
  function setMode(mode: LayoutMode): void {
    activeMode.value = mode
  }

  function toggleList(): void {
    const nextVisible = !showList.value
    listUserCollapsed.value = !nextVisible
    // 用户显式打开时清掉自动降级，否则点了没反应
    if (nextVisible) listAutoCollapsed.value = false
  }

  /** 笔记模式的上下文抽屉（摘要 / 标签 / 闪卡 / 相关对话）。 */
  function toggleContext(): void {
    const nextVisible = !showContext.value
    contextUserCollapsed.value = !nextVisible
    // 用户显式打开时清掉两类自动收起，否则点了没反应。
    // 分屏那一路连同关掉：用户此刻要的是抽屉，剪藏分屏让位。
    if (nextVisible) {
      contextAutoCollapsed.value = false
      contextBrowserCollapsed.value = false
    }
  }

  /**
   * 同步剪藏分屏的占位。
   *
   * 第三栏内部同时只允许一个副面板（§1.4-3）：网页分屏与上下文抽屉不共存，
   * 否则会出现三层嵌套面板。分屏关闭后抽屉自动还原 —— 但若用户在分屏期间
   * 显式收起过抽屉，那份意图记在 userCollapsed 里，不会被这里覆盖。
   */
  function syncBrowserSplit(open: boolean): void {
    contextBrowserCollapsed.value = open
  }

  /** AI 对话栏。与上下文栏彼此独立，可同屏。 */
  function toggleChat(): void {
    const nextVisible = !showChat.value
    chatUserCollapsed.value = !nextVisible
    if (nextVisible) chatAutoCollapsed.value = false
    if (!nextVisible) showAiHistory.value = false
  }

  function openChat(): void {
    chatUserCollapsed.value = false
    chatAutoCollapsed.value = false
  }

  /**
   * 视口宽度分档。见 docs/next/frontend-layout-redesign.md §3.2。
   *
   * 注意主进程设了 minWidth: 780，所以「导航抽屉化」那一档实际不可达，
   * 这里只保留三档。v0.2 拆掉对话栏后简化为两档，随 6.3 一并调整。
   */
  const TIER_ALL = 2      // ≥1270：四栏全开
  const TIER_NO_CONTEXT = 1 // 1000–1270：收起上下文栏
  const TIER_EDITOR_ONLY = 0 // <1000：上下文与对话都收起

  function tierOf(width: number): number {
    if (width >= 1270) return TIER_ALL
    if (width >= 1000) return TIER_NO_CONTEXT
    return TIER_EDITOR_ONLY
  }

  let lastTier: number | null = null

  /**
   * 按视口宽度调整自动降级。
   *
   * 只在跨档时生效，档内不重复施加 —— 否则用户在窄窗口下手动展开某栏后，
   * 下一次 resize 事件会立刻把它又收起来。
   */
  function applyViewportWidth(width: number): void {
    const tier = tierOf(width)
    if (tier === lastTier) return
    lastTier = tier

    contextAutoCollapsed.value = tier < TIER_ALL
    chatAutoCollapsed.value = tier < TIER_NO_CONTEXT
    listAutoCollapsed.value = false
  }

  function toggleAiHistory(): void {
    showAiHistory.value = !showAiHistory.value
  }

  function toggleSearch(): void {
    showSearchDialog.value = !showSearchDialog.value
  }

  function setListWidth(width: number): void {
    listWidth.value = Math.max(LIST_MIN_WIDTH, Math.min(LIST_MAX_WIDTH, width))
  }

  function setContextWidth(width: number): void {
    contextWidth.value = Math.max(CONTEXT_MIN_WIDTH, Math.min(CONTEXT_MAX_WIDTH, width))
  }

  function setChatWidth(width: number): void {
    chatWidth.value = Math.max(CHAT_MIN_WIDTH, Math.min(CHAT_MAX_WIDTH, width))
  }

  const snapshot = computed<PersistedLayout>(() => ({
    activeMode: activeMode.value,
    listWidth: listWidth.value,
    contextWidth: contextWidth.value,
    chatWidth: chatWidth.value,
    aiHistoryWidth: aiHistoryWidth.value,
    showList: !listUserCollapsed.value,
    showContext: !contextUserCollapsed.value,
    showChat: !chatUserCollapsed.value,
  }))

  let persistTimer: ReturnType<typeof setTimeout> | null = null
  watch(snapshot, (value) => {
    if (persistTimer) clearTimeout(persistTimer)
    persistTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
      } catch {
        // 存储不可用（如隐私模式）时静默降级为不持久化
      }
    }, 300)
  }, { deep: true })

  return {
    noteHeaderHeight,
    noteFooterHeight,
    activeMode,
    listWidth,
    contextWidth,
    chatWidth,
    aiHistoryWidth,
    showList,
    showContext,
    showChat,
    showAiHistory,
    showSearchDialog,
    setMode,
    toggleList,
    toggleContext,
    syncBrowserSplit,
    toggleChat,
    openChat,
    applyViewportWidth,
    toggleAiHistory,
    toggleSearch,
    setListWidth,
    setContextWidth,
    setChatWidth,
  }
})

export type LayoutStore = ReturnType<typeof useLayoutStore>

/** 供迁移期的组件把 store 字段当作 Ref 使用，避免调用方改写模板。 */
export type LayoutRef<T> = Ref<T>
