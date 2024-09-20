<template>
  <div class="status-bar sidebar-status-bar">
    <span class="status-item">
      <el-icon><Document /></el-icon>
      Notes: {{ noteStore.notes.length }}
    </span>
    <span class="status-item">
      <el-icon><Collection /></el-icon>
      Tags: {{ noteStore.tags.length }}
    </span>
  </div>
</template>

<script setup>
import { useNoteStore } from '../../store'
import { Document, Collection } from '@element-plus/icons-vue'

const noteStore = useNoteStore()
</script>

<style scoped>
.status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--padding);
  height: var(--footer-height);
  background-color: var(--background-color);
  color: var(--secondary-text-color);
  font-size: var(--font-size-small);
  border-top: 1px solid var(--border-color);
}

.status-item {
  display: flex;
  align-items: center;
}

.status-item .el-icon {
  margin-right: 5px;
}
</style>
