<template>
  <div class="ai-bar-content">
    <AiZoneToolBar />
    <AiZoneContent />
    <AiZoneStatusBar />
  </div>
</template>

<script setup>
import AiZoneToolBar from './AiZoneSubcomponents/AiZoneToolBar.vue'
import AiZoneContent from './AiZoneSubcomponents/AiZoneContent.vue'
import AiZoneStatusBar from './AiZoneSubcomponents/AiZoneStatusBar.vue'
</script>

<style scoped>
.ai-bar-content {
  padding: var(--padding);
  height: 100%;
  display: flex;
  flex-direction: column;
}
</style>