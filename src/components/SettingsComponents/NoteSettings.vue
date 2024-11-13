<template>
  <div class="note-settings">
    <div class="settings-section">
      <h3>笔记设置</h3>
      <el-form :model="noteSettings" label-width="120px">
        <!-- 移除所有 el-form-item -->
      </el-form>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useSettingsStore } from '@/store'

const settingsStore = useSettingsStore()

const noteSettings = ref({})

onMounted(async () => {
  await settingsStore.fetchSettings()
})
</script>

<style scoped>
.note-settings {
  padding-left: 12px;
  padding-right: 12px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif;
  color: #37352f;
}

.settings-section {
  padding: 12px 0;
}

h3 {
  margin-bottom: 24px;
  font-size: 1.2em;
  color: rgb(55, 53, 47);
  font-weight: 500;
}

:deep(.el-form-item) {
  margin-bottom: 24px;
}

:deep(.el-form-item__label) {
  color: rgb(55, 53, 47);
  font-weight: 500;
}
</style>