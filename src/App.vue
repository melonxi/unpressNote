<template>
  <InferenceStatusBanner />
  <router-view></router-view>
  <SettingsDialog ref="globalSettingsDialog" />
</template>

<script setup>
import { ref, provide, onMounted } from 'vue'
import SettingsDialog from '@/components/SettingsDialog.vue'
import InferenceStatusBanner from '@/components/InferenceStatusBanner.vue'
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
  if (window.location.hash === '#/eval/obbase-real') {
    return
  }

  try {
    await Promise.all([
      noteStore.initializeNoteTree(),
      noteOverviewStore.initializeNoteOverviews(),
      tagStore.fetchTags(),
      docChatStore.initializeDocChats(),
      aiStore.initializeAIChatHistory(),
    ])
  } catch (error) {
    console.error('Initialization failed:', error)
  }

  try {
    await globalStore.initializeVectorStores()
  } catch (error) {
    console.error('Vector initialization failed after app bootstrap:', error)
  }
})
</script>

<style>
/* 所有样式已移至 global.css */
</style>
