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
  height: 100%; /* 确保高度占满父容器 */
}

.main-header {
  border-bottom: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.main-footer {
  border-top: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}
</style>