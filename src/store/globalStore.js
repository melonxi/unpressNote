import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useSettingsStore } from './settingsStore'

export const useGlobalStore = defineStore('global', () => {
  const settingsStore = useSettingsStore()
  const isVectorStoreInitialized = ref(false)
  const cursorPositions = ref({})

  const currentEmbeddingProfile = computed(() => settingsStore.currentEmbeddingProfile)

  async function initializeVectorStores() {
    if (!isVectorStoreInitialized.value) {
      try {
        let serializableConfig = null;
        
        if (currentEmbeddingProfile.value?.interfaceType) {
          serializableConfig = {
            interfaceType: currentEmbeddingProfile.value.interfaceType,
            apiKey: currentEmbeddingProfile.value.apiKey,
            useMmap: currentEmbeddingProfile.value.useMmap,
            numThread: currentEmbeddingProfile.value.numThread,
            numGpu: currentEmbeddingProfile.value.numGpu,
          };

          if (currentEmbeddingProfile.value.interfaceType === 'ollama') {
            serializableConfig.model = currentEmbeddingProfile.value.ollama.model;
            serializableConfig.baseUrl = currentEmbeddingProfile.value.ollama.baseUrl;
          } else if (currentEmbeddingProfile.value.interfaceType === 'openai') {
            serializableConfig.model = currentEmbeddingProfile.value.model;
            serializableConfig.baseUrl = currentEmbeddingProfile.value.baseUrl;
          } else if (currentEmbeddingProfile.value.interfaceType === 'huggingface') {
            serializableConfig.model = currentEmbeddingProfile.value.huggingface.model;
          }
        }
        //await window.electronAPI.initializeVectorStores(serializableConfig);
        await window.electronAPI.initializeVectorStores(null);
        isVectorStoreInitialized.value = true;
      } catch (error) {
        console.error('Vector store initialization failed:', error);
        throw new Error(`Failed to initialize vector stores: ${error.message}`);
      }
    }
  }

  function saveCursorPosition(noteId, position) {
    cursorPositions.value[noteId] = position
  }

  function getCursorPosition(noteId) {
    return cursorPositions.value[noteId] || null
  }

  function removeCursorPosition(noteId) {
    delete cursorPositions.value[noteId]
  }

  return {
    isVectorStoreInitialized,
    initializeVectorStores,
    cursorPositions,
    saveCursorPosition,
    getCursorPosition,
    removeCursorPosition
  }
})
