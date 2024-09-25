import { defineStore } from 'pinia'
import { ref } from 'vue'
import CryptoJS from 'crypto-js'

const ENCRYPTION_KEY = 'your-secret-key' // 请替换为一个安全的密钥

export const useSettingsStore = defineStore('settings', () => {
  const aiSettings = ref({
    apiKey: '',
    baseURL: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    maxTokens: 2048,
    temperature: 1,
    topP: 1,
    frequencyPenalty: 0,
    presencePenalty: 0,
  })

  function encryptApiKey(apiKey) {
    return CryptoJS.AES.encrypt(apiKey, ENCRYPTION_KEY).toString()
  }

  function decryptApiKey(encryptedApiKey) {
    const bytes = CryptoJS.AES.decrypt(encryptedApiKey, ENCRYPTION_KEY)
    return bytes.toString(CryptoJS.enc.Utf8)
  }

  function loadSettings() {
    const storedSettings = localStorage.getItem('aiSettings')
    if (storedSettings) {
      const parsedSettings = JSON.parse(storedSettings)
      if (parsedSettings.apiKey) {
        parsedSettings.apiKey = decryptApiKey(parsedSettings.apiKey)
      }
      aiSettings.value = { ...aiSettings.value, ...parsedSettings }
    }
  }

  function saveSettings() {
    const settingsToSave = { ...aiSettings.value }
    if (settingsToSave.apiKey) {
      settingsToSave.apiKey = encryptApiKey(settingsToSave.apiKey)
    }
    localStorage.setItem('aiSettings', JSON.stringify(settingsToSave))
  }

  function updateAISetting(key, value) {
    aiSettings.value[key] = value
  }

  // 初始加载设置
  loadSettings()

  return {
    aiSettings,
    loadSettings,
    saveSettings,
    updateAISetting
  }
})
