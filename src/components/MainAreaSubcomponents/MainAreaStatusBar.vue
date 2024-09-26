<template>
  <div class="status-bar main-status-bar">
    <span class="status-item">{{ statusMessage }}</span>
    <span class="status-item">Last saved: {{ lastSaved }}</span>
  </div>
</template>

<script setup>
import { computed, inject } from 'vue'
import { useNoteStore } from '@/store'
import { useRoute } from 'vue-router'

const noteStore = useNoteStore()
const route = useRoute()
const noteFooterHeight = inject('noteFooterHeight')

const currentNote = computed(() => {
  const noteId = parseInt(route.params.id)
  return noteStore.noteTreeMap[noteId]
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
  height: v-bind(noteFooterHeight);
  display: flex;
  align-items: center;
  justify-content: flex-start;
  padding: 0 var(--padding);
}

.status-item {
  color: var(--text-secondary);
  font-size: var(--font-size-xxsmall);
  margin-right: 20px;
}
</style>
