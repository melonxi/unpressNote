<template>
  <div class="status-bar sidebar-status-bar">
    <span class="status-item">notes: {{ noteCount }}</span>
    <span class="status-item">tags: {{ tagCount }}</span>
  </div>
</template>

<script setup>
import { useNoteStore, useTagStore } from '@/store'
import { computed, inject } from 'vue'

const noteStore = useNoteStore()
const tagStore = useTagStore()

const noteCount = computed(() => Object.keys(noteStore.noteTreeMap).length)
const tagCount = computed(() => tagStore.tags.length)
</script>

<style scoped>
.sidebar-status-bar {
  background-color: var(--background-color-page);
}
</style>
