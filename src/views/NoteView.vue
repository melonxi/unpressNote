<template>
  <el-container class="note-view">
    <!-- 左侧边栏 -->
    <el-aside :width="sidebarWidth + 'px'" class="sidebar">
      <el-container class="sidebar-container">
        <el-header :height="noteHeaderHeight" class="sidebar-header">
          <SidebarToolBar />
        </el-header>
        <el-main class="sidebar-main">
          <SidebarNoteList />
        </el-main>
        <el-footer :height="noteFooterHeight" class="sidebar-footer">
          <SidebarStatus />
        </el-footer>
      </el-container>
    </el-aside>
    <!-- 左侧边栏调整器 -->
    <div class="resizer" @mousedown="startResize"></div>
    <!-- 主要内容区域 -->
    <el-container class="main-area">
      <el-header :height="noteHeaderHeight" class="main-header">
        <MainAreaTabBar />
      </el-header>
      <el-main class="main-content">
        <MainAreaNoteEditor />
      </el-main>
      <el-footer :height="noteFooterHeight" class="main-footer">
        <MainAreaStatusBar />
      </el-footer>
    </el-container>
    <!-- AI 边栏调整器 -->
    <div class="ai-resizer" @mousedown="startAIResize"></div>
    <!-- AI 边栏 -->
    <el-aside :width="aiBarWidth + 'px'" class="ai-bar" v-show="showAIBar">
      <AIBar />
    </el-aside>
    <!-- AI 边栏切换按钮 -->
    <el-button class="toggle-ai-bar" @click="toggleAIBar">
      {{ showAIBar ? '>' : '<' }}
    </el-button>
  </el-container>
</template>

<script setup>
import { ref, onMounted, onUnmounted, provide } from 'vue'
import SidebarToolBar from '../components/SidebarSubcomponents/SidebarToolBar.vue'
import SidebarNoteList from '../components/SidebarSubcomponents/SidebarNoteList.vue'
import SidebarStatus from '../components/SidebarSubcomponents/SidebarStatusBar.vue'
import MainAreaTabBar from '../components/MainAreaSubcomponents/MainAreaTabBar.vue'
import MainAreaNoteEditor from '../components/MainAreaSubcomponents/MainAreaNoteEditor.vue'
import MainAreaStatusBar from '../components/MainAreaSubcomponents/MainAreaStatusBar.vue'
import AIBar from '../components/AIBar.vue'

// 定义响应式变量
const sidebarWidth = ref(250)
const noteHeaderHeight = ref('50px')
const noteFooterHeight = ref('30px')
const aiBarWidth = ref(300)
const showAIBar = ref(false)

// 调整大小的标志
let isResizing = false
let isAIResizing = false

// 开始调整左侧边栏大小
const startResize = (e) => {
  isResizing = true
  document.addEventListener('mousemove', resize)
  document.addEventListener('mouseup', stopResize)
}

// 调整左侧边栏大小
const resize = (e) => {
  if (isResizing) {
    sidebarWidth.value = e.clientX
  }
}

// 停止调整左侧边栏大小
const stopResize = () => {
  isResizing = false
  document.removeEventListener('mousemove', resize)
  document.removeEventListener('mouseup', stopResize)
}

// 开始调整 AI 边栏大小
const startAIResize = (e) => {
  isAIResizing = true
  document.addEventListener('mousemove', resizeAIBar)
  document.addEventListener('mouseup', stopAIResize)
}

// 调整 AI 边栏大小
const resizeAIBar = (e) => {
  if (isAIResizing) {
    aiBarWidth.value = window.innerWidth - e.clientX
  }
}

// 停止调整 AI 边栏大小
const stopAIResize = () => {
  isAIResizing = false
  document.removeEventListener('mousemove', resizeAIBar)
  document.removeEventListener('mouseup', stopAIResize)
}

// 切换 AI 边栏显示状态
const toggleAIBar = () => {
  showAIBar.value = !showAIBar.value
}

// 组件挂载时添加事件监听器
onMounted(() => {
  document.addEventListener('mousemove', resize)
  document.addEventListener('mouseup', stopResize)
  document.addEventListener('mousemove', resizeAIBar)
  document.addEventListener('mouseup', stopAIResize)
})

// 组件卸载时移除事件监听器
onUnmounted(() => {
  document.removeEventListener('mousemove', resize)
  document.removeEventListener('mouseup', stopResize)
  document.removeEventListener('mousemove', resizeAIBar)
  document.removeEventListener('mouseup', stopAIResize)
})

// 向子组件提供这些变量
provide('noteHeaderHeight', noteHeaderHeight)
provide('noteFooterHeight', noteFooterHeight)
</script>

<style scoped>
.note-view {
  height: 100vh;
  background-color: var(--background-color);
}

/* 左侧边栏样式 */
.sidebar {
  background-color: var(--surface-color);
  box-shadow: var(--box-shadow);
  z-index: 2;
  display: flex;
  flex-direction: column;
}

.sidebar-container {
  height: 100%;
  display: flex;
  flex-direction: column;
}

/* 主要内容区域样式 */
.main-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* 调整器样式 */
.resizer, .ai-resizer {
  width: 4px;
  background-color: var(--border-color);
  cursor: col-resize;
  transition: var(--transition);
}

.resizer:hover, .ai-resizer:hover {
  background-color: var(--primary-color);
}

/* 头部和底部样式 */
.sidebar-header, .main-header {
  height: var(--note-header-height);
  border-bottom: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.sidebar-main {
  flex: 1;
  overflow: hidden;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.sidebar-footer, .main-footer {
  height: var(--note-footer-height);
  border-top: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

/* AI 边栏样式 */
.ai-bar {
  background-color: var(--surface-color);
  box-shadow: var(--box-shadow);
  z-index: 2;
  transition: var(--transition);
}

/* AI 边栏切换按钮样式 */
.toggle-ai-bar {
  position: absolute;
  top: 50%;
  right: 0;
  transform: translateY(-50%);
  z-index: 3;
  padding: 10px 5px;
  background-color: var(--primary-color);
  color: var(--text-color-inverse);
  border: none;
  cursor: pointer;
  transition: var(--transition);
}

.toggle-ai-bar:hover {
  opacity: 0.9;
}

/* 笔记界面特定的按钮和输入框样式 */
:deep(.el-button) {
  font-weight: 500;
  border-radius: var(--border-radius);
  transition: var(--transition);
}

:deep(.el-button:hover) {
  opacity: 0.9;
}

:deep(.el-input__inner) {
  border-radius: var(--border-radius);
}

/* 在样式中使用这些变量 */
:root {
  --note-header-height: v-bind(noteHeaderHeight);
  --note-footer-height: v-bind(noteFooterHeight);
}

/* 将这些变量应用到相关元素 */
.sidebar-header, .main-header {
  height: var(--note-header-height);
}

.sidebar-footer, .main-footer {
  height: var(--note-footer-height);
}
</style>