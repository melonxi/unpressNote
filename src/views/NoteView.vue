<template>
  <div class="app-shell">
    <AppRail />

    <SplitterGroup ref="containerRef" direction="horizontal" class="app-shell__panels">
      <!-- 第二栏：随模式换内容的列表 -->
      <SplitterPanel
        v-if="showList"
        :order="1"
        size-unit="px"
        :default-size="listWidth"
        :min-size="LIST_MIN_WIDTH"
        :max-size="LIST_MAX_WIDTH"
        @resize="onListResize"
      >
        <PanelShell>
          <SideBar v-if="activeMode === 'notes'" />
          <AiHistory v-else-if="activeMode === 'chat'" class="fill" />
          <ProposalListPanel v-else />
        </PanelShell>
      </SplitterPanel>

      <PanelSash v-if="showList" />

      <!-- 第三栏：内容 -->
      <SplitterPanel :order="2" size-unit="px" :min-size="EDITOR_MIN_WIDTH">
        <PanelShell :edge="showDrawer ? 'none' : 'right'">
          <MainArea v-if="activeMode === 'notes'" class="main-area" />
          <AiBar v-else-if="activeMode === 'chat'" class="fill" />
          <ProposalDetailPanel v-else />
        </PanelShell>
      </SplitterPanel>

      <!-- 上下文抽屉：只在笔记模式存在，默认可收（§1.3） -->
      <PanelSash v-if="showDrawer" />

      <SplitterPanel
        v-if="showDrawer"
        :order="3"
        size-unit="px"
        :default-size="contextWidth"
        :min-size="CONTEXT_MIN_WIDTH"
        :max-size="CONTEXT_MAX_WIDTH"
        @resize="onContextResize"
      >
        <PanelShell edge="right">
          <div class="side-panel">
            <NoteInfArea />
          </div>
        </PanelShell>
      </SplitterPanel>
    </SplitterGroup>

    <search-all
      :model-value="showSearchDialog"
      @update:model-value="showSearchDialog = $event"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * 应用骨架 —— v0.2 布局：窄导航条 + 模式 + 两栏。
 * 设计见 docs/next/frontend-layout-redesign.md §1。
 *
 * rail 刻意放在 SplitterGroup **之外**：它宽度固定、不可拖拽，放进 splitter
 * 会让它变成可调整面板。
 *
 * 上下文抽屉虽然实现为顶层的第三个 SplitterPanel，但语义上属于笔记模式的
 * detail 区：只在该模式存在、默认可收、全开只需 1060px。这不是退回 v0.1 的
 * 四栏并列 —— 那一版的第四栏是「跨笔记的会话」，把它挂在单篇笔记旁边本身
 * 就与其生命周期不符（§0.1）。
 */
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { storeToRefs } from 'pinia'
import { useResizeObserver } from '@vueuse/core'
import { SplitterGroup, SplitterPanel } from 'reka-ui'
import SideBar from '../components/SideBar.vue'
import MainArea from '../components/MainArea.vue'
import AiHistory from '../components/AiAreaSubcomponents/AiHistory.vue'
import AiBar from '../components/AiAreaSubcomponents/AiBar.vue'
import NoteInfArea from '../components/NoteInfArea.vue'
import ProposalListPanel from '../components/proposals/ProposalListPanel.vue'
import ProposalDetailPanel from '../components/proposals/ProposalDetailPanel.vue'
import SearchAll from '../components/SearchAll.vue'
import AppRail from '../components/layout/AppRail.vue'
import PanelShell from '../components/layout/PanelShell.vue'
import PanelSash from '../components/layout/PanelSash.vue'
import { useGlobalStore, useLayoutStore } from '@/store'
import {
  CONTEXT_MAX_WIDTH,
  CONTEXT_MIN_WIDTH,
  EDITOR_MIN_WIDTH,
  LIST_MAX_WIDTH,
  LIST_MIN_WIDTH,
} from '@/store/layoutStore'

// 布局状态已收编到 layoutStore，此处不再 provide —— 子组件直接用 store。
const layoutStore = useLayoutStore()
const {
  activeMode,
  listWidth,
  contextWidth,
  showList,
  showContext,
  showSearchDialog,
} = storeToRefs(layoutStore)

/** 上下文抽屉只属于笔记模式；其他模式下即使 showContext 为真也不渲染。 */
const showDrawer = computed(() => activeMode.value === 'notes' && showContext.value)

// 剪藏分屏与上下文抽屉互斥（§1.4-3）。协调放在视图层而不是让两个 store 互相
// 引用：browser 的开合属于 globalStore，面板可见性属于 layoutStore，谁 import 谁
// 都会把两者耦合起来。
const globalStore = useGlobalStore()
const { showBrowser } = storeToRefs(globalStore)
watch(showBrowser, (open) => layoutStore.syncBrowserSplit(open), { immediate: true })

function onListResize(size: number): void {
  listWidth.value = Math.round(size)
}

function onContextResize(size: number): void {
  contextWidth.value = Math.round(size)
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
.app-shell {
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

/* rail 已占掉左侧固定宽度，剩余空间交给可拖拽的两栏。 */
.app-shell__panels {
  flex: 1;
  min-width: 0;
  display: flex;
  gap: var(--panel-gap);
}

.side-panel {
  height: 100%;
  overflow: auto;
}

/* AiHistory / AiBar 原先由 AiArea 用内联宽度驱动，升为独立栏后填满即可。 */
.fill {
  width: 100%;
  height: 100%;
}

.main-area {
  height: 100%;
}
</style>
