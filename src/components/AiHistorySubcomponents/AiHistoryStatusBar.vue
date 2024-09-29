<template>
  <div class="status-bar ai-history-status-bar">
    <span class="status-item">chat: {{ chatCount }}</span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useAIStore } from '@/store/aiChatStore'

const aiStore = useAIStore()

const chatCount = computed(() => aiStore.chats.length)
</script>

<style scoped>
.ai-history-status-bar {
  background-color: var(--background-color-page);
}
</style>
