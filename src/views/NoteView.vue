<template>
  <main-area />
</template>

<script setup>
import MainArea from '../components/MainArea.vue'
import { useNoteStore } from '../store'
import { onMounted } from 'vue'

const noteStore = useNoteStore()

onMounted(async () => {
  await noteStore.fetchNotes()
  await noteStore.fetchTags()
})
</script>