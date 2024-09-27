<template>
  <div class="toolbar ai-zone-toolbar">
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
  justify-content: flex-end;
  align-items: center;
  width: 100%;
  height: 100%;
  padding: 0 10px;
}

.right-group {
  display: flex;
  align-items: center;
}

.el-button {
  background-color: var(--background-color);
  border: 1px solid var(--border-color);
  color: var(--text-secondary);
  transition: all 0.3s;
}

.el-button:hover {
  background-color: var(--hover-color);
  border-color: var(--primary-color);
  color: var(--primary-color);
}

.el-button:active,
.el-button.is-active {
  background-color: var(--primary-color);
  border-color: var(--primary-color);
  color: var(--text-inverted);
}
</style>