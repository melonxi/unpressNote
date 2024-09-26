<template>
  <div class="status-bar sidebar-status-bar">
    <span class="status-item">
      <el-icon><Document /></el-icon>
      Notes: {{ noteCount }}
    </span>
    <span class="status-item">
      <el-icon><Collection /></el-icon>
      Tags: {{ tagCount }}
    </span>
  </div>
</template>

<script setup>
import { Document, Collection } from '@element-plus/icons-vue'
import { useNoteStore, useTagStore } from '@/store'
import { computed, inject, watch } from 'vue'

const noteStore = useNoteStore()
const tagStore = useTagStore()
const dataLoaded = inject('dataLoaded')

// 使用计算属性来获取笔记和标签的数量
const noteCount = computed(() => Object.keys(noteStore.noteTreeMap).length)
const tagCount = computed(() => tagStore.tags.length)

watch(dataLoaded, (isLoaded) => {
  if (isLoaded) {
    // 数据已加载，可以执行需要的操作
  }
})
</script>

<style scoped>
.status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--padding);
  background-color: transparent; /* 移除背景色 */
  color: var(--secondary-text-color);
  font-size: var(--font-size-xxsmall);
  border-top: none;
}

.status-item {
  display: flex;
  align-items: center;
}

.status-item .el-icon {
  margin-right: 5px;
  color: var(--primary-color); /* 统一图标颜色 */
}
</style>
