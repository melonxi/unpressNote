<template>
  <div class="toolbar ai-zone-toolbar">
    <div class="left-group">
      <h2 class="ai-bar-title">AI</h2>
    </div>
    <div class="right-group">
      <el-tooltip :content="showAiHistory ? '隐藏聊天历史' : '显示聊天历史'" placement="bottom">
        <el-button 
          @click="handleToggleAiHistory" 
          :icon="showAiHistory ? Fold : Expand" 
          :class="{ 'is-active': showAiHistory }"
          circle
        ></el-button>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup>
import { inject } from 'vue'
import { Fold, Expand } from '@element-plus/icons-vue'

const showAiHistory = inject('showAiHistory')
const toggleAiHistory = inject('toggleAiHistory')

const handleToggleAiHistory = () => {
  toggleAiHistory()
}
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

.el-button {
  display: flex;
  justify-content: center;
  align-items: center;
}

.el-button.is-circle.is-active {
  background-color: var(--primary-color);
  color: var(--text-inverted);
}
</style>