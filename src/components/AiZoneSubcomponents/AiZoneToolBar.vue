<template>
  <div class="toolbar ai-zone-toolbar">
    <h2 class="ai-bar-title">AI</h2>
    <div class="button-group">
      <el-button type="primary" :icon="ChatSquare" circle></el-button>
      <el-button :icon="CircleClose" circle></el-button>
      <el-button type="danger" :icon="Refresh" circle></el-button>
      <el-button :icon="Setting" circle></el-button>
    </div>
  </div>
</template>

<script setup>
import { ChatSquare, CircleClose, Refresh, Setting } from '@element-plus/icons-vue'
</script>

<style scoped>
.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px;
  background-color: var(--el-bg-color-overlay);
}

.ai-zone-toolbar {
  flex-wrap: wrap;
}

.ai-bar-title {
  font-size: 1.2rem;
  color: var(--el-color-primary);
  margin: 0;
}

.button-group {
  display: flex;
  flex-wrap: wrap;
}

.el-button {
  margin: 2px;
  background: transparent;
  border: none;
  padding: 4px;
  color: var(--el-text-color-regular);
  font-size: 14px;
  line-height: 1;
  height: 24px;
  width: 24px;
}

.el-button:hover {
  color: var(--el-color-primary);
}

.el-button[type="primary"] {
  color: var(--el-color-primary);
}

.el-button[type="danger"] {
  color: var(--el-color-danger);
}

.el-button[type="primary"]:hover,
.el-button[type="danger"]:hover {
  opacity: 0.8;
}

:deep(.el-button .el-icon) {
  font-size: 16px;
}
</style>