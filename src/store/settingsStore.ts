import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export type AiProfileType = 'chat' | 'embedding' | 'ranker' | 'autocomplete' | (string & {})
export type AiProfileStatus = 'enabled' | 'disabled' | (string & {})

interface ModelOptions {
  max_tokens: number
  temperature: number
  top_p: number
  n: number
  frequency_penalty: number
  presence_penalty: number
  response_format: { type: string }
  stop: string[]
  stream: boolean
}

interface ModelEndpoint {
  model: string
  baseURL: string
  apiKey: string
}

interface AzureOpenAiEndpoint {
  endpoint: string
  apiKey: string
  apiVersion: string
  deployment: string
}

interface TransformersEndpoint {
  model: string
  dtype: string
}

export interface AiProfile {
  id: string
  createdAt: string
  updatedAt: string
  status: AiProfileStatus
  type: AiProfileType
  interfaceType: string
  provider: string
  model?: string
  apiKey?: string
  legacyUnsupported?: boolean
  modelOptions: ModelOptions
  openai: ModelEndpoint
  openaiCompatible: ModelEndpoint
  anthropic: ModelEndpoint
  azureOpenai: AzureOpenAiEndpoint
  transformers: TransformersEndpoint
  ollama?: { model?: string }
}

export type AiProfileInput = Partial<Omit<AiProfile,
  'modelOptions' | 'openai' | 'openaiCompatible' | 'anthropic' | 'azureOpenai' | 'transformers'>> & {
  modelOptions?: Partial<ModelOptions>
  openai?: Partial<ModelEndpoint>
  openaiCompatible?: Partial<ModelEndpoint>
  anthropic?: Partial<ModelEndpoint>
  azureOpenai?: Partial<AzureOpenAiEndpoint>
  transformers?: Partial<TransformersEndpoint>
  ollama?: { model?: string }
}

type ProfileIdStorageKey =
  | 'currentChatProfileId'
  | 'currentEmbeddingProfileId'
  | 'currentRankerProfileId'
  | 'currentAutocompleteProfileId'

