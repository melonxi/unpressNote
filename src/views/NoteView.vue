<template>
  <el-container class="note-view">
    <!-- 左侧边栏 -->
    <transition name="slide-fade">
      <SideBar v-if="showSidebar" />
    </transition>
    <!-- 左侧边栏调整器 -->
    <div v-if="showSidebar" class="resizer left-resizer" @mousedown="startResizing('sidebar', $event)"></div>
    <!-- 主要内容区域 -->
    <MainArea />
    <!-- AI 边栏调整器 -->
    <div v-if="showAIBar" class="resizer ai-bar-resizer" @mousedown="startResizing('aibar', $event)"></div>
    <!-- AI 边栏 -->
    <transition name="slide-fade">
      <AIBar v-if="showAIBar" />
    </transition>
  </el-container>
</template>

<script setup>
import { ref, provide, onMounted, onUnmounted, computed, watch } from 'vue'
import SideBar from '../components/SideBar.vue'
import MainArea from '../components/MainArea.vue'
import AIBar from '../components/AIBar.vue'

// 定义响应式变量
const sidebarWidth = ref(250)
const aiBarWidth = ref(window.innerWidth / 2) // Set initial width to half of the window width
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

// 添加新的 ref 来存储上次打开的宽度
const lastSidebarWidth = ref(250)
const lastAIBarWidth = ref(window.innerWidth / 2) // Set last width to half of the window width

// Add toggle functions
const toggleSidebar = () => {
  if (showSidebar.value) {
    lastSidebarWidth.value = sidebarWidth.value
    showSidebar.value = false
  } else {
    showSidebar.value = true
    sidebarWidth.value = lastSidebarWidth.value
  }
  // 添加一个小延迟来让过渡效果更平滑
  setTimeout(() => {
    window.dispatchEvent(new Event('resize'))
  }, 10)
}

const toggleAIBar = () => {
  if (showAIBar.value) {
    lastAIBarWidth.value = aiBarWidth.value
    showAIBar.value = false
    chatHistoryVisible.value = false
  } else {
    showAIBar.value = true
    aiBarWidth.value = lastAIBarWidth.value
    chatHistoryVisible.value = true
  }
  // 添加一个小延迟来让过渡效果更平滑
  setTimeout(() => {
    window.dispatchEvent(new Event('resize'))
  }, 10)
}

const toggleChatHistory = () => {
  if (showAIBar.value) {
    chatHistoryVisible.value = !chatHistoryVisible.value
    // 添加一个小延迟来让过渡效果更平滑
    setTimeout(() => {
      window.dispatchEvent(new Event('resize'))
    }, 10)
  }
}

provide('toggleSidebar', toggleSidebar)
provide('toggleAIBar', toggleAIBar)
provide('toggleChatHistory', toggleChatHistory)

// 删除 throttle 函数

// 修改 startResizing 函数
const startResizing = (type, event) => {
  event.preventDefault()
  const startX = event.clientX
  const startWidth = type === 'sidebar' ? sidebarWidth.value : aiBarWidth.value

  let rafId = null

  const resize = (mouseMoveEvent) => {
    if (rafId) {
      cancelAnimationFrame(rafId)
    }

    rafId = requestAnimationFrame(() => {
      const deltaX = mouseMoveEvent.clientX - startX
      let newWidth
      if (type === 'sidebar') {
        newWidth = Math.max(minWidth.value, Math.min(maxSidebarWidth.value, startWidth + deltaX))
        sidebarWidth.value = newWidth
        if (newWidth <= minWidth.value) {
          showSidebar.value = false
        } else {
          showSidebar.value = true
          lastSidebarWidth.value = newWidth
        }
      } else {
        newWidth = Math.max(minWidth.value, Math.min(maxAIBarWidth.value, startWidth - deltaX))
        aiBarWidth.value = newWidth
        if (newWidth <= minWidth.value) {
          showAIBar.value = false
        } else {
          showAIBar.value = true
          lastAIBarWidth.value = newWidth
        }
      }
      // 触发窗口 resize 事件
      window.dispatchEvent(new Event('resize'))
    })
  }

  const stopResizing = () => {
    if (rafId) {
      cancelAnimationFrame(rafId)
    }
    window.removeEventListener('mousemove', resize)
    window.removeEventListener('mouseup', stopResizing)
    document.body.style.cursor = 'default'
  }

  window.addEventListener('mousemove', resize)
  window.addEventListener('mouseup', stopResizing)
  document.body.style.cursor = 'col-resize'
}

provide('startResizing', startResizing)

// 添加全局事件监听器来处理拖动过程中鼠标可能离开视口的情况
onMounted(() => {
  document.addEventListener('mouseleave', handleMouseLeave)
  window.addEventListener('resize', handleResize)
  initializeAIBarWidth() // Call the new function to set initial AIBar width
})

onUnmounted(() => {
  document.removeEventListener('mouseleave', handleMouseLeave)
  window.removeEventListener('resize', handleResize)
})

const handleMouseLeave = () => {
  document.body.style.cursor = 'default'
}

const windowWidth = ref(window.innerWidth)

// 计算最大和最小宽度
const maxSidebarWidth = computed(() => Math.floor(windowWidth.value / 3))
const maxAIBarWidth = computed(() => Math.floor(windowWidth.value * 2 / 3))
const minWidth = computed(() => Math.floor(windowWidth.value / 40))

// 添加窗口大小变化监听器
const handleResize = () => {
  windowWidth.value = window.innerWidth
  // 确保当前宽度不超过新的最大宽度，不小于新的最小宽度
  sidebarWidth.value = Math.min(Math.max(sidebarWidth.value, minWidth.value), maxSidebarWidth.value)
  aiBarWidth.value = Math.min(Math.max(aiBarWidth.value, minWidth.value), maxAIBarWidth.value)
  
  // 检查是否需要关闭侧边栏
  if (sidebarWidth.value <= minWidth.value) {
    showSidebar.value = false
  }
  if (aiBarWidth.value <= minWidth.value) {
    showAIBar.value = false
  }
}

// Add this new function to initialize AIBar width
const initializeAIBarWidth = () => {
  const halfWidth = window.innerWidth / 2
  aiBarWidth.value = Math.min(Math.max(halfWidth, minWidth.value), maxAIBarWidth.value)
  lastAIBarWidth.value = aiBarWidth.value
}

</script>

<style scoped>
.note-view {
  z-index: 0;
  height: 100vh;
  background-color:transparent;
  position: relative;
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
  left: 0; /* 调整位置 */
  background-color: var(--background-color-page);
}

.ai-bar-resizer {
  right: 0; /* 调整位置 */
  background-color: var(--surface-color);
}

.resizer:hover {
  opacity: 1; /* 悬停和激活时完全不透明 */
  background-color: var(--primary-light); /* 悬停和激活时改变颜色 */
}
.resizer:active {
  opacity: 1; /* 悬停和激活时完全不透明 */
  background-color: var(--primary-color); /* 悬停和激活时改变颜色 */
}

/* 移除之前的 ::after 伪元素 */
.resizer::after {
  content: none;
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