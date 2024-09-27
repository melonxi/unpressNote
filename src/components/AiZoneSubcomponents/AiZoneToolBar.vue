<template>
  <div class="toolbar ai-zone-toolbar">
    <div class="left-group">
      <h2 class="ai-bar-title">AI</h2>
    </div>
    <div class="right-group">
      <el-tooltip :content="chatHistoryVisible ? '隐藏聊天历史' : '显示聊天历史'" placement="bottom">
        <el-button 
          @click="toggleChatHistory" 
          :icon="chatHistoryVisible ? Fold : Expand" 
          :class="{ 'is-active': chatHistoryVisible }"
          circle
        ></el-button>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup>
import { inject, computed } from 'vue'
import { Fold, Expand } from '@element-plus/icons-vue'

const showAIBar = inject('showAIBar')
const chatHistoryVisible = inject('chatHistoryVisible')
const toggleChatHistory = inject('toggleChatHistory')

const canToggleChatHistory = computed(() => showAIBar.value)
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

.right-group {
  opacity: v-bind(canToggleChatHistory ? 1 : 0.5);
  pointer-events: v-bind(canToggleChatHistory ? 'auto' : 'none');
}

.el-button {
  display: flex;
  justify-content: center;
  align-items: center;
}

/* 移除特定的按钮样式 */
.el-button.is-circle {
  /* 移除所有特定样式 */
}

/* 如果需要激活状态的特殊样式，可以这样定义 */
.el-button.is-circle.is-active {
  background-color: var(--primary-color);
  color: var(--text-inverted);
}

/* 我们不需要重新定义悬停效果，因为它已经在 App.vue 中定义了 */
</style>