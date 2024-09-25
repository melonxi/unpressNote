<template>
    <div class="settings-view">
      <el-button class="back-button" @click="goBack">
        <el-icon><ArrowLeft /></el-icon>
        返回笔记
      </el-button>
      <h1>设置</h1>
      <div class="settings-container">
        <div class="settings-sidebar">
          <el-tabs v-model="activeTab" tab-position="left">
            <!-- 移除了 NoteSettings 相关的 tab -->
            <el-tab-pane label="AI 设置" name="ai">
              <AISettings />
            </el-tab-pane>
          </el-tabs>
        </div>
      </div>
    </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ArrowLeft } from '@element-plus/icons-vue'
// 移除了 NoteSettings 的导入
import AISettings from '@/components/SettingsComponents/AISettings.vue'

const router = useRouter()
const route = useRoute()
const activeTab = ref('ai') // 默认选中 AI 设置标签

onMounted(() => {
  if (route.query.tab) {
    activeTab.value = route.query.tab
  }
})

const goBack = () => {
  router.push('/')
}
</script>

<style scoped>
.settings-view {
  padding: 20px;
  max-width: 800px;
  margin: 0 auto;
}

.back-button {
  margin-bottom: 20px;
}

h1 {
  margin-bottom: 20px;
}

.settings-container {
  display: flex;
}

.settings-sidebar {
  flex: 1;
  margin-right: 20px;
}

.el-tabs--left > .el-tabs__header {
  width: 150px;
}

.el-tabs--left > .el-tabs__content {
  margin-left: 150px;
}
</style>