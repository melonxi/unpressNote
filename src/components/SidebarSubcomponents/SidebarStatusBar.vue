<template>
  <div class="status-bar sidebar-status-bar">
    <span class="status-item">笔记: {{ noteCount }}</span>
    <span class="status-item">标签: {{ tagCount }}</span>
  </div>
</template>

<script setup lang="ts">

import { computed} from 'vue'
import { useNoteStore, useTagStore } from '@/store'

const noteStore = useNoteStore()
const tagStore = useTagStore()

const noteCount = computed(() => Object.keys(noteStore.noteTreeMap).length)
const tagCount = computed(() => tagStore.tags.length)
</script>

<style scoped>
</style>
