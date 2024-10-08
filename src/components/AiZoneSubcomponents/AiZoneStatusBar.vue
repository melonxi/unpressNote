<template>
  <div class="status-bar ai-zone-status-bar">
    <span class="status-item">model: {{ aiModel }}</span>
    <span class="status-item">messages: {{ messageCount }}</span>
    <span class="status-item">current tokens: {{ currentChatTokens }}</span>
    <span class="status-item">total tokens: {{ totalTokens }}</span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useSettingsStore } from '@/store/settingsStore'
import { useAIStore } from '@/store/aiChatStore'
import { storeToRefs } from 'pinia'

const settingsStore = useSettingsStore()
const aiStore = useAIStore()

const { currentProfile } = storeToRefs(settingsStore)
const { currentChat, totalTokens, currentChatTokens } = storeToRefs(aiStore)

const aiModel = computed(() => {
  return currentProfile.value ? currentProfile.value.model : 'Unknown'
})

const messageCount = computed(() => {
  return currentChat.value ? currentChat.value.messages.length : 0
})

// 移除这个计算属性
// const currentChatTokens = computed(() => {
//   return currentChat.value && currentChat.value.tokenCount ? currentChat.value.tokenCount : 0
// })

// currentChatTokens 现在直接从 aiStore 中获取
</script>

<style scoped>
</style>
