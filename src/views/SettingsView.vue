<template>
  <div class="settings-view notion-style">
    <div class="settings-header">
      <el-button class="back-button notion-button" @click="goBack">
        <el-icon><ArrowLeft /></el-icon>
        返回笔记
      </el-button>
    </div>
    
    <div class="settings-layout">
      <!-- 添加侧边栏导航 -->
      <div class="settings-sidebar">
        <el-menu
          :default-active="activeMenu"
          class="settings-menu"
          @select="handleMenuSelect"
        >
          <el-menu-item index="ai">
            <el-icon><Monitor /></el-icon>
            <span>AI 设置</span>
          </el-menu-item>
          <el-menu-item index="note">
            <el-icon><DocumentFolder /></el-icon>
            <span>笔记设置</span>
          </el-menu-item>
          <el-menu-item index="storage">
            <el-icon><DataAll /></el-icon>
            <span>存储设置</span>
          </el-menu-item>
          <el-menu-item index="mcp">
            <el-icon><Connection /></el-icon>
            <span>本地 MCP</span>
          </el-menu-item>
          <el-menu-item index="metrics">
            <el-icon><DataAnalysis /></el-icon>
            <span>使用指标</span>
          </el-menu-item>
        </el-menu>
      </div>

      <!-- 设置内容区域 -->
      <div class="settings-content">
        <AISettings v-if="activeMenu === 'ai'" />
        <NoteSettings v-if="activeMenu === 'note'" />
        <StorageSettings v-if="activeMenu === 'storage'" />
        <McpSettings v-if="activeMenu === 'mcp'" />
        <DogfoodingMetrics v-if="activeMenu === 'metrics'" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeft, Connection, DataAnalysis } from '@element-plus/icons-vue'
import { Monitor, DocumentFolder, DataAll } from '@icon-park/vue-next'
import AISettings from '@/components/SettingsComponents/AISettings.vue'
import NoteSettings from '@/components/SettingsComponents/NoteSettings.vue'
import StorageSettings from '@/components/SettingsComponents/StorageSettings.vue'
import McpSettings from '@/components/SettingsComponents/McpSettings.vue'
import DogfoodingMetrics from '@/components/SettingsComponents/DogfoodingMetrics.vue'

const router = useRouter()
const activeMenu = ref('ai')

const goBack = (): void => {
  router.push('/')
}

const handleMenuSelect = (index: string): void => {
  activeMenu.value = index
}
</script>

<style scoped>
.settings-view {
  padding: 20px;
  height: 100vh;
  display: flex;
  flex-direction: column;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif;
  color: var(--foreground);
}

.settings-header {
  display: flex;
  align-items: center;
  margin-bottom: 20px;
}

.back-button {
  margin-right: 20px;
}

.settings-layout {
  display: flex;
  flex: 1;
  gap: 20px;
  min-height: 0; /* 确保flex布局正常工作 */
}

.settings-sidebar {
  width: 200px;
  border-right: 1px solid var(--foreground-10);
  background-color: var(--background);
  border-radius: 8px;
  padding: 8px;
  box-shadow: 0 1px 3px color-mix(in oklch, var(--foreground) 5%, transparent);
}

.settings-menu {
  border-right: none;
  background-color: transparent;
}

.settings-content {
  flex: 1;
  overflow: auto;
  padding: 20px;
  background-color: var(--foreground-2);
  border-radius: 8px;
  border: 1px solid var(--foreground-10);
}

.notion-button {
  background-color: var(--foreground-3);
  border: 1px solid var(--foreground-10);
  border-radius: 3px;
  color: var(--foreground);
  padding: 8px 12px;
  font-size: 14px;
  transition: background-color 0.3s;
}

.notion-button:hover {
  background-color: var(--foreground-10);
}

:deep(.el-menu-item) {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 40px;
  line-height: 40px;
  margin: 4px 0;
  border-radius: 6px;
  padding: 0 12px;
  font-size: 14px;
}

:deep(.el-menu-item.is-active) {
  background-color: var(--foreground-3);
  color: var(--foreground);
  font-weight: 500;
}

:deep(.el-menu-item:hover) {
  background-color: var(--foreground-3) !important;
}

:deep(.el-menu-item i) {
  font-size: 16px;
  margin-right: 4px;
}
</style>
