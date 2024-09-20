<template>
  <div class="left-sidebar">
    <sidebar-tool-bar />
    <sidebar-note-list />
    <sidebar-status-bar />
  </div>
</template>

<script setup>
import SidebarToolBar from './SidebarSubcomponents/SidebarToolBar.vue'
import SidebarNoteList from './SidebarSubcomponents/SidebarNoteList.vue'
import SidebarStatusBar from './SidebarSubcomponents/SidebarStatusBar.vue'
</script>

<style scoped>
.left-sidebar {
  display: flex;
  flex-direction: column;
  height: 100%;
}
</style>