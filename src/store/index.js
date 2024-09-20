import { defineStore } from 'pinia'
import { openDB } from 'idb'
import { ref } from 'vue'

const DB_NAME = 'NotesDB'
const DB_VERSION = 1

async function getDB() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      db.createObjectStore('notes', { keyPath: 'id', autoIncrement: true })
      db.createObjectStore('tags', { keyPath: 'id', autoIncrement: true })
    },
  })
}

function sanitizeNote(note) {
  return {
    id: note.id,
    title: note.title || '',
    content: note.content || '',
    created_at: note.created_at || new Date().toISOString(),
    updated_at: note.updated_at || new Date().toISOString(),
    parent_id: note.parent_id || null,
    // Add any other properties that should be saved
  }
}

export const useNoteStore = defineStore('notes', () => {
  const notes = ref([])
  const tags = ref([])
  const openNotes = ref([])

  async function fetchNotes() {
    const db = await getDB()
    notes.value = await db.getAll('notes')
    console.log('Fetched notes:', notes.value)
  }

  async function fetchTags() {
    const db = await getDB()
    tags.value = await db.getAll('tags')
    console.log('Fetched tags:', tags.value)
  }

  async function addNote(note, parentId = null) {
    const db = await getDB()
    const sanitizedNote = sanitizeNote({ ...note, parent_id: parentId })
    delete sanitizedNote.id // Remove id to let IndexedDB auto-increment
    const id = await db.add('notes', sanitizedNote)
    sanitizedNote.id = id
    notes.value.push(sanitizedNote)
    console.log('Added note:', sanitizedNote)
    return sanitizedNote
  }

  async function updateNote(note) {
    const db = await getDB()
    const sanitizedNote = sanitizeNote(note)
    await db.put('notes', sanitizedNote)
    
    const index = notes.value.findIndex(n => n.id === sanitizedNote.id)
    if (index !== -1) {
      notes.value[index] = sanitizedNote
    }
    const openIndex = openNotes.value.findIndex(n => n.id === sanitizedNote.id)
    if (openIndex !== -1) {
      openNotes.value[openIndex] = sanitizedNote
    }
    
    console.log('Updated note:', sanitizedNote)
  }

  async function deleteNote(noteId) {
    const db = await getDB()
    await db.delete('notes', noteId)
    notes.value = notes.value.filter(n => n.id !== noteId)
    openNotes.value = openNotes.value.filter(n => n.id !== noteId)
    console.log('Deleted note with ID:', noteId)
    console.log('Current openNotes:', openNotes.value)
  }

  function openNote(note) {
    if (!openNotes.value.some(n => n.id === note.id)) {
      openNotes.value.push(sanitizeNote(note))
      console.log('Opened note:', note)
      console.log('Current openNotes:', openNotes.value)
    }
  }

  async function closeNote(noteId) {
    const noteToClose = openNotes.value.find(n => n.id === noteId)
    if (noteToClose) {
      await updateNote(noteToClose)
    }
    openNotes.value = openNotes.value.filter(n => n.id !== noteId)
    console.log('Closed note with ID:', noteId)
    console.log('Current openNotes:', openNotes.value)
  }

  async function getNoteById(id) {
    const db = await getDB()
    return await db.get('notes', id)
  }

  function buildNoteTree(notes) {
    const noteMap = new Map(notes.map(note => [note.id, { ...note, children: [] }]));
    const rootNotes = [];

    for (const note of noteMap.values()) {
      if (note.parent_id === null) {
        rootNotes.push(note);
      } else {
        const parent = noteMap.get(note.parent_id);
        if (parent) {
          parent.children.push(note);
        }
      }
    }

    return rootNotes;
  }

  return {
    notes,
    tags,
    openNotes,
    fetchNotes,
    fetchTags,
    addNote,
    updateNote,
    deleteNote,
    openNote,
    closeNote,
    getNoteById,
    buildNoteTree,
  }
})