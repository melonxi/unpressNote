<template>
  <div class="status-bar sidebar-status-bar">
    <span class="status-item">notes: {{ noteCount }}</span>
    <span class="status-item">tags: {{ tagCount }}</span>
  </div>
</template>

<script setup>

import { computed} from 'vue'
import { useNoteStore, useTagStore } from '@/store'

const noteStore = useNoteStore()
const tagStore = useTagStore()

const noteCount = computed(() => Object.keys(noteStore.noteTreeMap).length)
const tagCount = computed(() => tagStore.tags.length)
</script>

<style scoped>
</style>
