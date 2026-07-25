<template>
  <div v-if="visible" class="settings-overlay">
    <div class="settings-modal notion-style">
      <div class="settings-view">
        <div class="settings-header">
          <div class="header-left">
            <el-button class="close-button" @click="closeDialog">
              <el-icon><Close /></el-icon>
            </el-button>
            <h2 class="header-title">设置</h2>
          </div>
        </div>
        
        <div class="settings-layout">
          <div class="settings-sidebar">
            <el-menu
              :default-active="activeMenu"
              class="settings-menu"
              @select="handleMenuSelect"
            >
              <el-menu-item index="ai">
                <el-icon><MagicWand theme="outline" /></el-icon>
                <span>AI 设置</span>
              </el-menu-item>
              <el-menu-item index="appearance">
                <el-icon><Platte theme="outline" /></el-icon>
                <span>外观</span>
              </el-menu-item>
              <el-menu-item index="note">
                <el-icon><Book theme="outline" /></el-icon>
                <span>笔记设置</span>
              </el-menu-item>
              <el-menu-item index="storage">
                <el-icon><DataFile theme="outline" /></el-icon>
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

          <div class="settings-content">
            <div class="content-container">
              <AISettings v-if="activeMenu === 'ai'" />
              <AppearanceSettings v-if="activeMenu === 'appearance'" />
              <NoteSettings v-if="activeMenu === 'note'" />
              <StorageSettings v-if="activeMenu === 'storage'" />
              <McpSettings v-if="activeMenu === 'mcp'" />
              <DogfoodingMetrics v-if="activeMenu === 'metrics'" />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { Close, Connection, DataAnalysis } from '@element-plus/icons-vue'
import { Book, MagicWand, DataFile, Platte } from '@icon-park/vue-next'
import AISettings from './SettingsComponents/AISettings.vue'
import AppearanceSettings from './SettingsComponents/AppearanceSettings.vue'
import NoteSettings from './SettingsComponents/NoteSettings.vue'
import StorageSettings from './SettingsComponents/StorageSettings.vue'
import McpSettings from './SettingsComponents/McpSettings.vue'
import DogfoodingMetrics from './SettingsComponents/DogfoodingMetrics.vue'

const visible = ref(false)
const activeMenu = ref('ai')

const showDialog = (): void => {
  visible.value = true
}

const closeDialog = (): void => {
  visible.value = false
}

const handleMenuSelect = (index: string): void => {
  activeMenu.value = index
}

defineExpose({
  showDialog,
  closeDialog
})
</script>

<style scoped>
.settings-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: var(--overlay);
  backdrop-filter: blur(2px);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: var(--z-modal);
}

.settings-modal {
  background: var(--background);
  border-radius: var(--panel-radius-inner);
  width: 90%;
  max-width: 1500px;
  height: 85vh;
  position: relative;
  box-shadow: var(--shadow-medium);
  animation: modalFadeIn 0.2s ease-out;
  overflow: hidden;
}

@keyframes modalFadeIn {
  from {
    opacity: 0;
    transform: scale(0.98);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.settings-view {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.settings-header {
  padding: 14px 20px;
  border-bottom: 1px solid var(--border);
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.header-title {
  font-size: var(--app-text-base);
  font-weight: 500;
  color: var(--foreground);
  margin: 0;
}

.close-button {
  padding: 4px;
  border: none;
  background: transparent;
  color: var(--foreground);
  border-radius: var(--radius);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.1s ease;
}

.close-button:hover {
  background-color: var(--foreground-5);
}

.settings-layout {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.settings-sidebar {
  width: 200px;
  border-right: 1px solid var(--border);
  padding: 12px 8px;
}

.settings-content {
  flex: 1;
  overflow: hidden;
  background-color: var(--foreground-2);
  border-bottom-right-radius: var(--panel-radius-inner);
}

.content-container {
  height: 100%;
  padding: 16px;
  overflow-y: auto;
}

.settings-menu {
  border-right: none;
  background: transparent;
}

:deep(.el-menu-item) {
  height: 36px;
  line-height: 36px;
  border-radius: var(--radius);
  margin: 2px 0;
  padding: 0 12px;
}

:deep(.el-menu-item.is-active) {
  background-color: var(--foreground-5);
  color: var(--foreground);
  font-weight: 500;
}

:deep(.el-menu-item:hover) {
  background-color: var(--foreground-3) !important;
}

:deep(.el-menu-item i) {
  font-size: var(--app-text-base);
  margin-right: 8px;
  color: var(--foreground-80);
}

/* 自定义滚动条样式 */
.content-container::-webkit-scrollbar {
  width: 8px;
}

.content-container::-webkit-scrollbar-track {
  background: transparent;
}

.content-container::-webkit-scrollbar-thumb {
  background-color: var(--foreground-20);
  border-radius: 4px;
}

.content-container::-webkit-scrollbar-thumb:hover {
  background-color: var(--foreground-subtle);
}
</style>
