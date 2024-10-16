import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import CryptoJS from 'crypto-js'
import ollama from 'ollama'

const ENCRYPTION_KEY = 'your-secret-key' // 请替换为一个安全的密钥

export const useSettingsStore = defineStore('settings', () => {
  const aiProfiles = ref([])
  const currentProfileId = ref(null)

  // 定义配置文件模板
  const profileTemplate = {
    id: '',
    provider: '',
    model: '',
    baseURL: '',
    apiKey: '',
    max_tokens: 1024,
    temperature: 0.3,  // 调整默认值
    top_p: 1,
    n: 1,
    presence_penalty: 0,
    frequency_penalty: 0,
    response_format: { type: 'text' },
    stop: [],  // 改为空数组，允许String或List[String]
    stream: false,
    status: 'enabled', // 'enabled' 或 'disabled'
    createdAt: '',
    updatedAt: '',
    ollama: {
      model: '',
      baseUrl: 'http://localhost:11434', // Ollama默认地址
    },
  }

  function encryptApiKey(apiKey) {
    return CryptoJS.AES.encrypt(apiKey, ENCRYPTION_KEY).toString()
  }

  function decryptApiKey(encryptedApiKey) {
    const bytes = CryptoJS.AES.decrypt(encryptedApiKey, ENCRYPTION_KEY)
    return bytes.toString(CryptoJS.enc.Utf8)
  }

  function loadProfiles() {
    const storedProfiles = localStorage.getItem('aiProfiles')
    if (storedProfiles) {
      aiProfiles.value = JSON.parse(storedProfiles).map(profile => ({
        ...profileTemplate,
        ...profile,
        apiKey: profile.apiKey ? decryptApiKey(profile.apiKey) : ''
      }))
    }
    currentProfileId.value = localStorage.getItem('currentProfileId')
  }

  function saveProfiles() {
    const profilesToSave = aiProfiles.value.map(profile => ({
      ...profile,
      apiKey: profile.apiKey ? encryptApiKey(profile.apiKey) : ''
    }))
    localStorage.setItem('aiProfiles', JSON.stringify(profilesToSave))
    localStorage.setItem('currentProfileId', currentProfileId.value)
  }

  function addProfile(profile) {
    const id = `${profile.provider}_${profile.model}_${Date.now()}`
    const newProfile = {
      ...profileTemplate,
      ...profile,
      id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
    aiProfiles.value.push(newProfile)
    saveProfiles()
    return id
  }

  function updateProfile(id, updates) {
    const index = aiProfiles.value.findIndex(p => p.id === id)
    if (index !== -1) {
      aiProfiles.value[index] = {
        ...aiProfiles.value[index],
        ...updates,
        updatedAt: new Date().toISOString()
      }
      saveProfiles()
    }
  }

  function deleteProfile(id) {
    aiProfiles.value = aiProfiles.value.filter(p => p.id !== id)
    if (currentProfileId.value === id) {
      currentProfileId.value = aiProfiles.value.length > 0 ? aiProfiles.value[0].id : null
    }
    saveProfiles()
  }

  function setCurrentProfile(id) {
    const profile = aiProfiles.value.find(p => p.id === id)
    if (profile && profile.status === 'enabled') {
      currentProfileId.value = id
      saveProfiles()
    } else {
      console.warn('Attempted to set a disabled or non-existent profile as current')
    }
  }

  // 将 getCurrentProfile 修改为计算属性
  const currentProfile = computed(() => {
    return aiProfiles.value.find(p => p.id === currentProfileId.value) || null
  })

  // 将 getProfileByProviderAndModel 修改为计算属性
  const getProfileByProviderAndModel = computed(() => {
    return (provider, model) => aiProfiles.value.find(p => p.provider === provider && p.model === model) || null
  })

  // Add this computed property
  const enabledProfiles = computed(() => {
    return aiProfiles.value.filter(profile => profile.status === 'enabled')
  })

  // 添加一个新的计算属性
  const currentOllamaProfile = computed(() => {
    if (currentProfile.value && currentProfile.value.provider === 'ollama') {
      return currentProfile.value.ollama
    }
    return null
  })

  // 初始加载配置
  loadProfiles()

  return {
    aiProfiles,
    currentProfileId,
    profileTemplate, // Add this line to expose the template
    loadProfiles,
    saveProfiles,
    addProfile,
    updateProfile,
    deleteProfile,
    setCurrentProfile,
    currentProfile, // 替换 getCurrentProfile
    getProfileByProviderAndModel, // 保持原名，但现在是计算属性
    enabledProfiles, // Add this line
    currentOllamaProfile
  }
})
