import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useSettingsStore } from './settingsStore'

export const useGlobalStore = defineStore('global', () => {
  const settingsStore = useSettingsStore()
  const isVectorStoreInitialized = ref(false)

  const currentEmbeddingProfile = computed(() => settingsStore.currentEmbeddingProfile)

  async function initializeVectorStores() {
    if (!isVectorStoreInitialized.value) {
      console.log('Vector stores not initialized, starting initialization');
      try {
        console.log('Current embedding configuration:', currentEmbeddingProfile.value);
        const serializableConfig = {
          interfaceType: currentEmbeddingProfile.value.interfaceType,
          apiKey: currentEmbeddingProfile.value.apiKey,
          useMmap: currentEmbeddingProfile.value.useMmap,
          numThread: currentEmbeddingProfile.value.numThread,
          numGpu: currentEmbeddingProfile.value.numGpu,
        };

        // Set model and baseUrl based on interfaceType
        if (currentEmbeddingProfile.value.interfaceType === 'ollama') {
          serializableConfig.model = currentEmbeddingProfile.value.ollama.model;
          serializableConfig.baseUrl = currentEmbeddingProfile.value.ollama.baseUrl;
        } else {
          serializableConfig.model = currentEmbeddingProfile.value.model;
          serializableConfig.baseUrl = currentEmbeddingProfile.value.baseUrl;
        }

        console.log('Parameters being passed to the main process:', serializableConfig);
        await window.electronAPI.initializeVectorStores(serializableConfig);
        isVectorStoreInitialized.value = true;
        console.log('Initialization signal:', isVectorStoreInitialized.value, "Initialization complete");
      } catch (error) {
        console.error('Vector store initialization failed:', error);
        throw new Error(`Failed to initialize vector stores: ${error.message}`);
      }
    }
  }

  return {
    isVectorStoreInitialized,
    initializeVectorStores
  }
})

