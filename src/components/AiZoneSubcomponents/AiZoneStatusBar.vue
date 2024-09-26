<template>
  <div class="status-bar ai-zone-status-bar">
    <span class="status-item">
      <el-icon><ChatLineRound /></el-icon>
      AI 助手状态: 在线
    </span>
  </div>
</template>

<script setup>
import { ChatLineRound } from '@element-plus/icons-vue'
</script>

<style scoped>
.status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--padding);
  background-color: transparent; /* 移除背景色 */
  color: var(--secondary-text-color);
  font-size: var(--font-size-xxsmall);
  border-top: none;
}

.status-item {
  display: flex;
  align-items: center;
}

.status-item .el-icon {
  margin-right: 5px;
  color: var(--primary-color); /* 统一图标颜色 */
}
</style>
