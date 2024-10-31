<template>
  <div class="status-bar ai-zone-status-bar">
    <span class="status-item">Last updated: {{ lastUpdatedTime }}</span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { storeToRefs } from 'pinia'

const docChatStore = useDocChatStore()
const { currentDocChat } = storeToRefs(docChatStore)

const lastUpdatedTime = computed(() => {
  if (!currentDocChat.value || !currentDocChat.value.updated_at) return 'Never'
  return new Date(currentDocChat.value.updated_at).toLocaleString()
})
</script>

<style scoped>
</style>
