<template>
  <div class="ai-zone-toolbar">
    <h2 class="ai-bar-title">AI</h2>
    <el-button type="primary" :icon="ChatSquare" circle></el-button>
    <el-button :icon="CircleClose" circle></el-button>
    <el-button type="danger" :icon="Refresh" circle></el-button>
    <el-button :icon="Setting" circle></el-button>
  </div>
</template>

<script setup>
import { ChatSquare, CircleClose, Refresh, Setting } from '@element-plus/icons-vue'
</script>

<style scoped>
.ai-zone-toolbar  {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.ai-bar-title {
  font-size: 1.5rem;
  margin-bottom: 1rem;
  color: var(--primary-color);
  text-align: center;
}

.el-button {
  margin: 0 4px;
}

.el-button:first-child {
  margin-left: 0;
}

.el-button:last-child {
  margin-right: 0;
}

:deep(.custom-message-box.danger .el-message-box__status) {
  color: var(--el-color-danger);
}

:deep(.custom-message-box.danger .el-button--primary) {
  background-color: var(--el-color-danger);
  border-color: var(--el-color-danger);
}

:deep(.custom-message-box.danger .el-button--primary:hover) {
  background-color: var(--el-color-danger-light-3);
  border-color: var(--el-color-danger-light-3);
}
</style>