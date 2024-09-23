<template>
  <div class="ai-zone-status-bar">
    <span class="status-item">AI 助手状态: 在线</span>
  </div>
</template>

<script setup>
</script>

<style scoped>
.ai-zone-status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--padding);
  background-color: var(--background-color);
  color: var(--secondary-text-color);
  font-size: var(--font-size-small);
  border-top: 1px solid var(--border-color);
}
.status-item {
  font-size: 1rem;
  color: var(--primary-color);
}
</style>