<template>
    <div class="note-settings">
      <h2>笔记设置</h2>
      <el-form :model="noteSettings" label-width="120px">
        <el-form-item label="默认字体大小">
          <el-input-number v-model="noteSettings.fontSize" :min="8" :max="24" />
        </el-form-item>
        <el-form-item label="默认主题">
          <el-select v-model="noteSettings.theme">
            <el-option label="浅色" value="light" />
            <el-option label="深色" value="dark" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="saveSettings">保存设置</el-button>
        </el-form-item>
      </el-form>
    </div>
  </template>
  
  <script setup>
  import { ref, onMounted } from 'vue'
  import { useSettingsStore } from '../../store'
  
  const settingsStore = useSettingsStore()
  
  const noteSettings = ref({
    fontSize: 14,
    theme: 'light'
  })
  
  onMounted(async () => {
    await settingsStore.fetchSettings()
    noteSettings.value = {
      fontSize: settingsStore.settings.noteFontSize || 14,
      theme: settingsStore.settings.noteTheme || 'light'
    }
  })
  
  const saveSettings = async () => {
    await settingsStore.updateSetting('noteFontSize', noteSettings.value.fontSize)
    await settingsStore.updateSetting('noteTheme', noteSettings.value.theme)
    alert('笔记设置已保存')
  }
  </script>
  
  <style scoped>
  .note-settings {
    max-width: 300px;
    margin: 0 auto;
  }
  </style>