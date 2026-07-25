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

export type PluginName = 'aiArea' | 'noteInfArea' | 'flashcardsSection'

const STORAGE_KEY = 'layoutState'

/** 与 docs/next/frontend-layout-redesign.md §3.2 的尺寸规格一致。 */
export const SIDEBAR_MIN_WIDTH = 200
export const PLUGIN_BAR_MIN_WIDTH = 300

interface PersistedLayout {
  sidebarWidth: number
  pluginBarWidth: number
  aiHistoryWidth: number
  showSidebar: boolean
  showPluginBar: boolean
  currentPlugin: PluginName
}

const DEFAULTS: PersistedLayout = {
  sidebarWidth: 300,
  pluginBarWidth: 600,
  aiHistoryWidth: 200,
  showSidebar: true,
  showPluginBar: false,
  currentPlugin: 'aiArea',
}

function loadPersisted(): PersistedLayout {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULTS }
    const parsed = JSON.parse(raw) as Partial<PersistedLayout>
    return {
      sidebarWidth: typeof parsed.sidebarWidth === 'number' ? parsed.sidebarWidth : DEFAULTS.sidebarWidth,
      pluginBarWidth: typeof parsed.pluginBarWidth === 'number' ? parsed.pluginBarWidth : DEFAULTS.pluginBarWidth,
      aiHistoryWidth: typeof parsed.aiHistoryWidth === 'number' ? parsed.aiHistoryWidth : DEFAULTS.aiHistoryWidth,
      showSidebar: typeof parsed.showSidebar === 'boolean' ? parsed.showSidebar : DEFAULTS.showSidebar,
      showPluginBar: typeof parsed.showPluginBar === 'boolean' ? parsed.showPluginBar : DEFAULTS.showPluginBar,
      currentPlugin: parsed.currentPlugin ?? DEFAULTS.currentPlugin,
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
  const pluginBarWidth = ref(persisted.pluginBarWidth)
  const aiHistoryWidth = ref(persisted.aiHistoryWidth)

  const showSidebar = ref(persisted.showSidebar)
  const showPluginBar = ref(persisted.showPluginBar)
  const showAiHistory = ref(false)   // 会话内状态，不持久化
  const showSearchDialog = ref(false)

  const currentPlugin = ref<PluginName>(persisted.currentPlugin)

  function toggleSidebar(): void {
    showSidebar.value = !showSidebar.value
  }

  function togglePluginBar(): void {
    showPluginBar.value = !showPluginBar.value
    if (!showPluginBar.value) showAiHistory.value = false
  }

  function toggleAiHistory(): void {
    showAiHistory.value = !showAiHistory.value
  }

  function switchPlugin(plugin: PluginName): void {
    currentPlugin.value = plugin
  }

  function openPluginBar(): void {
    showPluginBar.value = true
    currentPlugin.value = 'aiArea'
  }

  function toggleSearch(): void {
    showSearchDialog.value = !showSearchDialog.value
  }

  function setSidebarWidth(width: number, maxWidth: number): void {
    sidebarWidth.value = Math.max(SIDEBAR_MIN_WIDTH, Math.min(maxWidth, width))
  }

  function setPluginBarWidth(width: number, maxWidth: number): void {
    pluginBarWidth.value = Math.max(PLUGIN_BAR_MIN_WIDTH, Math.min(maxWidth, width))
  }

  /** 容器尺寸变化时收敛宽度上限，避免面板超出可视区。 */
  function clampToContainer(containerWidth: number): void {
    sidebarWidth.value = Math.min(sidebarWidth.value, containerWidth / 3)
    pluginBarWidth.value = Math.min(pluginBarWidth.value, containerWidth * 2 / 3)
  }

  const snapshot = computed<PersistedLayout>(() => ({
    sidebarWidth: sidebarWidth.value,
    pluginBarWidth: pluginBarWidth.value,
    aiHistoryWidth: aiHistoryWidth.value,
    showSidebar: showSidebar.value,
    showPluginBar: showPluginBar.value,
    currentPlugin: currentPlugin.value,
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
    pluginBarWidth,
    aiHistoryWidth,
    showSidebar,
    showPluginBar,
    showAiHistory,
    showSearchDialog,
    currentPlugin,
    toggleSidebar,
    togglePluginBar,
    toggleAiHistory,
    toggleSearch,
    switchPlugin,
    openPluginBar,
    setSidebarWidth,
    setPluginBarWidth,
    clampToContainer,
  }
})

export type LayoutStore = ReturnType<typeof useLayoutStore>

/** 供迁移期的组件把 store 字段当作 Ref 使用，避免调用方改写模板。 */
export type LayoutRef<T> = Ref<T>
