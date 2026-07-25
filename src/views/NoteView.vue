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

    <PanelSash v-if="showContext" />

    <SplitterPanel
      v-if="showContext"
      :order="3"
      size-unit="px"
      :default-size="contextWidth"
      :min-size="CONTEXT_MIN_WIDTH"
      :max-size="CONTEXT_MAX_WIDTH"
      @resize="onContextResize"
    >
      <PanelShell :edge="showChat ? 'none' : 'right'">
        <div class="side-panel side-panel--stacked">
          <AgentProposalInbox />
          <div class="side-panel__scroll">
            <NoteInfArea />
          </div>
        </div>
      </PanelShell>
    </SplitterPanel>

    <PanelSash v-if="showChat" />

    <SplitterPanel
      v-if="showChat"
      :order="4"
      size-unit="px"
      :default-size="chatWidth"
      :min-size="CHAT_MIN_WIDTH"
      :max-size="CHAT_MAX_WIDTH"
      @resize="onChatResize"
    >
      <PanelShell edge="right">
        <div class="side-panel">
          <AiArea
            :aiAreaWidth="chatWidth"
            :aiHistoryWidth="aiHistoryWidth"
            :showAiHistory="showAiHistory"
            @updateAiHistoryWidth="aiHistoryWidth = $event"
          />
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
import { useResizeObserver } from '@vueuse/core'
import { SplitterGroup, SplitterPanel } from 'reka-ui'
import SideBar from '../components/SideBar.vue'
import MainArea from '../components/MainArea.vue'
import AiArea from '../components/AiArea.vue'
import NoteInfArea from '../components/NoteInfArea.vue'
import AgentProposalInbox from '../components/AiAreaSubcomponents/AgentProposalInbox.vue'
import SearchAll from '../components/SearchAll.vue'
import PanelShell from '../components/layout/PanelShell.vue'
import PanelSash from '../components/layout/PanelSash.vue'
import { useLayoutStore } from '@/store'
import {
  CHAT_MAX_WIDTH,
  CHAT_MIN_WIDTH,
  CONTEXT_MAX_WIDTH,
  CONTEXT_MIN_WIDTH,
  EDITOR_MIN_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
} from '@/store/layoutStore'

// 布局状态已收编到 layoutStore，此处不再 provide —— 子组件直接用 store。
const layoutStore = useLayoutStore()
const {
  sidebarWidth,
  contextWidth,
  chatWidth,
  aiHistoryWidth,
  showSidebar,
  showContext,
  showChat,
  showAiHistory,
  showSearchDialog,
} = storeToRefs(layoutStore)

/** 侧栏或右侧面板收起时，主面板就接管了那一侧的窗口边缘，圆角要跟着变大。 */
const mainPanelEdge = computed<'left' | 'right' | 'both' | 'none'>(() => {
  const rightOccupied = showContext.value || showChat.value
  if (!showSidebar.value && !rightOccupied) return 'both'
  if (!showSidebar.value) return 'left'
  if (!rightOccupied) return 'right'
  return 'none'
})

function onSidebarResize(size: number): void {
  sidebarWidth.value = Math.round(size)
}

function onContextResize(size: number): void {
  contextWidth.value = Math.round(size)
}

function onChatResize(size: number): void {
  chatWidth.value = Math.round(size)
}

const containerRef = ref<HTMLElement | null>(null)

// 窗口变窄时按固定优先级自动收起面板，见 layoutStore.applyViewportWidth。
useResizeObserver(containerRef, (entries) => {
  layoutStore.applyViewportWidth(entries[0].contentRect.width)
})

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

.side-panel {
  height: 100%;
  overflow: hidden;
}

/* 提案区固定在顶部，笔记信息区自己滚动。 */
.side-panel--stacked {
  display: flex;
  flex-direction: column;
}

.side-panel__scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.main-area {
  height: 100%;
}
</style>
