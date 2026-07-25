<template>
  <SplitterGroup ref="containerRef" direction="horizontal" class="note-view">
    <SplitterPanel
      v-if="showSidebar"
      :order="1"
      size-unit="px"
      :default-size="sidebarWidth"
      :min-size="SIDEBAR_MIN_WIDTH"
      :max-size="SIDEBAR_MAX_WIDTH"
      @resize="onSidebarResize"
    >
      <PanelShell edge="left">
        <SideBar />
      </PanelShell>
    </SplitterPanel>

    <PanelSash v-if="showSidebar" />

    <SplitterPanel :order="2" size-unit="px" :min-size="EDITOR_MIN_WIDTH">
      <PanelShell :edge="mainPanelEdge">
        <MainArea class="main-area" />
      </PanelShell>
    </SplitterPanel>

    <PanelSash v-if="showPluginBar" />

    <SplitterPanel
      v-if="showPluginBar"
      :order="3"
      size-unit="px"
      :default-size="pluginBarWidth"
      :min-size="PLUGIN_BAR_MIN_WIDTH"
      @resize="onPluginBarResize"
    >
      <PanelShell edge="right">
        <div class="plugin-bar">
          <AiArea
            v-show="currentPlugin === 'aiArea'"
            :aiAreaWidth="pluginBarWidth"
            :aiHistoryWidth="aiHistoryWidth"
            :showAiHistory="showAiHistory"
            @updateAiHistoryWidth="aiHistoryWidth = $event"
          />
          <NoteInfArea v-show="currentPlugin === 'noteInfArea'" />
          <FlashcardsSection v-show="currentPlugin === 'flashcardsSection'" />
        </div>
      </PanelShell>
    </SplitterPanel>

    <search-all
      :model-value="showSearchDialog"
      @update:model-value="showSearchDialog = $event"
    />
  </SplitterGroup>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { storeToRefs } from 'pinia'
import { SplitterGroup, SplitterPanel } from 'reka-ui'
import SideBar from '../components/SideBar.vue'
import MainArea from '../components/MainArea.vue'
import AiArea from '../components/AiArea.vue'
import NoteInfArea from '../components/NoteInfArea.vue'
import SearchAll from '../components/SearchAll.vue'
import FlashcardsSection from '../components/NoteInfAreaSubcomponents/FlashcardsSection.vue'
import PanelShell from '../components/layout/PanelShell.vue'
import PanelSash from '../components/layout/PanelSash.vue'
import { useLayoutStore } from '@/store'
import { PLUGIN_BAR_MIN_WIDTH, SIDEBAR_MIN_WIDTH } from '@/store/layoutStore'

// 布局状态已收编到 layoutStore，此处不再 provide —— 子组件直接用 store。
const layoutStore = useLayoutStore()
const {
  sidebarWidth,
  pluginBarWidth,
  aiHistoryWidth,
  showSidebar,
  showPluginBar,
  showAiHistory,
  showSearchDialog,
  currentPlugin,
} = storeToRefs(layoutStore)

const SIDEBAR_MAX_WIDTH = 480
/** 编辑器最小宽度，见 docs/next/frontend-layout-redesign.md §3.2 */
const EDITOR_MIN_WIDTH = 440

/** 侧栏或插件栏收起时，主面板就接管了那一侧的窗口边缘，圆角要跟着变大。 */
const mainPanelEdge = computed<'left' | 'right' | 'both' | 'none'>(() => {
  if (!showSidebar.value && !showPluginBar.value) return 'both'
  if (!showSidebar.value) return 'left'
  if (!showPluginBar.value) return 'right'
  return 'none'
})

function onSidebarResize(size: number): void {
  sidebarWidth.value = Math.round(size)
}

function onPluginBarResize(size: number): void {
  pluginBarWidth.value = Math.round(size)
}

const containerRef = ref<HTMLElement | null>(null)

const handleKeyDown = (event: KeyboardEvent): void => {
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'f') {
    event.preventDefault()
    showSearchDialog.value = true
  }
  if (event.key === 'Escape' && showSearchDialog.value) {
    showSearchDialog.value = false
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
})
</script>

<style scoped>
/**
 * 面板化布局：面板之间留 --panel-gap，最外层到窗口边缘留 --panel-edge-inset。
 * 面板自身的圆角与阴影由 PanelShell 负责，这里只管排布。
 */
.note-view {
  z-index: var(--z-base);
  /* 不能用 100vh：顶部还有推理状态横幅，硬编码视口高度会把面板底部挤出可视区。 */
  flex: 1;
  min-height: 0;
  width: 100%;
  display: flex;
  overflow: hidden;
  gap: var(--panel-gap);
  padding: var(--panel-edge-inset);
  background-color: var(--foreground-3);
}

.plugin-bar {
  height: 100%;
  overflow: hidden;
}

.main-area {
  height: 100%;
}
</style>
