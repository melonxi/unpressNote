<template>
  <el-container class="note-view">
    <!-- 左侧边栏 -->
    <transition name="slide-fade-left">
      <SideBar v-if="showSidebar" />
    </transition>
    <!-- 左侧边栏调整器 -->
    <div v-if="showSidebar" class="resizer left-resizer" @mousedown="startResizing('sidebar', $event)"></div>
    <!-- 主要内容区域 -->
    <transition name="resize">
      <MainArea />
    </transition>
    <!-- AI 边栏调整器 -->
    <div v-if="showAIBar" class="resizer right-resizer" @mousedown="startResizing('aibar', $event)"></div>
    <!-- AI 边栏 -->
    <transition name="slide-fade-right">
      <AIBar v-if="showAIBar" />
    </transition>
  </el-container>
</template>

<script setup>
import { ref, provide, onMounted, onUnmounted, computed } from 'vue'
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
        }
      } else {
        newWidth = Math.max(minWidth.value, Math.min(maxAIBarWidth.value, startWidth - deltaX))
        aiBarWidth.value = newWidth
        if (newWidth <= minWidth.value) {
          showAIBar.value = false
        } else {
          showAIBar.value = true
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

</script>

<style scoped>
.note-view {
  height: 100vh;
  background-color: var(--background-color);
  position: relative;
}

/* 调整器样式 */
.resizer {
  width: 5px;
  background-color: transparent;
  cursor: col-resize;
  transition: background-color 0.3s ease;
  position: relative;
  z-index: 10;
}

.resizer:hover, .resizer:active {
  background-color: var(--primary-color);
}

.left-resizer {
  cursor: e-resize;
}

.right-resizer {
  cursor: w-resize;
}

/* 过渡效果 */
.slide-fade-left-enter-active,
.slide-fade-left-leave-active,
.slide-fade-right-enter-active,
.slide-fade-right-leave-active {
  transition: opacity 0.3s, transform 0.3s;
}

.slide-fade-left-enter-from,
.slide-fade-left-leave-to {
  opacity: 0;
  transform: translateX(-100%);
}

.slide-fade-right-enter-from,
.slide-fade-right-leave-to {
  opacity: 0;
  transform: translateX(100%);
}

.resize-enter-active,
.resize-leave-active {
  transition: all 0.3s ease;
}

.resize-enter-from,
.resize-leave-to {
  opacity: 0.5;
  transform: scale(0.98);
}
</style>