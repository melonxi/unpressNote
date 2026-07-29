<template>
  <el-aside width="100%" class="sidebar">
    <el-container class="sidebar-container">
      <el-header :height="noteHeaderHeight" class="sidebar-header">
        <SidebarToolBar 
          @toggle-management="toggleManagement" 
          @change-management-view="changeManagementView"
          :is-management-mode="showManagement"
          :current-management-view="currentManagementView"
        />
      </el-header>
      <el-main class="sidebar-main">
        <!-- 管理区域 -->
        <transition name="fade">
          <SidebarManagement
            v-if="showManagement"
            :currentView="currentManagementView"
            class="management-area"
          />
        </transition>
        <!-- 分界线 -->
        <div v-if="showManagement" class="divider"></div>
        <!-- 笔记列表 -->
        <SidebarNoteList v-if="dataLoaded" class="note-list" />
      </el-main>
      <el-footer :height="noteFooterHeight" class="sidebar-footer">
        <SidebarStatus />
      </el-footer>
    </el-container>
  </el-aside>
</template>

<script setup lang="ts">
import { ref, provide, onMounted, inject, type Ref } from 'vue'
import { useNoteStore } from '@/store'
import SidebarToolBar from './SidebarSubcomponents/SidebarToolBar.vue'
import SidebarNoteList from './SidebarSubcomponents/SidebarNoteList.vue'
import SidebarStatus from './SidebarSubcomponents/SidebarStatusBar.vue'
import SidebarManagement from './SidebarSubcomponents/SidebarManagement.vue'
import { storeToRefs } from 'pinia'
import { useLayoutStore } from '@/store'

const layoutStore = useLayoutStore()
// 宽度现由外层 SplitterPanel 控制，本组件填满即可。
const { noteFooterHeight, noteHeaderHeight } = storeToRefs(layoutStore)

const noteStore = useNoteStore()

const dataLoaded = ref(false)
const showManagement = ref(false)
const currentManagementView = ref('trash') // Default to trash view

provide('dataLoaded', dataLoaded)


onMounted(async () => {
  await fetchData()
})

async function fetchData(): Promise<void> {
  if (!noteStore.isInitialized) {
    noteStore.isInitialized = true
  }
  dataLoaded.value = true
}

function toggleManagement(): void {
  showManagement.value = !showManagement.value
  if (!showManagement.value) {
    currentManagementView.value = 'trash' // Reset to default view when closing
  }
}

function changeManagementView(view: string): void {
  currentManagementView.value = view
  showManagement.value = true
}
</script>

<style scoped>
.sidebar {
  z-index: var(--z-local);
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background-color: var(--background-color-page);
  transform-origin: left;
  will-change: transform;
}

.sidebar-container {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-width: 100%;
}

.sidebar-header, .sidebar-footer {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

/* 头部的左右留白交给 SidebarToolBar 自己，和会话页那条顶栏对齐；
   这里再加一层 padding 会让新建/更多两个按钮离右边缘更远。 */
.sidebar-header {
  padding: 0;
}

.sidebar-main {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
}

/* 高度跟着内容走，不再死锁在 1/3。
   原来固定 33.33%：垃圾箱只有三四条时下面空一大片，条目多时又挤在一个小窗里滚动。
   上限 55% 是为了保证下方的笔记列表始终留得住几行。 */
.management-area {
  min-height: 0;
  flex: 0 1 auto;
  max-height: 55%;
  overflow-y: auto;
  padding-bottom: 8px;
  transition: max-height var(--duration-slow) var(--ease-standard);
}

/* 管理区与笔记列表的行样式已经统一，两段列表贴在一起会被看成同一个列表，
   分界线是唯一的区隔信号，因此不能再叠 opacity —— var(--border) 本身
   只有 5% alpha，再打 0.6 折实际约 3%，等于不存在。 */
.divider {
  height: 1px;
  flex-shrink: 0;
  margin: 0.25rem 0.75rem 0.4rem;
  background: var(--border);
}

/* 管理区改为内容自适应后，笔记列表就该吃掉剩下的全部高度，
   不再需要 .shifted 去反向锁一个百分比。 */
.note-list {
  min-height: 0;
  flex: 1 1 auto;
  overflow-y: auto;
}

.fade-enter-active,
.fade-leave-active {
  transition:
    opacity var(--duration-slow) var(--ease-standard),
    max-height var(--duration-slow) var(--ease-standard);
}

.fade-enter-from,
.fade-leave-to {
  max-height: 0;
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .management-area,
  .fade-enter-active,
  .fade-leave-active {
    transition: none;
  }
}
</style>
