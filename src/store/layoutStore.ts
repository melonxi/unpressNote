import { computed, ref, watch, type Ref } from 'vue'
import { defineStore } from 'pinia'

/**
 * 布局状态的单一事实来源。
 *
 * 此前这些状态散在 NoteView.vue 里，通过 12 个 provide 向下传播，导致：
 * 没有统一读写入口、跨组件改状态困难、宽度不持久化（重启回到默认值）。
 *
 * 本 store 是 P3.1 的产物，只做搬迁不改行为；响应式降级与
 * userCollapsed/autoCollapsed 双标志在 P3.6 引入。
 * 设计见 docs/next/frontend-layout-redesign.md §5。
 */

const STORAGE_KEY = 'layoutState'

/** 与 docs/next/frontend-layout-redesign.md §3.2 的尺寸规格一致。 */
export const SIDEBAR_MIN_WIDTH = 240
export const SIDEBAR_MAX_WIDTH = 400
export const CONTEXT_MIN_WIDTH = 240
export const CONTEXT_MAX_WIDTH = 420
export const CHAT_MIN_WIDTH = 320
export const CHAT_MAX_WIDTH = 640
export const EDITOR_MIN_WIDTH = 440

interface PersistedLayout {
  sidebarWidth: number
  contextWidth: number
  chatWidth: number
  aiHistoryWidth: number
  showSidebar: boolean
  showContext: boolean
  showChat: boolean
}

const DEFAULTS: PersistedLayout = {
  sidebarWidth: 280,
  contextWidth: 280,
  chatWidth: 400,
  aiHistoryWidth: 200,
  showSidebar: true,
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
 * 读取持久化布局。
 *
 * 兼容 P3.3 之前的旧格式：那时右侧是单个「插件栏」，用 currentPlugin 在
 * AI 对话 / 笔记信息 / 闪卡之间三选一。现在拆成上下文与对话两个独立面板，
 * 旧的 pluginBarWidth 归给对话栏，showPluginBar 则按当时选中的插件归位。
 */
function loadPersisted(): PersistedLayout {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULTS }
    const parsed = JSON.parse(raw) as Record<string, unknown>

    const legacyPluginBarOpen = booleanOr(parsed.showPluginBar, false)
    const legacyPlugin = typeof parsed.currentPlugin === 'string' ? parsed.currentPlugin : null
    const legacyWidth = typeof parsed.pluginBarWidth === 'number' ? parsed.pluginBarWidth : null

    return {
      sidebarWidth: numberOr(parsed.sidebarWidth, DEFAULTS.sidebarWidth),
      contextWidth: numberOr(parsed.contextWidth, DEFAULTS.contextWidth),
      chatWidth: numberOr(parsed.chatWidth, legacyWidth ?? DEFAULTS.chatWidth),
      aiHistoryWidth: numberOr(parsed.aiHistoryWidth, DEFAULTS.aiHistoryWidth),
      showSidebar: booleanOr(parsed.showSidebar, DEFAULTS.showSidebar),
      showContext: booleanOr(
        parsed.showContext,
        legacyPluginBarOpen && legacyPlugin !== null && legacyPlugin !== 'aiArea',
      ),
      showChat: booleanOr(parsed.showChat, legacyPluginBarOpen && legacyPlugin === 'aiArea'),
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

  const sidebarWidth = ref(persisted.sidebarWidth)
  const contextWidth = ref(persisted.contextWidth)
  const chatWidth = ref(persisted.chatWidth)
  const aiHistoryWidth = ref(persisted.aiHistoryWidth)

  // 折叠状态分两层：userCollapsed 是用户的显式意图（持久化），
  // autoCollapsed 是窗口太窄时的临时降级（不持久化）。
  // 二者分开记录，窗口重新变宽时才能只还原自动收起的、而不覆盖用户的选择。
  const sidebarUserCollapsed = ref(!persisted.showSidebar)
  const contextUserCollapsed = ref(!persisted.showContext)
  const chatUserCollapsed = ref(!persisted.showChat)

  const sidebarAutoCollapsed = ref(false)
  const contextAutoCollapsed = ref(false)
  const chatAutoCollapsed = ref(false)

  const showSidebar = computed(() => !sidebarUserCollapsed.value && !sidebarAutoCollapsed.value)
  const showContext = computed(() => !contextUserCollapsed.value && !contextAutoCollapsed.value)
  const showChat = computed(() => !chatUserCollapsed.value && !chatAutoCollapsed.value)

  const showAiHistory = ref(false)   // 会话内状态，不持久化
  const showSearchDialog = ref(false)

  function toggleSidebar(): void {
    const nextVisible = !showSidebar.value
    sidebarUserCollapsed.value = !nextVisible
    // 用户显式打开时清掉自动降级，否则点了没反应
    if (nextVisible) sidebarAutoCollapsed.value = false
  }

  /** 笔记上下文栏（摘要 / 标签 / 闪卡 / 相关对话 / 提案）。 */
  function toggleContext(): void {
    const nextVisible = !showContext.value
    contextUserCollapsed.value = !nextVisible
    if (nextVisible) contextAutoCollapsed.value = false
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
   * 视口宽度分档。见 docs/next/frontend-layout-redesign.md §3.3。
   *
   * 注意主进程设了 minWidth: 780，所以「导航抽屉化」那一档实际不可达，
   * 这里只保留三档。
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
    sidebarAutoCollapsed.value = false
  }

  function toggleAiHistory(): void {
    showAiHistory.value = !showAiHistory.value
  }

  function toggleSearch(): void {
    showSearchDialog.value = !showSearchDialog.value
  }

  function setSidebarWidth(width: number): void {
    sidebarWidth.value = Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, width))
  }

  function setContextWidth(width: number): void {
    contextWidth.value = Math.max(CONTEXT_MIN_WIDTH, Math.min(CONTEXT_MAX_WIDTH, width))
  }

  function setChatWidth(width: number): void {
    chatWidth.value = Math.max(CHAT_MIN_WIDTH, Math.min(CHAT_MAX_WIDTH, width))
  }

  const snapshot = computed<PersistedLayout>(() => ({
    sidebarWidth: sidebarWidth.value,
    contextWidth: contextWidth.value,
    chatWidth: chatWidth.value,
    aiHistoryWidth: aiHistoryWidth.value,
    showSidebar: !sidebarUserCollapsed.value,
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
    sidebarWidth,
    contextWidth,
    chatWidth,
    aiHistoryWidth,
    showSidebar,
    showContext,
    showChat,
    showAiHistory,
    showSearchDialog,
    toggleSidebar,
    toggleContext,
    toggleChat,
    openChat,
    applyViewportWidth,
    toggleAiHistory,
    toggleSearch,
    setSidebarWidth,
    setContextWidth,
    setChatWidth,
  }
})

export type LayoutStore = ReturnType<typeof useLayoutStore>

/** 供迁移期的组件把 store 字段当作 Ref 使用，避免调用方改写模板。 */
export type LayoutRef<T> = Ref<T>
