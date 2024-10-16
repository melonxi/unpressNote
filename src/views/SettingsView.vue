<template>
  <div class="settings-view notion-style">
    <div class="settings-header">
      <el-button class="back-button notion-button" @click="goBack">
        <el-icon><ArrowLeft /></el-icon>
        返回笔记
      </el-button>
      <h1>AI 设置</h1>
    </div>
    <div class="settings-container">
      <AISettings />
    </div>
  </div>
</template>

<script setup>
import { useRouter } from 'vue-router'
import { ArrowLeft } from '@element-plus/icons-vue'
import AISettings from '@/components/SettingsComponents/AISettings.vue'

const router = useRouter()

const goBack = () => {
  router.push('/')
}
</script>

<style scoped>
.settings-view {
  padding: 20px;
  max-width: 1000px;
  margin: 0 auto;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif;
  color: #37352f;
}

.settings-header {
  display: flex;
  align-items: center;
  margin-bottom: 20px;
}

.back-button {
  margin-right: 20px;
}

h1 {
  font-size: 2em;
  font-weight: 700;
  margin: 0;
}

.notion-button {
  background-color: #f5f5f5;
  border: 1px solid #e0e0e0;
  border-radius: 3px;
  color: #37352f;
  padding: 8px 12px;
  font-size: 14px;
  transition: background-color 0.3s;
}

.notion-button:hover {
  background-color: #e0e0e0;
}
</style>
