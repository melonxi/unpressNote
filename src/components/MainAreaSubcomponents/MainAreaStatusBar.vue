<template>
  <div class="status-bar main-status-bar">
    <span class="status-item">
      <writing-fluently-icon theme="outline" v-if="noteStore.currentNote" />
      {{ statusMessage }}
    </span>
    <span class="status-item">
      <save-icon theme="outline" />
      {{ lastSaved }}
    </span>
    <div class="button-group">
      <span class="status-item button" @click="toggleInfoArea" :class="{ 'active': isInfoAreaVisible }">
        <info-icon theme="outline" />
      </span>
      <span class="status-item button" @click="toggleFlashcards" :class="{ 'active': isFlashcardsVisible }">
        <flashlamp-icon theme="outline" />
      </span>
    </div>
  </div>
</template>

<script setup>
import { computed, inject } from 'vue'
import { useNoteStore } from '@/store'
import { Info as InfoIcon, Flashlamp as FlashlampIcon, Save as SaveIcon, WritingFluently as WritingFluentlyIcon } from '@icon-park/vue-next'

const noteStore = useNoteStore()

const isInfoAreaVisible = inject('isInfoAreaVisible')
const toggleInfoArea = inject('toggleInfoArea')
const isFlashcardsVisible = inject('isFlashcardsVisible')
const toggleFlashcards = inject('toggleFlashcards')

const statusMessage = computed(() => {
  return noteStore.currentNote ? `${noteStore.currentNote.title}` : 'no note selected'
})

const lastSaved = computed(() => {
  if (noteStore.currentNote) {
    const date = new Date(noteStore.currentNote.updated_at)
    return date.toLocaleString('default', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).replace(/\//g, '.')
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
  padding: 3px 5px;
  margin: 1px;
  border-radius: 4px;
  transition: all 0.3s ease;
}

.button:hover,
.button.active {
  background-color: #d0d0d0;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.15);
}

</style>
