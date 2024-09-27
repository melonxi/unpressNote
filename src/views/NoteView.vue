<template>
  <el-container class="note-view">
    <!-- 左侧边栏 -->
    <transition name="slide-fade">
      <SideBar v-if="showSidebar" :style="{ width: `${sidebarWidth}px` }" />
    </transition>
    <!-- 左侧边栏调整器 -->
    <div v-if="showSidebar" class="resizer left-resizer" @mousedown="startResizing('sidebar', $event)"></div>
    <!-- 主要内容区域 -->
    <MainArea :style="{ width: `calc(100% - ${sidebarWidth}px - ${aiAreaWidth}px)` }" />
    <!-- AI Area 调整器 -->
    <div v-if="showAiArea" class="resizer ai-area-resizer" @mousedown="startResizing('aiArea', $event)"></div>
    <!-- AI Area -->
    <transition name="slide-fade">
      <AiArea 
        v-if="showAiArea" 
        :aiAreaWidth="aiAreaWidth"
        :showAiHistory="showAiHistory"
        @toggleAiHistory="toggleAiHistory"
        @aiHistoryWidthChange="handleAiHistoryWidthChange"
      />
    </transition>
  </el-container>
</template>

<script setup>
import { ref, provide, watch } from 'vue'
import SideBar from '../components/SideBar.vue'
import MainArea from '../components/MainArea.vue'
import AiArea from '../components/AiArea.vue'

// 定义响应式变量
const noteHeaderHeight = ref('50px')
const noteFooterHeight = ref('30px')
const sidebarWidth = ref(250)
const aiAreaWidth = ref(500)
const aiHistoryWidth = ref('250px')
const aiBarWidth = ref('250px')
const showSidebar = ref(true)
const showAiArea = ref(true)
const showAiHistory = ref(true)

// 提供变量给子组件
provide('sidebarWidth', sidebarWidth)
provide('aiAreaWidth', aiAreaWidth)
provide('showSidebar', showSidebar)
provide('showAiArea', showAiArea)
provide('showAiHistory', showAiHistory)
provide('aiHistoryWidth', aiHistoryWidth)
provide('aiBarWidth', aiBarWidth)
provide('noteHeaderHeight', noteHeaderHeight)
provide('noteFooterHeight', noteFooterHeight)

// 切换函数
const toggleSidebar = () => {
  showSidebar.value = !showSidebar.value
}

const toggleAiArea = () => {
  showAiArea.value = !showAiArea.value
}

const toggleAiHistory = () => {
  showAiHistory.value = !showAiHistory.value
}

// 提供切换函数给子组件
provide('toggleSidebar', toggleSidebar)
provide('toggleAiArea', toggleAiArea)
provide('toggleAiHistory', toggleAiHistory)

// 调整大小函数
const startResizing = (type, event) => {
  event.preventDefault()
  const startX = event.clientX
  const startWidth = type === 'sidebar' ? sidebarWidth.value : aiAreaWidth.value

  const resize = (mouseMoveEvent) => {
    const deltaX = mouseMoveEvent.clientX - startX
    let newWidth
    if (type === 'sidebar') {
      newWidth = Math.max(50, Math.min(window.innerWidth / 2, startWidth + deltaX))
      sidebarWidth.value = newWidth
    } else if (type === 'aiArea') {
      newWidth = Math.max(50, Math.min(window.innerWidth / 2, startWidth - deltaX))
      aiAreaWidth.value = newWidth
    }
  }

  const stopResizing = () => {
    window.removeEventListener('mousemove', resize)
    window.removeEventListener('mouseup', stopResizing)
    document.body.style.cursor = 'default'
  }

  window.addEventListener('mousemove', resize)
  window.addEventListener('mouseup', stopResizing)
  document.body.style.cursor = 'col-resize'
}

// 监听窗口大小变化
window.addEventListener('resize', () => {
  const maxWidth = window.innerWidth / 2
  sidebarWidth.value = Math.min(sidebarWidth.value, maxWidth)
  aiAreaWidth.value = Math.min(aiAreaWidth.value, maxWidth)
})

const handleAiHistoryWidthChange = (width) => {
  if (width === 0 && showAiHistory.value) {
    showAiHistory.value = false
  } else if (width > 0 && !showAiHistory.value) {
    showAiHistory.value = true
  }
}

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
  width: 5px;
  transition: background-color 0.3s ease;
  position: absolute;
  top: 0;
  bottom: 0;
  z-index: 10;
  cursor: col-resize;
}

.left-resizer {
  left: 0;
  background-color: var(--background-color-page);
}

.ai-area-resizer {
  right: 0;
  background-color: var(--background-color-page);
}

.resizer:hover {
  opacity: 1;
  background-color: var(--primary-light);
}

.resizer:active {
  opacity: 1;
  background-color: var(--primary-color);
}

/* 确保其他组件在调整器之上 */
.el-container > * {
  position: relative;
  z-index: 2;
}

/* 过渡效果 */
.slide-fade-enter-active,
.slide-fade-leave-active {
  transition: all 0.3s ease;
}

.slide-fade-enter-from,
.slide-fade-leave-to {
  opacity: 0;
  transform: translateX(-20px);
}

/* 为右侧的 AIBar 添加特殊的过渡效果 */
.slide-fade-enter-active .ai-bar,
.slide-fade-leave-active .ai-bar {
  transition: all 0.3s ease;
}

.slide-fade-enter-from .ai-bar,
.slide-fade-leave-to .ai-bar {
  opacity: 0;
  transform: translateX(20px);
}
</style>