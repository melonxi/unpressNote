<template>
  <el-aside v-show="showSidebar" :width="sidebarWidth + 'px'" class="sidebar" style="height: 100%">
    <el-container class="sidebar-container" style="height: 100%">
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
  background-color: var(--surface-color);
  box-shadow: 0 0 10px var(--shadow-color);
  z-index: 2;
  display: flex;
  flex-direction: column;
  transition: none; /* 移除所有过渡效果 */
  height: 100%; /* 确保高度占满父容器 */
}

.sidebar-container {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.sidebar-header, .sidebar-footer {
  background-color: var(--surface-light);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.sidebar-main {
  background-color: var(--surface-color);
  flex: 1;
  overflow: hidden;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.sidebar-footer {
  background-color: var(--surface-dark);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}
</style>