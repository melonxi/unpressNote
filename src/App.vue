<template>
  <!-- eval 路由是确定性截图夹具，多一条窗口头会改掉它们的基线，故排除。 -->
  <AppTitleBar v-if="!isEvalRoute" />
  <InferenceStatusBanner />
  <router-view></router-view>
  <SettingsDialog ref="globalSettingsDialog" />
  <UiFeedbackHost />
</template>

<script setup lang="ts">
import { ref, provide, onMounted } from 'vue'
import SettingsDialog from '@/components/SettingsDialog.vue'
import InferenceStatusBanner from '@/components/InferenceStatusBanner.vue'
import AppTitleBar from '@/components/layout/AppTitleBar.vue'
import UiFeedbackHost from '@/components/ui/UiFeedbackHost.vue'
import { useWindowChrome } from '@/composables/useWindowChrome'
import { useNoteStore, useAIStore, useNoteOverviewStore, useTagStore, useDocChatStore, useGlobalStore, useAgentProposalStore } from '@/store'
const globalStore = useGlobalStore()
const noteStore = useNoteStore()
const aiStore = useAIStore()
const tagStore = useTagStore()
const noteOverviewStore = useNoteOverviewStore()
const docChatStore = useDocChatStore()
const agentProposalStore = useAgentProposalStore()


const globalSettingsDialog = ref<InstanceType<typeof SettingsDialog> | null>(null)

// 路由尚未就绪时也要能判断，故直接读 hash——与下面 onMounted 的 eval 短路同源。
const isEvalRoute = window.location.hash.startsWith('#/eval/')

useWindowChrome()

// 提供一个全局方法来打开设置
provide('openGlobalSettings', () => {
  globalSettingsDialog.value?.showDialog()
})

onMounted(async () => {
  // Eval routes own their deterministic fixture state and must not be
  // overwritten by the regular IndexedDB/bootstrap sequence.
  if (window.location.hash.startsWith('#/eval/')) {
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
