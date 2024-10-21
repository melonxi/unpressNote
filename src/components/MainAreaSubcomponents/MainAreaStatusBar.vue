<template>
  <div class="status-bar main-status-bar">
    <span class="status-item">{{ statusMessage }}</span>
    <span class="status-item">last saved: {{ lastSaved }}</span>
    <div class="button-group">
      <span class="status-item button" @click="toggleInfoArea">
        {{ isInfoAreaVisible ? 'Hide' : 'Show' }} Info
      </span>
      <span class="status-item button" @click="toggleFlashcards">
        {{ isFlashcardsVisible ? 'Hide' : 'Show' }} Flashcards
      </span>
    </div>
  </div>
</template>

<script setup>
import { computed, inject } from 'vue'
import { useNoteStore } from '@/store'
import { useRoute } from 'vue-router'

const noteStore = useNoteStore()
const route = useRoute()

const isInfoAreaVisible = inject('isInfoAreaVisible')
const toggleInfoArea = inject('toggleInfoArea')
const isFlashcardsVisible = inject('isFlashcardsVisible')
const toggleFlashcards = inject('toggleFlashcards')

const currentNote = computed(() => {
  const noteId = parseInt(route.params.id)
  return noteStore.noteTreeMap[noteId]
})

const statusMessage = computed(() => {
  return currentNote.value ? `editing: ${currentNote.value.title}` : 'no note selected'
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
.main-status-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.status-item {
  margin-left: 15px;
  margin-right: 15px;
}


.button-group {
  display: flex;
  gap: 1px;
}

.button {
  cursor: pointer;
  padding: 5px 10px;
  margin: 1px;
  background-color: #e0e0e0;
  border-radius: 4px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
  transition: all 0.3s ease;
}

.button:hover {
  background-color: #d0d0d0;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.15);
}
</style>
