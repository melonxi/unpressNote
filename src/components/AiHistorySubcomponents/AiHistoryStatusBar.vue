<template>
  <div class="status-bar ai-history-status-bar">
    <span class="status-item">Chat History : {{ chatCount }}</span>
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
  display: flex;
  justify-content: flex-end;
  align-items: center;
  padding: 0 var(--padding);
  height: 100%;
  font-size: var(--font-size-xsmall);
  color: var(--text-secondary);
  background-color: var(--background-color-page);
}

.status-item {
  display: flex;
  align-items: center;
}
</style>
