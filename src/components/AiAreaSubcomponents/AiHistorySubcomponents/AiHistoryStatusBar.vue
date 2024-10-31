<template>
  <div class="status-bar ai-history-status-bar">
    <span class="status-item">
      Chats: {{ totalChatCount }}
    </span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useDocChatStore } from '@/store'

const docChatStore = useDocChatStore()

const totalChatCount = computed(() => {
  return docChatStore.docChats.length
})
</script>

<style scoped>
</style>
