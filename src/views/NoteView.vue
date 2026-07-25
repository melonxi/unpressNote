<template>
  <el-container class="note-view" ref="containerRef">
    <!-- 修改侧边栏部分，添加 transition -->
    <transition name="slide-sidebar">
      <SideBar v-show="showSidebar" :style="{ width: `${sidebarWidth}px` }" />
    </transition>
    <!-- 左侧边栏调整器 -->
    <div v-show="showSidebar" class="resizer left-resizer" @mousedown="startResizing('sidebar', $event)"></div>
    <!-- 主要内容区域 -->
    <MainArea 
      class="main-area"
    />
    <!-- 插件栏调整器 -->
    <div v-show="showPluginBar" class="resizer plugin-bar-resizer" @mousedown="startResizing('pluginBar', $event)"></div>
    <!-- 插件栏 -->
    <transition name="slide-plugin">
      <div v-show="showPluginBar" class="plugin-bar" :style="{ width: `${pluginBarWidth}px` }">
        <AiArea v-show="currentPlugin === 'aiArea'" 
          :aiAreaWidth="pluginBarWidth"
          :aiHistoryWidth="aiHistoryWidth"
          :showAiHistory="showAiHistory"
          @updateAiHistoryWidth="aiHistoryWidth = $event"
        />
        <NoteInfArea v-show="currentPlugin === 'noteInfArea'" />
        <!-- 添加闪卡组件 -->
        <FlashcardsSection v-show="currentPlugin === 'flashcardsSection'" />
      </div>
    </transition>

    <!-- 添加 SearchAll 组件 -->
    <search-all
      :model-value="showSearchDialog"
      @update:model-value="showSearchDialog = $event"
    />
  </el-container>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { storeToRefs } from 'pinia'
import SideBar from '../components/SideBar.vue'
import MainArea from '../components/MainArea.vue'
import AiArea from '../components/AiArea.vue'
import NoteInfArea from '../components/NoteInfArea.vue'
import SearchAll from '../components/SearchAll.vue'
import { useResizeObserver } from '@vueuse/core'
import FlashcardsSection from '../components/NoteInfAreaSubcomponents/FlashcardsSection.vue'
import { useLayoutStore } from '@/store'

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

const startResizing = (type: 'sidebar' | 'pluginBar', event: MouseEvent): void => {
  event.preventDefault()
  const startX = event.clientX
  const startWidth = type === 'sidebar' ? sidebarWidth.value : pluginBarWidth.value

  const resize = (mouseMoveEvent: MouseEvent): void => {
    const deltaX = mouseMoveEvent.clientX - startX
    if (type === 'sidebar') {
      layoutStore.setSidebarWidth(startWidth + deltaX, window.innerWidth / 3)
    } else {
      layoutStore.setPluginBarWidth(startWidth - deltaX, window.innerWidth * 2 / 3)
    }
  }

  const stopResizing = (): void => {
    window.removeEventListener('mousemove', resize)
    window.removeEventListener('mouseup', stopResizing)
    document.body.style.cursor = 'default'
  }

  window.addEventListener('mousemove', resize)
  window.addEventListener('mouseup', stopResizing)
  document.body.style.cursor = 'col-resize'
}

const containerRef = ref<HTMLElement | null>(null)

useResizeObserver(containerRef, (entries) => {
  layoutStore.clampToContainer(entries[0].contentRect.width)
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
.note-view {
  z-index: 0;
  height: 100vh;
  background-color: transparent;
  position: relative;
  display: flex;
  width: 100%;
  overflow: hidden;
}

/* 调整器样式 */
.resizer {
  width: 3px;
  position: absolute;
  top: 0;
  bottom: 0;
  z-index: 10;
  cursor: col-resize;
  background-color: transparent;
}

.resizer:hover {
  background-color: var(--gray-3);
}

.resizer:active {
  background-color: var(--gray-3);
}

/* 确保其他组件在调整器之上 */
.el-container > * {
  position: relative;
  z-index: 2;
}

.plugin-bar {
  z-index: 2;
  height: 100vh;
  overflow: hidden;
  background-color: var(--background-color-page);
  will-change: transform, width;
  transform-origin: right;
}

/* 添加对话框样式确保在最上层 */
:deep(.el-dialog__wrapper) {
  z-index: 2000 !important;
}

/* 修改侧边栏过渡动画样式 */
.slide-sidebar-enter-active,
.slide-sidebar-leave-active {
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.slide-sidebar-enter-from,
.slide-sidebar-leave-to {
  transform: translateX(-100%);
  opacity: 0;
}

/* 修改插件栏过渡动画样式 */
.slide-plugin-enter-active,
.slide-plugin-leave-active {
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.slide-plugin-enter-from,
.slide-plugin-leave-to {
  transform: translateX(100%);
  opacity: 0;
}


.main-area {
  flex: 1;
  will-change: width;
  transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}


</style>
