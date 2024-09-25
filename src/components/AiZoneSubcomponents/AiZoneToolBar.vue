<template>
  <div class="toolbar ai-zone-toolbar">
    <div class="left-group">
      <h2 class="ai-bar-title">AI</h2>
    </div>
    <div class="right-group">
      <el-button @click="toggleChatHistory" :icon="chatHistoryVisible ? Fold : Expand" circle></el-button>
    </div>
  </div>
</template>

<script setup>
import { inject } from 'vue'
import { Fold, Expand } from '@element-plus/icons-vue'

const chatHistoryVisible = inject('chatHistoryVisible')
const toggleChatHistory = inject('toggleChatHistory')
</script>

<style scoped>
.ai-zone-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
}

.left-group, .right-group {
  display: flex;
  align-items: center;
}

.ai-bar-title {
  margin: 0;
  font-size: 1.2em;
}
</style>