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
  transition: width 0.3s ease;
  height: 100%; 
}

.sidebar-container {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.sidebar-header {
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

.sidebar-footer {
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}
</style>