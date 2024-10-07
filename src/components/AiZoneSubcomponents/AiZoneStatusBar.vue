<template>
  <div class="status-bar ai-zone-status-bar">
    <span class="status-item">model: {{ aiModel }}</span>
    <span class="status-item">messages: {{ messageCount }}</span>
    <span class="status-item">tokens: {{ totalTokens }}</span>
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
const { currentChat, totalTokens } = storeToRefs(aiStore)

const aiModel = computed(() => {
  return currentProfile.value ? currentProfile.value.model : 'Unknown'
})

const messageCount = computed(() => {
  return currentChat.value ? currentChat.value.messages.length : 0
})

// totalTokens 已经是响应式的，不需要再包装在 computed 中
</script>

<style scoped>
</style>
