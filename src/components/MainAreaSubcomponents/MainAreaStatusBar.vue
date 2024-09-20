<template>
  <div class="status-bar main-status-bar">
    <span class="status-item">{{ statusMessage }}</span>
    <span class="status-item">
      <el-icon><Timer /></el-icon>
      Last saved: {{ lastSaved }}
    </span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useNoteStore } from '../../store'
import { useRoute } from 'vue-router'
import { Timer } from '@element-plus/icons-vue'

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
