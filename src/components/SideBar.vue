<template>
  <el-aside v-show="showSidebar" :width="sidebarWidth + 'px'" class="sidebar">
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
</template>

<script setup>
import { ref, provide, onMounted, inject } from 'vue'
import { useNoteStore, useTagStore } from '@/store'
import SidebarToolBar from './SidebarSubcomponents/SidebarToolBar.vue'
import SidebarNoteList from './SidebarSubcomponents/SidebarNoteList.vue'
import SidebarStatus from './SidebarSubcomponents/SidebarStatusBar.vue'

const noteStore = useNoteStore()

const dataLoaded = ref(false)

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
    // 移除了 await noteStore.fetchNotes()
    noteStore.isInitialized = true
  }
  dataLoaded.value = true
}
</script>

<style scoped>
.sidebar {
  z-index: 2;
  background-color: var(--background-color-page);
  display: flex;
  flex-direction: column;
  transition: width 0.2s ease-out;
  height: 100%;
  overflow: hidden; /* 添加这一行 */
}

.sidebar-container {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-width: 100%; /* 添加这一行 */
}

.sidebar-header {
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
  flex-shrink: 0; /* 添加这一行 */
}

.sidebar-main {
  flex: 1;
  overflow: hidden; /* 修改这里 */
  padding: 0;
  display: flex;
  flex-direction: column;
}

.sidebar-footer {
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
  flex-shrink: 0; /* 添加这一行 */
}
</style>