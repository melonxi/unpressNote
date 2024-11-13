<template>
  <router-view></router-view>
  <SettingsDialog ref="globalSettingsDialog" />
</template>

<script setup>
import { ref, provide, onMounted } from 'vue'
import SettingsDialog from '@/components/SettingsDialog.vue'
import { useNoteStore, useAIStore, useNoteOverviewStore, useTagStore, useDocChatStore, useGlobalStore } from '@/store'
const globalStore = useGlobalStore()
const noteStore = useNoteStore()
const aiStore = useAIStore()
const tagStore = useTagStore()
const noteOverviewStore = useNoteOverviewStore()
const docChatStore = useDocChatStore()


const globalSettingsDialog = ref(null)

// 提供一个全局方法来打开设置
provide('openGlobalSettings', () => {
  globalSettingsDialog.value?.showDialog()
})

onMounted(async () => {
  await Promise.all([
    globalStore.initializeVectorStores(),
    noteStore.initializeNoteTree(),
    noteOverviewStore.initializeNoteOverviews(),
    tagStore.fetchTags(),
    docChatStore.initializeDocChats(),
    aiStore.initializeAIChatHistory(),
  ])
})
</script>

<style>
/* 所有样式已移至 global.css */
</style>
