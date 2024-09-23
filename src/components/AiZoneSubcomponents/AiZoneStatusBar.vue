<template>
  <div class="ai-zone-status-bar">
    <span class="status-item">AI 助手状态: 在线</span>
  </div>
</template>

<script setup>
</script>

<style scoped>
.ai-zone-status-bar {
  padding: var(--padding);
  background-color: var(--surface-color);
  box-shadow: var(--box-shadow);
  text-align: center;
}
.status-item {
  font-size: 1rem;
  color: var(--primary-color);
}
</style>