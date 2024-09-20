<template>
  <div class="main-status-bar">
    <span>{{ statusMessage }}</span>
    <span>Last saved: {{ lastSaved }}</span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useNoteStore } from '../../store'
import { useRoute } from 'vue-router'

const noteStore = useNoteStore()
const route = useRoute()

const currentNote = computed(() => {
  const noteId = parseInt(route.params.id)
  return noteStore.notes.find(note => note.id === noteId)
})

const statusMessage = computed(() => {
  const message = currentNote.value ? `Editing: ${currentNote.value.title}` : 'No note selected'
  console.log('Status message:', message) // Log status message
  return message
})

const lastSaved = computed(() => {
  if (currentNote.value) {
    const date = new Date(currentNote.value.updated_at)
    const lastSavedTime = date.toLocaleString()
    console.log('Last saved time:', lastSavedTime) // Log last saved time
    return lastSavedTime
  }
  return 'N/A'
})
</script>

<style scoped>
.main-status-bar {
  padding: 5px 10px;
  background-color: #f5f7fa;
  border-top: 1px solid #e6e6e6;
  font-size: 12px;
  display: flex;
  justify-content: space-between;
}
</style>