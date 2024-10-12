import { defineStore } from 'pinia'
import Dexie from 'dexie'
import { ref } from 'vue'

const db = new Dexie('NoteOverviewDB')
db.version(1).stores({
  noteOverviews: '++id, noteId, summary'
})

export const useNoteOverviewStore = defineStore('noteOverview', () => {
  const noteOverviews = ref([])
  const currentNoteId = ref(null)

  async function fetchNoteOverviews() {
    try {
      noteOverviews.value = await db.noteOverviews.toArray()
      console.log('Retrieved note overviews:', noteOverviews.value)
    } catch (error) {
      console.error('Failed to fetch note overviews:', error)
      throw error
    }
  }

  async function addOrUpdateNoteOverview(noteId, summary) {
    try {
      const existingOverview = await db.noteOverviews.where({ noteId }).first()
      if (existingOverview) {
        await db.noteOverviews.update(existingOverview.id, { summary })
        const index = noteOverviews.value.findIndex(no => no.id === existingOverview.id)
        if (index !== -1) {
          noteOverviews.value[index] = { ...existingOverview, summary }
        }
        console.log('Updated note overview:', { noteId, summary })
      } else {
        const id = await db.noteOverviews.add({ noteId, summary })
        const newOverview = { id, noteId, summary }
        noteOverviews.value.push(newOverview)
        console.log('Added note overview:', newOverview)
      }
    } catch (error) {
      console.error('Failed to add or update note overview:', error)
      throw error
    }
  }

  async function getNoteOverview(noteId) {
    try {
      const overview = await db.noteOverviews.where({ noteId }).first()
      return overview
    } catch (error) {
      console.error('Failed to get note overview:', error)
      throw error
    }
  }

  async function deleteNoteOverview(noteId) {
    try {
      await db.noteOverviews.where({ noteId }).delete()
      noteOverviews.value = noteOverviews.value.filter(no => no.noteId !== noteId)
      console.log('Deleted note overview:', noteId)
    } catch (error) {
      console.error('Failed to delete note overview:', error)
      throw error
    }
  }

  function setCurrentNoteId(noteId) {
    currentNoteId.value = noteId
  }

  return {
    noteOverviews,
    fetchNoteOverviews,
    addOrUpdateNoteOverview,
    getNoteOverview,
    deleteNoteOverview,
    currentNoteId,
    setCurrentNoteId,
  }
})
