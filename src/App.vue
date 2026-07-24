<template>
  <InferenceStatusBanner />
  <router-view></router-view>
  <SettingsDialog ref="globalSettingsDialog" />
  <AgentProposalInbox />
</template>

<script setup lang="ts">
import { ref, provide, onMounted } from 'vue'
import SettingsDialog from '@/components/SettingsDialog.vue'
import InferenceStatusBanner from '@/components/InferenceStatusBanner.vue'
import AgentProposalInbox from '@/components/AiAreaSubcomponents/AgentProposalInbox.vue'
import { useNoteStore, useAIStore, useNoteOverviewStore, useTagStore, useDocChatStore, useGlobalStore, useAgentProposalStore } from '@/store'
const globalStore = useGlobalStore()
const noteStore = useNoteStore()
const aiStore = useAIStore()
const tagStore = useTagStore()
const noteOverviewStore = useNoteOverviewStore()
const docChatStore = useDocChatStore()
const agentProposalStore = useAgentProposalStore()


const globalSettingsDialog = ref<InstanceType<typeof SettingsDialog> | null>(null)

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
      agentProposalStore.initialize(),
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
