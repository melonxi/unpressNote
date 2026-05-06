import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import CryptoJS from 'crypto-js'

const ENCRYPTION_KEY = 'your-secret-key' // 请替换为一个安全的密钥

export const useSettingsStore = defineStore('settings', () => {
  const aiProfiles = ref([])
  const currentChatProfileId = ref(null)
  const currentEmbeddingProfileId = ref(null)
  const currentRankerProfileId = ref(null)
  const currentAutocompleteProfileId = ref(null)

  // 定义配置文件模板
  const profileTemplate = {
    id: '',
    createdAt: '',
    updatedAt: '',
    status: 'enabled', // 'enabled' 或 'disabled'
    type: 'chat', // New field to distinguish between chat, embedding, and ranker
    interfaceType: '', // 新增接口类型字段
    provider: '',
    
    modelOptions: {
      max_tokens: 2000,
      temperature: 0.7,
      top_p: 1,
      n: 1,
      frequency_penalty: 0,
      presence_penalty: 0,
      response_format: { type: 'text' },
      stop: [],
      stream: true,
    },
    
    
    openai: {
      model: '',
      baseURL: '',
      apiKey: '',
    },
    openaiCompatible: {
      model: '',
      baseURL: '',
      apiKey: '',
    },
    anthropic: {
      model: '',
      apiKey: '',
      baseURL: '',
    },
    azureOpenai: {  // 简化 Azure OpenAI 配置
      endpoint: '',
      apiKey: '',
      apiVersion: '2024-05-01-preview',
      deployment: '', // deployment 就是模型名称
    },
    ollama: {
      model: '',
      baseUrl: 'http://localhost:11434', // Ollama默认地址
    },
    huggingface: {
      model: '',
      localModelPath: '', // 新增本地模型路径
      cacheDir: '',      // 新增缓存目录
    },
    
  }

  function encryptApiKey(apiKey) {
    return CryptoJS.AES.encrypt(apiKey, ENCRYPTION_KEY).toString()
  }

  function decryptApiKey(encryptedApiKey) {
    const bytes = CryptoJS.AES.decrypt(encryptedApiKey, ENCRYPTION_KEY)
    return bytes.toString(CryptoJS.enc.Utf8)
  }

  function normalizeProfile(profile) {
    const merged = {
      ...profileTemplate,
      ...profile,
      modelOptions: {
        ...profileTemplate.modelOptions,
        ...profile.modelOptions,
      },
      openai: {
        ...profileTemplate.openai,
        ...profile.openai,
      },
      openaiCompatible: {
        ...profileTemplate.openaiCompatible,
        ...profile.openaiCompatible,
      },
      anthropic: {
        ...profileTemplate.anthropic,
        ...profile.anthropic,
      },
      azureOpenai: {
        ...profileTemplate.azureOpenai,
        ...profile.azureOpenai,
      },
      ollama: {
        ...profileTemplate.ollama,
        ...profile.ollama,
      },
      huggingface: {
        ...profileTemplate.huggingface,
        ...profile.huggingface,
      },
    }

    if ((merged.type === 'chat' || merged.type === 'autocomplete') && merged.interfaceType === 'openai') {
      merged.interfaceType = 'openaiCompatible'
      merged.openaiCompatible = {
        model: merged.openai?.model || '',
        baseURL: merged.openai?.baseURL || '',
        apiKey: merged.openai?.apiKey || '',
      }
    }

    if (
      (merged.type === 'chat' || merged.type === 'autocomplete') &&
      merged.interfaceType &&
      merged.interfaceType !== 'openaiCompatible' &&
      merged.interfaceType !== 'anthropic'
    ) {
      merged.status = 'disabled'
      merged.legacyUnsupported = true
    }

    if (
      merged.type === 'embedding' &&
      merged.interfaceType &&
      merged.interfaceType !== 'ollama'
    ) {
      merged.status = 'disabled'
      merged.legacyUnsupported = true
    }

    return merged
  }

  function isSelectableProfile(profile, type) {
    if (!profile || profile.type !== type || profile.status !== 'enabled' || profile.legacyUnsupported) {
      return false
    }

    if (type === 'embedding') {
      return profile.interfaceType === 'ollama'
    }

    if (type === 'chat' || type === 'autocomplete') {
      return profile.interfaceType === 'openaiCompatible' || profile.interfaceType === 'anthropic'
    }

    return true
  }

  function findSelectableProfile(id, type) {
    return aiProfiles.value.find(profile => profile.id === id && isSelectableProfile(profile, type)) || null
  }

  function getFirstSelectableProfile(type) {
    return aiProfiles.value.find(profile => isSelectableProfile(profile, type)) || null
  }

  function sanitizeCurrentProfileIds() {
    let changed = false

    const currentProfiles = [
      { idRef: currentChatProfileId, type: 'chat' },
      { idRef: currentEmbeddingProfileId, type: 'embedding' },
      { idRef: currentAutocompleteProfileId, type: 'autocomplete' },
      { idRef: currentRankerProfileId, type: 'ranker' },
    ]

    for (const { idRef, type } of currentProfiles) {
      if (!findSelectableProfile(idRef.value, type)) {
        const fallbackProfile = getFirstSelectableProfile(type)
        const fallbackId = fallbackProfile?.id || null

        if (idRef.value !== fallbackId) {
          idRef.value = fallbackId
          changed = true
        }
      }
    }

    return changed
  }

  function loadProfiles() {
    const storedProfiles = localStorage.getItem('aiProfiles')
    if (storedProfiles) {
      aiProfiles.value = JSON.parse(storedProfiles).map(profile => normalizeProfile(profile))
    }
    const hadLegacyNullProfileId = [
      'currentChatProfileId',
      'currentEmbeddingProfileId',
      'currentRankerProfileId',
      'currentAutocompleteProfileId',
    ].some(storageKey => localStorage.getItem(storageKey) === 'null')

    currentChatProfileId.value = getStoredProfileId('currentChatProfileId')
    currentEmbeddingProfileId.value = getStoredProfileId('currentEmbeddingProfileId')
    currentRankerProfileId.value = getStoredProfileId('currentRankerProfileId')
    currentAutocompleteProfileId.value = getStoredProfileId('currentAutocompleteProfileId')

    if (sanitizeCurrentProfileIds() || hadLegacyNullProfileId) {
      saveProfiles()
    }
  }

  function getStoredProfileId(storageKey) {
    const value = localStorage.getItem(storageKey)
    return value && value !== 'null' ? value : null
  }

  function saveProfileId(storageKey, id) {
    if (id) {
      localStorage.setItem(storageKey, id)
    } else {
      localStorage.removeItem(storageKey)
    }
  }

  function saveProfiles() {
    const profilesToSave = aiProfiles.value.map(profile => ({
      ...profile,
      apiKey: profile.apiKey ? encryptApiKey(profile.apiKey) : ''
    }))
    localStorage.setItem('aiProfiles', JSON.stringify(profilesToSave))
    saveProfileId('currentChatProfileId', currentChatProfileId.value)
    saveProfileId('currentEmbeddingProfileId', currentEmbeddingProfileId.value)
    saveProfileId('currentRankerProfileId', currentRankerProfileId.value)
    saveProfileId('currentAutocompleteProfileId', currentAutocompleteProfileId.value)
  }

  function addProfile(profile) {
    console.log("新增AI配置", profile)
    const id = `${profile.provider}_${profile.model}_${Date.now()}`
    const newProfile = normalizeProfile({
      ...profileTemplate,
      ...profile,
      id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    })
    aiProfiles.value.push(newProfile)
    saveProfiles()
    return id
  }

  function updateProfile(id, updates) {
    const index = aiProfiles.value.findIndex(p => p.id === id)
    if (index !== -1) {
      aiProfiles.value[index] = normalizeProfile({
        ...aiProfiles.value[index],
        ...updates,
        updatedAt: new Date().toISOString()
      })
      sanitizeCurrentProfileIds()
      saveProfiles()
      return true
    }
    return false
  }

  function deleteProfile(id) {
    aiProfiles.value = aiProfiles.value.filter(p => p.id !== id)
    sanitizeCurrentProfileIds()
    saveProfiles()
  }

  function setCurrentChatProfile(id) {
    const profile = findSelectableProfile(id, 'chat')
    if (profile) {
      currentChatProfileId.value = id
      saveProfiles()
    } else {
      console.warn('Attempted to set a disabled or non-existent profile as current')
    }
  }

  // 将 getCurrentProfile 修改为计算属性
  const currentChatProfile = computed(() => {
    return findSelectableProfile(currentChatProfileId.value, 'chat')
  })

  // 将 getProfileByProviderAndModel 修改为计算属性
  const getProfileByProviderAndModel = computed(() => {
    return (provider, model) => aiProfiles.value.find(p => p.provider === provider && p.model === model) || null
  })

  // Add this computed property
  const enabledProfiles = computed(() => {
    return aiProfiles.value.filter(profile => profile.status === 'enabled')
  })


  // Add new computed properties
  const currentEmbeddingProfile = computed(() => {
    return findSelectableProfile(currentEmbeddingProfileId.value, 'embedding')
  })

  const currentRankerProfile = computed(() => {
    return findSelectableProfile(currentRankerProfileId.value, 'ranker')
  })

  // Add new functions to set current embedding and ranker profiles
  function setCurrentEmbeddingProfile(id) {
    const profile = findSelectableProfile(id, 'embedding')
    if (profile) {
      currentEmbeddingProfileId.value = id
      saveProfiles()
    } else {
      console.warn('Attempted to set a disabled or non-existent embedding profile as current')
    }
  }

  function setCurrentRankerProfile(id) {
    const profile = findSelectableProfile(id, 'ranker')
    if (profile) {
      currentRankerProfileId.value = id
      saveProfiles()
    } else {
      console.warn('Attempted to set a disabled or non-existent ranker profile as current')
    }
  }

  // Add new computed property
  const currentAutocompleteProfile = computed(() => {
    return findSelectableProfile(currentAutocompleteProfileId.value, 'autocomplete')
  })

  // Add new function
  function setCurrentAutocompleteProfile(id) {
    const profile = findSelectableProfile(id, 'autocomplete')
    if (profile) {
      currentAutocompleteProfileId.value = id
      saveProfiles()
    } else {
      console.warn('Attempted to set a disabled or non-existent autocomplete profile as current')
    }
  }

  // 初始加载配置
  loadProfiles()

  // Add new state for model download status
  const modelDownloadStatus = ref(new Map())

  // Add function to update download status
  function updateModelDownloadStatus(modelId, status) {
    modelDownloadStatus.value.set(modelId, status)
  }

  return {
    profileTemplate,
    loadProfiles,
    aiProfiles,
    addProfile,
    saveProfiles,
    deleteProfile,
    updateProfile,


    currentChatProfileId,
    currentAutocompleteProfileId,
    currentEmbeddingProfileId,
    currentRankerProfileId,

    setCurrentChatProfile,
    setCurrentAutocompleteProfile,
    setCurrentEmbeddingProfile,
    setCurrentRankerProfile,

    currentChatProfile,
    currentAutocompleteProfile,
    currentEmbeddingProfile,
    currentRankerProfile,
    
    
    getProfileByProviderAndModel,
    enabledProfiles,
    modelDownloadStatus,
    updateModelDownloadStatus,
  }
})


