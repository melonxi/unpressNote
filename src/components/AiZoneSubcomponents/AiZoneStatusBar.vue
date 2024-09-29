<template>
  <div class="status-bar ai-zone-status-bar">
    <span class="status-item">model: {{ aiModel }}</span>
    <span class="status-item">messages: {{ messageCount }}</span>
    <span class="status-item">tokens: {{ tokenCount }}</span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useSettingsStore } from '@/store/settingsStore'
import { useAIStore } from '@/store/aiChatStore'

const settingsStore = useSettingsStore()
const aiStore = useAIStore()

const aiModel = computed(() => settingsStore.aiSettings.model || 'Unknown')

const messageCount = computed(() => {
  return aiStore.currentChat ? aiStore.currentChat.messages.length : 0
})

const tokenCount = computed(() => aiStore.totalTokens || 0)

// 移除了 isGenerating 计算属性
</script>

<style scoped>
.ai-zone-status-bar {
  background-color: var(--background-color-page);
}

</style>
