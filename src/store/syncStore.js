import { defineStore } from 'pinia'
import axios from 'axios'
import { useNoteStore } from './index'

const API_BASE_URL = 'http://localhost:5000/api'

export const useSyncStore = defineStore('sync', {
  state: () => ({
    lastSyncTime: null,
  }),
  actions: {
    async syncWithBackend() {
      const noteStore = useNoteStore()
      const localNotes = noteStore.notes
      const localTags = noteStore.tags

      // Fetch data from backend
      const { notes: backendNotes, tags: backendTags } = await this.fetchFromBackend()

      // Sync notes
      for (const localNote of localNotes) {
        const backendNote = backendNotes.find(n => n.id === localNote.id)
        if (!backendNote) {
          await this.pushNoteToBackend(localNote)
        } else if (new Date(localNote.updated_at) > new Date(backendNote.updated_at)) {
          await this.updateNoteInBackend(localNote)
        }
      }

      for (const backendNote of backendNotes) {
        const localNote = localNotes.find(n => n.id === backendNote.id)
        if (!localNote) {
          await noteStore.addNote(backendNote)
        } else if (new Date(backendNote.updated_at) > new Date(localNote.updated_at)) {
          await noteStore.updateNote(backendNote)
        }
      }

      // Sync tags (similar logic to notes)
      // ...

      this.lastSyncTime = new Date().toISOString()
    },
    async fetchFromBackend() {
      const notesResponse = await axios.get(`${API_BASE_URL}/documents`)
      const tagsResponse = await axios.get(`${API_BASE_URL}/tags`)
      return {
        notes: notesResponse.data,
        tags: tagsResponse.data,
      }
    },
    async pushNoteToBackend(note) {
      await axios.post(`${API_BASE_URL}/documents`, note)
    },
    async updateNoteInBackend(note) {
      await axios.put(`${API_BASE_URL}/documents/${note.id}`, note)
    },
  },
})