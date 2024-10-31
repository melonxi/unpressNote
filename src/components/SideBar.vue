<template>
  <el-aside v-show="showSidebar" :width="`${sidebarWidth}px`" class="sidebar">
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
        <SidebarNoteList v-if="dataLoaded" class="note-list" :class="{ 'shifted': showManagement }" />
      </el-main>
      <el-footer :height="noteFooterHeight" class="sidebar-footer">
        <SidebarStatus />
      </el-footer>
    </el-container>
  </el-aside>
</template>

<script setup>
import { ref, provide, onMounted, inject } from 'vue'
import { useNoteStore, useTagStore } from '@/store'
import SidebarToolBar from './SidebarSubcomponents/SidebarToolBar.vue'
import SidebarNoteList from './SidebarSubcomponents/SidebarNoteList.vue'
import SidebarStatus from './SidebarSubcomponents/SidebarStatusBar.vue'
import SidebarManagement from './SidebarSubcomponents/SidebarManagement.vue'

const noteStore = useNoteStore()

const dataLoaded = ref(false)
const showManagement = ref(false)
const currentManagementView = ref('trash') // Default to trash view

provide('dataLoaded', dataLoaded)

const showSidebar = inject('showSidebar')
const sidebarWidth = inject('sidebarWidth')
const noteHeaderHeight = inject('noteHeaderHeight')
const noteFooterHeight = inject('noteFooterHeight')

onMounted(async () => {
  await fetchData()
})

async function fetchData() {
  if (!noteStore.isInitialized) {
    noteStore.isInitialized = true
  }
  dataLoaded.value = true
}

function toggleManagement() {
  showManagement.value = !showManagement.value
  if (!showManagement.value) {
    currentManagementView.value = 'trash' // Reset to default view when closing
  }
}

function changeManagementView(view) {
  currentManagementView.value = view
  showManagement.value = true
}
</script>

<style scoped>
.sidebar {
  z-index: 2;
  height: 100%;
  overflow: hidden; /* 添加这一行 */
  display: flex;
  flex-direction: column;

  background-color: var(--background-color-page);
  transition: width 0.2s ease-out;
  
  
}

.sidebar-container {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-width: 100%; /* 添加这一行 */
}

.sidebar-header, .sidebar-footer {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.sidebar-main {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
}

.management-area {
  flex: 0 0 33.33%;
  overflow-y: auto;
  background-color: var(--background-color-page);
  transition: flex 0.3s ease;
  padding-bottom: 8px; /* 添加底部内边距 */
}

.divider {
  height: 1px;
  background: linear-gradient(
    to right,
    transparent,
    var(--border-color, #e0e0e0) 10%,
    var(--border-color, #e0e0e0) 90%,
    transparent
  );
  margin: 0 16px; /* 左右留出空间 */
  opacity: 0.6; /* 使分界线更柔和 */
}

.note-list {
  flex-grow: 1;
  overflow-y: auto;
  transition: flex 0.3s ease;
  padding-top: 8px; /* 添加顶部内边距 */
}

.note-list.shifted {
  flex: 0 0 calc(66.67% - 1px); /* 减去分界线的高度 */
}

.fade-enter-active, .fade-leave-active {
  transition: opacity 0.3s, flex 0.3s;
}

.fade-enter-from, .fade-leave-to {
  opacity: 0;
  flex: 0 0 0%;
}
</style>
