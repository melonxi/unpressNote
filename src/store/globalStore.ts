import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import { useSettingsStore } from './settingsStore'

type NoteId = string | number

export interface EditorViewState {
  showSearch: boolean
  showOutline: boolean
}

interface EmbeddingProfileLike {
  model?: unknown
  dtype?: unknown
  transformers?: {
    model?: unknown
    dtype?: unknown
  }
}

function asEmbeddingProfile(value: unknown): EmbeddingProfileLike | null {
  return value && typeof value === 'object' ? value as EmbeddingProfileLike : null
}

export const useGlobalStore = defineStore('global', () => {
  const settingsStore = useSettingsStore()
  const isVectorStoreInitialized = ref(false)
  const vectorStoreInitializationError = ref<string | null>(null)
  const cursorPositions = ref<Record<string, number>>({})
  const characterCount = ref(0)
  const wordCount = ref(0)
  const editorViewStates = ref<Record<string, EditorViewState>>({})

  const currentEmbeddingProfile = computed(() => settingsStore.currentEmbeddingProfile)

  const showBrowser = ref(false)
  const browserUrl = ref('https://www.bing.com')
  const isBrowserLoading = ref(false)

  async function initializeVectorStores(): Promise<void> {
    if (!isVectorStoreInitialized.value) {
      try {
        vectorStoreInitializationError.value = null
        const profile = asEmbeddingProfile(currentEmbeddingProfile.value)
        const serializableConfig = {
          interfaceType: 'transformers',
          model: profile?.transformers?.model || profile?.model || 'bge-m3',
          dtype: profile?.transformers?.dtype || profile?.dtype || 'q8',
        }

        await window.electronAPI.initializeVectorStores(serializableConfig)
        isVectorStoreInitialized.value = true
      } catch (error) {
        console.error('Vector store initialization failed:', error)
        const message = (error as { message: string }).message
        vectorStoreInitializationError.value = message
        throw new Error(`Failed to initialize vector stores: ${message}`)
      }
    }
  }

  function saveCursorPosition(noteId: NoteId, position: number): void {
    cursorPositions.value[noteId] = position
  }

  function getCursorPosition(noteId: NoteId): number | null {
    return cursorPositions.value[noteId] || null
  }

  function removeCursorPosition(noteId: NoteId): void {
    delete cursorPositions.value[noteId]
  }

  function updateCharacterCount(count: number): void {
    characterCount.value = count
  }

  function updateWordCount(count: number): void {
    wordCount.value = count
  }

  function saveEditorViewState(noteId: NoteId, state: EditorViewState): void {
    editorViewStates.value[noteId] = state
  }

  function getEditorViewState(noteId: NoteId): EditorViewState {
    return editorViewStates.value[noteId] || {
      showSearch: false,
      showOutline: false,
    }
  }

  function removeEditorViewState(noteId: NoteId): void {
    delete editorViewStates.value[noteId]
  }

  function toggleBrowser(): void {
    showBrowser.value = !showBrowser.value
  }

  function setBrowserUrl(url: string): void {
    browserUrl.value = url
    if (!showBrowser.value) {
      showBrowser.value = true
    }
  }

  function setBrowserLoading(status: boolean): void {
    isBrowserLoading.value = status
  }

  return {
    isVectorStoreInitialized,
    vectorStoreInitializationError,
    initializeVectorStores,
    cursorPositions,
    saveCursorPosition,
    getCursorPosition,
    removeCursorPosition,
    characterCount,
    wordCount,
    updateCharacterCount,
    updateWordCount,
    editorViewStates,
    saveEditorViewState,
    getEditorViewState,
    removeEditorViewState,
    showBrowser,
    browserUrl,
    toggleBrowser,
    setBrowserUrl,
    isBrowserLoading,
    setBrowserLoading,
  }
})
