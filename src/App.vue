<template>
  <router-view></router-view>
</template>

<script setup>
import { onMounted } from 'vue'
import { useNoteStore, useAIStore, useNoteOverviewStore, useTagStore, useDocChatStore, useGlobalStore } from '@/store'

const noteStore = useNoteStore()
const aiStore = useAIStore()
const tagStore = useTagStore()
const noteOverviewStore = useNoteOverviewStore()
const docChatStore = useDocChatStore()
const globalStore = useGlobalStore()

onMounted(async () => {
  await Promise.all([
    noteStore.initializeNoteTree(),
    aiStore.initializeAIChatHistory(),
    tagStore.fetchTags(),
    noteOverviewStore.initializeNoteOverviews(),
    docChatStore.initializeDocChats(),
    globalStore.initializeVectorStores()
  ])
})
</script>

<style>
/* 所有样式已移至 global.css */
</style>
