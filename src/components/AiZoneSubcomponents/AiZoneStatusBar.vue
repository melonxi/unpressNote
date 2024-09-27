<template>
  <div class="status-bar ai-zone-status-bar">
    <span class="status-item">Model: {{ aiModel }}</span>
    <span class="status-item">Messages: {{ messageCount }}</span>
    <span class="status-item">Tokens: {{ tokenCount }}</span>
    <span class="status-item" v-if="isGenerating">Generating...</span>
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

const isGenerating = computed(() => aiStore.isGenerating)
</script>

<style scoped>
.ai-zone-status-bar {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  padding: 0 10px;
  font-size: 0.9em;
  color: var(--text-secondary);
  background-color: var(--background-color-page);
  height: 100%;
}

.status-item {
  margin-left: 15px;
}

.status-item:first-child {
  margin-left: 0;
}
</style>
