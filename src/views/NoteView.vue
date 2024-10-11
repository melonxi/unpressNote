<template>
  <el-container class="note-view">
    <!-- 左侧边栏 -->
    <SideBar v-if="showSidebar" :style="{ width: `${sidebarWidth}px` }" />
    <!-- 左侧边栏调整器 -->
    <div v-if="showSidebar" class="resizer left-resizer" @mousedown="startResizing('sidebar', $event)"></div>
    <!-- 主要内容区域 -->
    <MainArea :style="{ width: `calc(100% - ${sidebarWidth}px - ${aiAreaWidth}px)` }" />
    <!-- AI Area 调整器 -->
    <div v-if="showAiArea" class="resizer ai-area-resizer" @mousedown="startResizing('aiArea', $event)"></div>
    <!-- AI Area -->
    <AiArea 
      v-if="showAiArea" 
      :aiAreaWidth="aiAreaWidth"
      :aiHistoryWidth="aiHistoryWidth"
      :aiBarWidth="aiBarWidth"
      :showAiHistory="showAiHistory"
      @aiHistoryWidthChange="handleAiHistoryWidthChange"
    />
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
const aiAreaWidth = ref(250)
const aiHistoryWidth = ref(200)
const aiBarWidth = ref(250)
const showSidebar = ref(true)
const showAiArea = ref(true)
const showAiHistory = ref(false)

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
      newWidth = Math.max(50, Math.min(window.innerWidth /3, startWidth + deltaX))
      sidebarWidth.value = newWidth
    } else if (type === 'aiArea') {
      newWidth = Math.max(50, Math.min(window.innerWidth * 2/3, startWidth - deltaX))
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
  const maxSidebarWidth = window.innerWidth * 2/3
  const maxAiAreaWidth = window.innerWidth / 3
  sidebarWidth.value = Math.min(sidebarWidth.value, maxSidebarWidth)
  aiAreaWidth.value = Math.min(aiAreaWidth.value, maxAiAreaWidth)
})

const handleAiHistoryWidthChange = (newWidth) => {
  aiHistoryWidth.value = newWidth
  aiBarWidth.value = aiAreaWidth.value - newWidth
}

// Modify the existing watch for aiAreaWidth
watch(() => aiAreaWidth.value, (newWidth) => {
  if (showAiHistory.value) {
    const ratio = aiHistoryWidth.value / (aiHistoryWidth.value + aiBarWidth.value)
    aiHistoryWidth.value = Math.round(newWidth * ratio)
    aiBarWidth.value = newWidth - aiHistoryWidth.value
  } else {
    aiBarWidth.value = newWidth
  }
})

// New watch for showAiHistory
watch(() => showAiHistory.value, (newValue) => {
  if (!newValue) {
    aiHistoryWidth.value = 0
    aiBarWidth.value = aiAreaWidth.value
  } else if (aiHistoryWidth.value === 0) {
    aiHistoryWidth.value = 250 // or other default value
    aiBarWidth.value = aiAreaWidth.value - aiHistoryWidth.value
  }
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
  width: 5px;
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
</style>