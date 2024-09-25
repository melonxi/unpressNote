<template>
    <div class="ai-settings">
      <h2>AI 设置</h2>
      <el-form :model="settingsStore.aiSettings" label-width="180px">
        <el-form-item label="API 密钥">
          <el-input
            v-model="settingsStore.aiSettings.apiKey"
            type="password"
            show-password
            @input="updateSetting('apiKey', $event)"
            placeholder="请输入以 'sk-' 开头的 API 密钥"
          />
        </el-form-item>
        <el-form-item label="基础 URL">
          <el-input v-model="settingsStore.aiSettings.baseURL" @change="updateSetting('baseURL', $event)" />
        </el-form-item>
        <el-form-item label="模型">
          <el-select v-model="settingsStore.aiSettings.model" @change="updateSetting('model', $event)">
            <el-option label="deepseek-chat" value="deepseek-chat" />
            <el-option label="deepseek-coder" value="deepseek-coder" />
          </el-select>
        </el-form-item>
        <el-form-item label="最大令牌数">
          <el-input-number v-model="settingsStore.aiSettings.maxTokens" :min="1" :max="4096" @change="updateSetting('maxTokens', $event)" />
        </el-form-item>
        <el-form-item label="温度">
          <el-slider v-model="settingsStore.aiSettings.temperature" :min="0" :max="2" :step="0.1" @change="updateSetting('temperature', $event)" />
        </el-form-item>
        <el-form-item label="Top P">
          <el-slider v-model="settingsStore.aiSettings.topP" :min="0" :max="1" :step="0.01" @change="updateSetting('topP', $event)" />
        </el-form-item>
        <el-form-item label="频率惩罚">
          <el-slider v-model="settingsStore.aiSettings.frequencyPenalty" :min="-2" :max="2" :step="0.1" @change="updateSetting('frequencyPenalty', $event)" />
        </el-form-item>
        <el-form-item label="存在惩罚">
          <el-slider v-model="settingsStore.aiSettings.presencePenalty" :min="-2" :max="2" :step="0.1" @change="updateSetting('presencePenalty', $event)" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="saveSettings">保存设置</el-button>
          <el-button @click="resetSettings">重置为默认值</el-button>
        </el-form-item>
      </el-form>
    </div>
</template>

<script setup>
import { useSettingsStore } from '@/store/settingsStore'
import { ElMessage } from 'element-plus'

const settingsStore = useSettingsStore()

const updateSetting = (key, value) => {
  if (key === 'apiKey' && !value.startsWith('sk-')) {
    ElMessage.warning('API 密钥应以 "sk-" 开头')
    return
  }
  settingsStore.updateAISetting(key, value)
}

const saveSettings = () => {
  settingsStore.saveSettings()
  ElMessage.success('AI 设置已保存')
}

const resetSettings = () => {
  const defaultSettings = {
    apiKey: '',
    baseURL: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    maxTokens: 2048,
    temperature: 1,
    topP: 1,
    frequencyPenalty: 0,
    presencePenalty: 0,
  }
  
  Object.entries(defaultSettings).forEach(([key, value]) => {
    settingsStore.updateAISetting(key, value)
  })
  
  settingsStore.saveSettings()
  ElMessage.success('AI 设置已重置为默认值')
}
</script>

<style scoped>
.ai-settings {
  max-width: 600px;
  margin: 0 auto;
}
</style>