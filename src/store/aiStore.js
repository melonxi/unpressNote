import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useAIStore = defineStore('ai', () => {
  const aiSettings = ref({})
  const aiHistory = ref([])

  function updateAISetting(key, value) {
    aiSettings.value[key] = value
  }

  function addToAIHistory(interaction) {
    aiHistory.value.push(interaction)
  }

  function clearAIHistory() {
    aiHistory.value = []
  }

  return {
    aiSettings,
    aiHistory,
    updateAISetting,
    addToAIHistory,
    clearAIHistory,
  }
})
