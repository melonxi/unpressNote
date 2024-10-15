<template>
  <div class="note-editor" v-if="currentNote && noteStore.openNotes.length > 0">
    <input
      v-model="noteTitle"
      class="note-title"
      placeholder="Enter note title"
      @input="saveNote('title')"
    />
    <div class="note-content-wrapper">
      <editor-core
        ref="editorCore"
        :content="noteContent"
        :noteId="currentNote.id"
        class="note-content"
        @update:content="updateContent"
        :autofocus="determineAutofocus"
      />
    </div>
  </div>
  <div v-else class="welcome-page">
    <h1>Welcome to Your Note App</h1>
    <p>Click the "+" button to create a new note or select an existing note from the sidebar.</p>
  </div>
</template>

<script setup>
import { ref, watch, computed, onMounted, nextTick } from 'vue'
import { useNoteStore } from '@/store'
import { useRoute, useRouter } from 'vue-router'
import { debounce } from 'lodash'
import EditorCore from '@/components/EditorCore/EditorCore.vue'

const noteStore = useNoteStore()
const route = useRoute()
const router = useRouter()

// Compute the current note based on the store's state
const currentNote = computed(() => {
  //console.log('Computing currentNote, openNotes:', noteStore.openNotes, 'currentNoteId:', noteStore.currentNoteId)
  if (noteStore.openNotes.length === 0) {
    return null
  }
  return noteStore.openNotes.find(note => note.id === noteStore.currentNoteId)
})

const noteTitle = ref('')
const noteContent = ref();

// Debounced function to save note changes
const saveNote = debounce((field) => {
  if (currentNote.value) {
    const updatedData = field === 'title' ? noteTitle.value : noteContent.value
    noteStore.updateNoteInEditor(currentNote.value.id, field, updatedData)
  } else {
    console.warn('saveNote called but currentNote is null')
  }
}, 300)

// Update content and trigger save
const updateContent = (newContent) => {
  noteContent.value = newContent
  saveNote('content')
}

// Load note data into the editor
const loadNote = (note) => {
  //console.log('Loading note:', note)
  if (note) {
    noteTitle.value = note.title
    try {
      const parsedContent = typeof note.content === 'string' ? JSON.parse(note.content) : note.content
      noteContent.value = validateContent(parsedContent)
    } catch (error) {
      console.error('Error parsing note content:', error)
      noteContent.value = createEmptyContent()
    }
  } else {
    noteTitle.value = ''
    noteContent.value = createEmptyContent()
  }
}

const createEmptyContent = () => ({
  type: 'doc',
  content: []
})

const validateContent = (content) => {
  if (content && content.type === 'doc' && Array.isArray(content.content)) {
    return content
  }
  return createEmptyContent()
}

// Watch for changes in the current note
watch(currentNote, (newNote) => {
  loadNote(newNote)
}, { immediate: true })

// Watch for changes in the route params
watch(() => route.params.id, (newId) => {
  //console.log('Route params id changed:', newId)
  if (newId) {
    noteStore.setCurrentNote(newId)
  } else {
    noteStore.setCurrentNote(null)
  }
})

// Watch for changes in the open notes
watch(() => noteStore.openNotes, (newOpenNotes) => {
  if (newOpenNotes.length === 0) {
    noteStore.setCurrentNote(null)
    router.push('/')
  } else if (!currentNote.value && newOpenNotes.length > 0) {
    noteStore.setCurrentNote(newOpenNotes[0].id)
    router.push(`/note/${newOpenNotes[0].id}`)
  }
}, { deep: true })

const editorCore = ref(null)

// Remove table-related handler functions

const determineAutofocus = computed(() => {
  if (!noteContent.value || !noteContent.value.content || noteContent.value.content.length === 0) {
    return 'start'; // Focus at the start for new or empty notes
  }
  return 'end'; // Focus at the end for existing notes with content
});

// Remove the setEditorFocus function and its usage

// Remove the watch for currentNote that was calling setEditorFocus

// Remove the defineExpose for setEditorFocus

// Modify the closeNote function
function closeNote(noteId) {
  noteStore.closeNote(noteId)
  noteStore.removeCursorPosition(noteId)
}
</script>

<style scoped>
.note-editor {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.note-title {
  font-size: var(--font-size-xxlarge);
  font-weight: bold;
  border: none;
  outline: none;

  background-color: transparent;
  font-family: var(--font-family);
  padding-left: 32px;
  padding-right: 32px;
  padding-top: 32px;
  padding-bottom: 32px;
}

.note-content-wrapper {
  flex-grow: 1;
  overflow: hidden;
}

.note-content {
  height: 100%;
  font-size: var(--font-size-small);
  line-height: 1.5;
  font-family: var(--font-family);
}

.welcome-page {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  height: 100%;
  text-align: center;
  color: var(--secondary-text-color);
}

.welcome-page h1 {
  font-size: 24px;
  margin-bottom: 20px;
}

.welcome-page p {
  font-size: 16px;
}

:deep(.ProseMirror) {
  overflow-y: auto;
}
</style>
