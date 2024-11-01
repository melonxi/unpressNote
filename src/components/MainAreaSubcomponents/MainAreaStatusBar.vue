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

const noteStore = useNoteStore()

const isInfoAreaVisible = inject('isInfoAreaVisible')
const toggleInfoArea = inject('toggleInfoArea')
const isFlashcardsVisible = inject('isFlashcardsVisible')
const toggleFlashcards = inject('toggleFlashcards')

const statusMessage = computed(() => {
  return noteStore.currentNote ? `editing: ${noteStore.currentNote.title}` : 'no note selected'
})

const lastSaved = computed(() => {
  if (noteStore.currentNote) {
    const date = new Date(noteStore.currentNote.updated_at)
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
