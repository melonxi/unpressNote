<template>
  <div class="status-bar main-status-bar">
    <span class="status-item">
      <el-icon><Edit /></el-icon>
      {{ statusMessage }}
    </span>
    <span class="status-item">
      <el-icon><Timer /></el-icon>
      Last saved: {{ lastSaved }}
    </span>
  </div>
</template>

<script setup>
import { computed, inject } from 'vue'
import { useNoteStore } from '../../store'
import { useRoute } from 'vue-router'
import { Edit, Timer } from '@element-plus/icons-vue'

const noteStore = useNoteStore()
const route = useRoute()

const currentNote = computed(() => {
  const noteId = parseInt(route.params.id)
  return noteStore.notes.find(note => note.id === noteId)
})

const statusMessage = computed(() => {
  return currentNote.value ? `Editing: ${currentNote.value.title}` : 'No note selected'
})

const lastSaved = computed(() => {
  if (currentNote.value) {
    const date = new Date(currentNote.value.updated_at)
    return date.toLocaleString()
  }
  return 'N/A'
})

const noteFooterHeight = inject('noteFooterHeight')
</script>

<style scoped>
.status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--padding);
  height: v-bind(noteFooterHeight);
  background-color: transparent; /* 移除背景色 */
  color: var(--secondary-text-color);
  font-size: var(--font-size-small);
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
