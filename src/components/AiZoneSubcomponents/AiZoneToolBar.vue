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

/* 移除了按钮相关的样式 */
</style>