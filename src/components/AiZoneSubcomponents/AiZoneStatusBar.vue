<template>
  <div class="status-bar ai-zone-status-bar">
    <span class="status-item">AI Assistant: Online</span>
  </div>
</template>

<script setup>
import { inject } from 'vue'

const noteFooterHeight = inject('noteFooterHeight')
</script>

<style scoped>
.status-bar {
  height: v-bind(noteFooterHeight);
  display: flex;
  align-items: center;
  justify-content: flex-start;
  padding: 0 var(--padding);
}

.status-item {
  color: var(--text-secondary);
  font-size: var(--font-size-xxsmall);
}
</style>
