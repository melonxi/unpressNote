<template>
  <div class="status-bar main-status-bar">
    <span class="status-item">{{ statusMessage }}</span>
    <span class="status-item">last saved: {{ lastSaved }}</span>
    <el-button
      class="toggle-info-button"
      :icon="isInfoAreaVisible ? 'el-icon-arrow-down' : 'el-icon-arrow-up'"
      @click="toggleInfoArea"
    >
      {{ isInfoAreaVisible ? 'Hide' : 'Show' }} Info
    </el-button>
    <el-button
      class="toggle-flashcards-button"
      :icon="isFlashcardsVisible ? 'el-icon-arrow-down' : 'el-icon-arrow-up'"
      @click="toggleFlashcards"
    >
      {{ isFlashcardsVisible ? 'Hide' : 'Show' }} Flashcards
    </el-button>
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
  margin-right: 15px;
}

.toggle-info-button {
  margin-left: auto;
}

.toggle-flashcards-button {
  margin-left: 10px;
}
</style>
