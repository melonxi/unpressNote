import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref } from 'vue'

// Define settings database
const settingsDB = new Dexie('SettingsDB')
settingsDB.version(1).stores({
  settings: 'key'
})

export const useSettingsStore = defineStore('settings', () => {
  const generalSettings = ref({})
  const noteSettings = ref({})
  const aiSettings = ref({})

  async function fetchSettings() {
    try {
      const allSettings = await settingsDB.settings.toArray()
      allSettings.forEach(setting => {
        const [category, key] = setting.key.split('.')
        switch (category) {
          case 'general':
            generalSettings.value[key] = setting.value
            break
          case 'note':
            noteSettings.value[key] = setting.value
            break
          case 'ai':
            aiSettings.value[key] = setting.value
            break
        }
      })
      console.log('Retrieved settings:', { generalSettings: generalSettings.value, noteSettings: noteSettings.value, aiSettings: aiSettings.value })
    } catch (error) {
      console.error('Failed to fetch settings:', error)
      throw error
    }
  }

  async function updateSetting(category, key, value) {
    try {
      const fullKey = `${category}.${key}`
      await settingsDB.settings.put({ key: fullKey, value })
      switch (category) {
        case 'general':
          generalSettings.value[key] = value
          break
        case 'note':
          noteSettings.value[key] = value
          break
        case 'ai':
          aiSettings.value[key] = value
          break
      }
      console.log('Updated setting:', fullKey, value)
    } catch (error) {
      console.error('Failed to update setting:', error)
      throw error
    }
  }

  return {
    generalSettings,
    noteSettings,
    aiSettings,
    fetchSettings,
    updateSetting
  }
})
