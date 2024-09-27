<template>
  <div class="status-bar ai-zone-status-bar">
    <span class="status-item">AI Assistant: {{ aiProvider }}</span>
    <span class="status-item">Model: {{ aiModel }}</span>
    <span class="status-item">Messages: {{ messageCount }}</span>
    <span class="status-item" v-if="isGenerating">Generating...</span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useSettingsStore } from '@/store/settingsStore'
import { useAIStore } from '@/store/aiChatStore'

const settingsStore = useSettingsStore()
const aiStore = useAIStore()

const baseURL = computed(() => settingsStore.aiSettings.baseURL)
const aiModel = computed(() => settingsStore.aiSettings.model || 'Unknown')

const aiProvider = computed(() => {
  if (!baseURL.value) return 'Unknown'
  
  try {
    const url = new URL(baseURL.value)
    const domain = url.hostname.split('.')
    return domain[domain.length - 2] || 'Unknown'
  } catch (error) {
    console.error('Error parsing baseURL:', error)
    return 'Unknown'
  }
})

const messageCount = computed(() => {
  return aiStore.currentChat ? aiStore.currentChat.messages.length : 0
})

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
