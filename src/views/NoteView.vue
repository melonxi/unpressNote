<template>
  <el-container class="note-view">
    <el-aside :width="sidebarWidth + 'px'" class="sidebar">
      <el-container class="sidebar-container">
        <el-header class="sidebar-header" height="var(--header-height)">
          <SidebarToolBar />
        </el-header>
        <el-main class="sidebar-main">
          <SidebarNoteList />
        </el-main>
        <el-footer class="sidebar-footer" height="var(--footer-height)">
          <SidebarStatus />
        </el-footer>
      </el-container>
    </el-aside>
    <div class="resizer" @mousedown="startResize"></div>
    <el-container class="main-area">
      <el-header class="main-header" height="var(--header-height)">
        <MainAreaTabBar />
      </el-header>
      <el-main class="main-content">
        <MainAreaNoteEditor />
      </el-main>
      <el-footer class="main-footer" height="var(--footer-height)">
        <MainAreaStatusBar />
      </el-footer>
    </el-container>
  </el-container>
</template>

<script setup>
import SidebarToolBar from '../components/SidebarSubcomponents/SidebarToolBar.vue'
import SidebarNoteList from '../components/SidebarSubcomponents/SidebarNoteList.vue'
import SidebarStatus from '../components/SidebarSubcomponents/SidebarStatusBar.vue'
import MainAreaTabBar from '../components/MainAreaSubcomponents/MainAreaTabBar.vue'
import MainAreaNoteEditor from '../components/MainAreaSubcomponents/MainAreaNoteEditor.vue'
import MainAreaStatusBar from '../components/MainAreaSubcomponents/MainAreaStatusBar.vue'
import { ref, onMounted, onUnmounted } from 'vue'

const sidebarWidth = ref(250)
let isResizing = false

const startResize = (e) => {
  isResizing = true
  document.addEventListener('mousemove', resize)
  document.addEventListener('mouseup', stopResize)
}

const resize = (e) => {
  if (isResizing) {
    sidebarWidth.value = e.clientX
  }
}

const stopResize = () => {
  isResizing = false
  document.removeEventListener('mousemove', resize)
  document.removeEventListener('mouseup', stopResize)
}

onMounted(() => {
  document.addEventListener('mousemove', resize)
  document.addEventListener('mouseup', stopResize)
})

onUnmounted(() => {
  document.removeEventListener('mousemove', resize)
  document.removeEventListener('mouseup', stopResize)
})
</script>

<style scoped>
.note-view {
  height: 100vh;
  background-color: var(--background-color);
}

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

.main-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.resizer {
  width: 4px;
  background-color: var(--border-color);
  cursor: col-resize;
  transition: var(--transition);
}

.resizer:hover {
  background-color: var(--primary-color);
}

.sidebar-header, .main-header {
  border-bottom: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
  height: var(--header-height);
}

.sidebar-main {
  flex: 1;
  overflow: hidden;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.sidebar-footer, .main-footer {
  border-top: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
  height: var(--footer-height);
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
</style>
