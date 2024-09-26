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
