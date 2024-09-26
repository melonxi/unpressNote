<template>
  <el-container class="main-area" style="height: 100%">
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
</template>

<script setup>
import { inject } from 'vue'
import MainAreaTabBar from './MainAreaSubcomponents/MainAreaTabBar.vue'
import MainAreaNoteEditor from './MainAreaSubcomponents/MainAreaNoteEditor.vue'
import MainAreaStatusBar from './MainAreaSubcomponents/MainAreaStatusBar.vue'

const noteHeaderHeight = inject('noteHeaderHeight')
const noteFooterHeight = inject('noteFooterHeight')
</script>

<style scoped>
.main-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  height: 100%;
  background-color: var(--surface-color);
  transition: all 0.3s ease; /* 添加过渡效果 */
}

.main-header {
  background-color: var(--surface-light);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.main-footer {
  background-color: var(--surface-dark);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.main-content {
  flex: 1;
  overflow: auto;
  padding: var(--padding);
  background-color: var(--surface-color);
}
</style>