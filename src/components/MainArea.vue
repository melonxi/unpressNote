<template>
  <div class="main-area">
    <main-area-tab-bar />
    <main-area-note-editor />
    <main-area-status-bar />
  </div>
</template>

<script setup>
import MainAreaTabBar from './MainAreaSubcomponents/MainAreaTabBar.vue'
import MainAreaNoteEditor from './MainAreaSubcomponents/MainAreaNoteEditor.vue'
import MainAreaStatusBar from './MainAreaSubcomponents/MainAreaStatusBar.vue'
</script>

<style scoped>
.main-area {
  display: flex;
  flex-direction: column;
  height: 100%;
}
</style>