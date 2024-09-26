<template>
  <div class="status-bar sidebar-status-bar">
    <span class="status-item">Notes: {{ noteCount }}</span>
    <span class="status-item">Tags: {{ tagCount }}</span>
  </div>
</template>

<script setup>
import { useNoteStore, useTagStore } from '@/store'
import { computed, inject } from 'vue'

const noteStore = useNoteStore()
const tagStore = useTagStore()
const noteFooterHeight = inject('noteFooterHeight')

const noteCount = computed(() => Object.keys(noteStore.noteTreeMap).length)
const tagCount = computed(() => tagStore.tags.length)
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
