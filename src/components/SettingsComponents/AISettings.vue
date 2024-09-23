<template>
    <div class="ai-settings">
      <h2>AI 设置</h2>
      <el-form :model="aiSettings" label-width="120px">
        <el-form-item label="API 密钥">
          <el-input v-model="aiSettings.apiKey" type="password" show-password />
        </el-form-item>
        <el-form-item label="基础 URL">
          <el-input v-model="aiSettings.baseURL" />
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
  
  const aiSettings = ref({
    apiKey: '',
    baseURL: 'https://api.deepseek.com'
  })
  
  onMounted(async () => {
    await settingsStore.fetchSettings()
    aiSettings.value = {
      apiKey: settingsStore.settings.aiApiKey || '',
      baseURL: settingsStore.settings.aiBaseURL || 'https://api.deepseek.com'
    }
  })
  
  const saveSettings = async () => {
    await settingsStore.updateSetting('aiApiKey', aiSettings.value.apiKey)
    await settingsStore.updateSetting('aiBaseURL', aiSettings.value.baseURL)
    alert('AI 设置已保存')
  }
  </script>
  
  <style scoped>
  .ai-settings {
    max-width: 500px;
    margin: 0 auto;
  }
  </style>