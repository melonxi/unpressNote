<template>
  <el-container class="note-view">
    <!-- 左侧边栏 -->
    <transition name="slide-fade">
      <SideBar />
    </transition>
    <!-- 左侧边栏调整器 -->
    <div class="resizer"></div>
    <!-- 主要内容区域 -->
    <MainArea />
    <!-- AI 边栏调整器 -->
    <div class="ai-resizer" @mousedown="startResizing"></div>
    <!-- AI 边栏 -->
    <transition name="slide-fade">
      <AIBar />
    </transition>
  </el-container>
</template>

<script setup>
import { ref, provide } from 'vue'
import SideBar from '../components/SideBar.vue'
import MainArea from '../components/MainArea.vue'
import AIBar from '../components/AIBar.vue'

// 定义响应式变量
const sidebarWidth = ref(250)
const aiBarWidth = ref(250)
const showSidebar = ref(true)
const showAIBar = ref(true)
const noteHeaderHeight = ref('50px')
const noteFooterHeight = ref('30px')
const chatHistoryVisible = ref(true)

// 向子组件提供这些变量
provide('noteHeaderHeight', noteHeaderHeight)
provide('noteFooterHeight', noteFooterHeight)
provide('sidebarWidth', sidebarWidth)
provide('aiBarWidth', aiBarWidth)
provide('showSidebar', showSidebar)
provide('showAIBar', showAIBar)
provide('chatHistoryVisible', chatHistoryVisible)

// Add toggle functions
const toggleSidebar = () => {
  showSidebar.value = !showSidebar.value
}

const toggleAIBar = () => {
  showAIBar.value = !showAIBar.value
  if (!showAIBar.value) {
    chatHistoryVisible.value = false
  } else {
    chatHistoryVisible.value = true
  }
}

const toggleChatHistory = () => {
  if (showAIBar.value) {
    chatHistoryVisible.value = !chatHistoryVisible.value
  }
}

provide('toggleSidebar', toggleSidebar)
provide('toggleAIBar', toggleAIBar)
provide('toggleChatHistory', toggleChatHistory)

// Add resizing functionality
const startResizing = (event) => {
  const startX = event.clientX
  const startWidth = aiBarWidth.value

  const resize = (mouseMoveEvent) => {
    const deltaX = mouseMoveEvent.clientX - startX
    aiBarWidth.value = Math.max(200, Math.min(500, startWidth - deltaX))
  }

  const stopResizing = () => {
    window.removeEventListener('mousemove', resize)
    window.removeEventListener('mouseup', stopResizing)
  }

  window.addEventListener('mousemove', resize)
  window.addEventListener('mouseup', stopResizing)
}
</script>

<style scoped>
.note-view {
  height: 100vh;
  background-color: var(--background-color);
  position: relative;
}

/* 调整器样式 */
.resizer, .ai-resizer {
  width: 1px;
  background-color: rgba(0, 0, 0, 0.1);
  cursor: col-resize;
  transition: all 0.3s ease;
  position: relative;
}

.resizer::after, .ai-resizer::after {
  content: '';
  position: absolute;
  top: 0;
  left: -2px;
  right: -2px;
  bottom: 0;
  background-color: transparent;
}

.resizer:hover::after, .ai-resizer:hover::after {
  background-color: var(--primary-color);
  opacity: 0.5;
}

/* 过渡效果 */
.slide-fade-enter-active, .slide-fade-leave-active {
  transition: opacity 0.3s, transform 0.3s;
}

.slide-fade-enter, .slide-fade-leave-to {
  opacity: 0;
  transform: translateX(100%);
}

.ai-resizer {
  width: 5px; /* Increase width for easier grabbing */
  background-color: transparent;
  cursor: col-resize;
  transition: all 0.3s ease;
  position: relative;
  z-index: 10;
}

.ai-resizer:hover {
  background-color: var(--primary-color);
  opacity: 0.5;
}
</style>