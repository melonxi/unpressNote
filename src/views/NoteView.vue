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
import { ref, provide, onMounted, onUnmounted } from 'vue'
import SideBar from '../components/SideBar.vue'
import MainArea from '../components/MainArea.vue'
import AiArea from '../components/AiArea.vue'
import NoteInfArea from '../components/NoteInfArea.vue'
import SearchAll from '../components/SearchAll.vue'
import { useResizeObserver } from '@vueuse/core'
import FlashcardsSection from '../components/NoteInfAreaSubcomponents/FlashcardsSection.vue'

type PluginName = 'aiArea' | 'noteInfArea' | 'flashcardsSection'

// 定义响应式变量
const noteHeaderHeight = ref('50px')
const noteFooterHeight = ref('30px')
const sidebarWidth = ref(300)
const pluginBarWidth = ref(600)
const aiHistoryWidth = ref(200)

const showSidebar = ref(true)
const showPluginBar = ref(false)
const showAiHistory = ref(false)

const currentPlugin = ref<PluginName>('aiArea')

// 添加搜索对话框状态
const showSearchDialog = ref(false)

// 添加切换搜索对话框的方法
const toggleSearch = (): void => {
  showSearchDialog.value = !showSearchDialog.value
}

// 提供变量给子组件
provide('noteHeaderHeight', noteHeaderHeight)
provide('noteFooterHeight', noteFooterHeight)

provide('sidebarWidth', sidebarWidth)
provide('pluginBarWidth', pluginBarWidth)

provide('showSidebar', showSidebar)
provide('showPluginBar', showPluginBar)
provide('showAiHistory', showAiHistory)

provide('currentPlugin', currentPlugin)
provide('toggleSearch', toggleSearch)

// 切换函数
const toggleSidebar = (): void => {
  showSidebar.value = !showSidebar.value
}

const togglePluginBar = (): void => {
  showPluginBar.value = !showPluginBar.value
  if (!showPluginBar.value) {
    showAiHistory.value = false
  }
}

const toggleAiHistory = (): void => {
  showAiHistory.value = !showAiHistory.value
}

const switchPlugin = (plugin: PluginName): void => {
  currentPlugin.value = plugin
}

// 提供切换函数给子组件
provide('toggleSidebar', toggleSidebar)
provide('togglePluginBar', togglePluginBar)
provide('toggleAiHistory', toggleAiHistory)
provide('switchPlugin', switchPlugin)

// 添加常量
const MIN_SIDEBAR_WIDTH = 200
const MIN_PLUGIN_BAR_WIDTH = 300

// 调整大小函数
const startResizing = (type: 'sidebar' | 'pluginBar', event: MouseEvent): void => {
  event.preventDefault()
  const startX = event.clientX
  const startWidth = type === 'sidebar' ? sidebarWidth.value : pluginBarWidth.value

  const resize = (mouseMoveEvent: MouseEvent): void => {
    const deltaX = mouseMoveEvent.clientX - startX
    let newWidth: number
    if (type === 'sidebar') {
      newWidth = Math.max(MIN_SIDEBAR_WIDTH, Math.min(window.innerWidth /3, startWidth + deltaX))
      sidebarWidth.value = newWidth
    } else if (type === 'pluginBar') {
      newWidth = Math.max(MIN_PLUGIN_BAR_WIDTH, Math.min(window.innerWidth *2/ 3, startWidth - deltaX))
      pluginBarWidth.value = newWidth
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

// 替换现有的 window resize 监听代码
const containerRef = ref<HTMLElement | null>(null)

// 使用 ResizeObserver 监听容器大小变化
useResizeObserver(containerRef, (entries) => {
  const entry = entries[0]
  const { width } = entry.contentRect
  
  // 计算最大宽度限
  const maxSidebarWidth = width /3
  const maxPluginBarWidth = width *2/ 3
  
  // 调整宽度
  sidebarWidth.value = Math.min(sidebarWidth.value, maxSidebarWidth)
  pluginBarWidth.value = Math.min(pluginBarWidth.value, maxPluginBarWidth)
})

// 添加键盘事件处理函数
const handleKeyDown = (event: KeyboardEvent): void => {
  // 修改为不区分大小写的判断
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'f') {
    event.preventDefault() // 阻止浏览器默认的查找行为
    showSearchDialog.value = true
  }
  // ESC 键关闭搜索框逻辑保持不变
  if (event.key === 'Escape' && showSearchDialog.value) {
    showSearchDialog.value = false
  }
}

// 组件挂载时添加事件监听
onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
})

// 组件卸载时除事件监听
onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
})

// 添加新的方法
const openPluginBar = (): void => {
  showPluginBar.value = true
  currentPlugin.value = 'aiArea'
}

// 提供给子组件
provide('openPluginBar', openPluginBar)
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
