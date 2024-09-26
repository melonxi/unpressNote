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

const noteCount = computed(() => Object.keys(noteStore.noteTreeMap).length)
const tagCount = computed(() => tagStore.tags.length)
</script>