export const useSettingsStore = defineStore('settings', () => {
  const aiProfiles = ref<AiProfile[]>([])
  const currentChatProfileId = ref<string | null>(null)
  const currentEmbeddingProfileId = ref<string | null>(null)
  const currentRankerProfileId = ref<string | null>(null)
  const currentAutocompleteProfileId = ref<string | null>(null)

  // 定义配置文件模板
  const profileTemplate: AiProfile = {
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
    transformers: {
      model: 'bge-m3',
      dtype: 'q8',
    },

  }

  function normalizeProfile(profile: AiProfileInput): AiProfile {
    const merged: AiProfile = {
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
      transformers: {
        ...profileTemplate.transformers,
        ...profile.transformers,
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

    // 旧 ollama embedding profile 自动迁移到 transformers
    if (merged.type === 'embedding' && merged.interfaceType === 'ollama') {
      merged.interfaceType = 'transformers'
      merged.transformers = {
        model: profile.ollama?.model || 'bge-m3',
        dtype: 'q8',
      }
    }

    if (
      merged.type === 'embedding' &&
      merged.interfaceType &&
      merged.interfaceType !== 'transformers'
    ) {
      merged.status = 'disabled'
      merged.legacyUnsupported = true
    }

    return merged
  }

  function isSelectableProfile(profile: AiProfile | null | undefined, type: AiProfileType): boolean {
    if (!profile || profile.type !== type || profile.status !== 'enabled' || profile.legacyUnsupported) {
      return false
    }

    if (type === 'embedding') {
      return profile.interfaceType === 'transformers'
    }

    if (type === 'chat' || type === 'autocomplete') {
      return profile.interfaceType === 'openaiCompatible' || profile.interfaceType === 'anthropic'
    }

    return true
  }

  function findSelectableProfile(id: string | null, type: AiProfileType): AiProfile | null {
    return aiProfiles.value.find(profile => profile.id === id && isSelectableProfile(profile, type)) || null
  }

  function getFirstSelectableProfile(type: AiProfileType): AiProfile | null {
    return aiProfiles.value.find(profile => isSelectableProfile(profile, type)) || null
  }

  function sanitizeCurrentProfileIds() {
    let changed = false

    const currentProfiles: Array<{ idRef: typeof currentChatProfileId; type: AiProfileType }> = [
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
      aiProfiles.value = JSON.parse(storedProfiles).map((profile: AiProfileInput) => normalizeProfile(profile))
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
    void migrateLegacySecrets()
  }

  function getStoredProfileId(storageKey: ProfileIdStorageKey): string | null {
    const value = localStorage.getItem(storageKey)
    return value && value !== 'null' ? value : null
  }

  function saveProfileId(storageKey: ProfileIdStorageKey, id: string | null) {
    if (id) {
      localStorage.setItem(storageKey, id)
    } else {
      localStorage.removeItem(storageKey)
    }
  }

  function saveProfiles() {
    const profilesToSave = aiProfiles.value.map(profile => ({
      ...profile,
      apiKey: '',
      openai: { ...profile.openai, apiKey: '' },
      openaiCompatible: { ...profile.openaiCompatible, apiKey: '' },
      anthropic: { ...profile.anthropic, apiKey: '' },
      azureOpenai: { ...profile.azureOpenai, apiKey: '' },
    }))
    localStorage.setItem('aiProfiles', JSON.stringify(profilesToSave))
    saveProfileId('currentChatProfileId', currentChatProfileId.value)
    saveProfileId('currentEmbeddingProfileId', currentEmbeddingProfileId.value)
    saveProfileId('currentRankerProfileId', currentRankerProfileId.value)
    saveProfileId('currentAutocompleteProfileId', currentAutocompleteProfileId.value)
  }

  function addProfile(profile: AiProfileInput): string {
    const id = profile.id || `${profile.provider}_${profile.model}_${Date.now()}`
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

  function updateProfile(id: string, updates: AiProfileInput): boolean {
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

  function deleteProfile(id: string) {
    aiProfiles.value = aiProfiles.value.filter(p => p.id !== id)
    void window.electronAPI?.aiSecrets.delete(id).catch(() => undefined)
    sanitizeCurrentProfileIds()
    saveProfiles()
  }

  async function migrateLegacySecrets(): Promise<void> {
    if (typeof window === 'undefined' || !window.electronAPI?.aiSecrets) return
    let migrated = false
    for (const profile of aiProfiles.value) {
      const apiKey = profile.openaiCompatible.apiKey || profile.anthropic.apiKey || profile.openai.apiKey || profile.azureOpenai.apiKey
      if (!apiKey) continue
      await window.electronAPI.aiSecrets.set(profile.id, apiKey)
      profile.apiKey = ''
      profile.openai.apiKey = ''
      profile.openaiCompatible.apiKey = ''
      profile.anthropic.apiKey = ''
      profile.azureOpenai.apiKey = ''
      migrated = true
    }
    if (migrated) saveProfiles()
  }

  function setCurrentChatProfile(id: string | null) {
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
    return (provider: string, model: string) => aiProfiles.value.find(p => p.provider === provider && p.model === model) || null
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
  function setCurrentEmbeddingProfile(id: string | null) {
    const profile = findSelectableProfile(id, 'embedding')
    if (profile) {
      currentEmbeddingProfileId.value = id
      saveProfiles()
    } else {
      console.warn('Attempted to set a disabled or non-existent embedding profile as current')
    }
  }

  function setCurrentRankerProfile(id: string | null) {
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
  function setCurrentAutocompleteProfile(id: string | null) {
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
  const modelDownloadStatus = ref(new Map<string, unknown>())

  // Add function to update download status
  function updateModelDownloadStatus(modelId: string, status: unknown) {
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
