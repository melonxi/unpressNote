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
        class="note-content"
        @update:content="updateContent"
        :editable="true"
        :autofocus="'end'"
        placeholder="Start writing your note..."
        @insert-table="handleInsertTable"
        @add-column-before="handleAddColumnBefore"
      />
    </div>
  </div>
  <div v-else class="welcome-page">
    <h1>Welcome to Your Note App</h1>
    <p>Click the "+" button to create a new note or select an existing note from the sidebar.</p>
  </div>
</template>

<script setup>
import { ref, watch, computed, onMounted } from 'vue'
import { useNoteStore } from '@/store'
import { useRoute, useRouter } from 'vue-router'
import { debounce } from 'lodash'
import EditorCore from '@/components/EditorCore/EditorCore.vue'

const noteStore = useNoteStore()
const route = useRoute()
const router = useRouter()

// Compute the current note based on the store's state
const currentNote = computed(() => {
  console.log('Computing currentNote, openNotes:', noteStore.openNotes, 'currentNoteId:', noteStore.currentNoteId)
  if (noteStore.openNotes.length === 0) {
    return null
  }
  return noteStore.openNotes.find(note => note.id === parseInt(noteStore.currentNoteId))
})

const noteTitle = ref('')
const noteContent = ref({ type: 'doc', content: [{ type: 'paragraph' }] })

// Debounced function to save note changes
const saveNote = debounce((field) => {
  console.log('Saving note, field:', field)
  if (currentNote.value) {
    const updatedData = field === 'title' ? noteTitle.value : noteContent.value
    noteStore.updateNoteInEditor(currentNote.value.id, field, updatedData)
  }
}, 300)

// Update content and trigger save
const updateContent = (newContent) => {
  noteContent.value = newContent
  saveNote('content')
}

// Load note data into the editor
const loadNote = (note) => {
  console.log('Loading note:', note)
  if (note) {
    noteTitle.value = note.title
    noteContent.value = typeof note.content === 'string' ? JSON.parse(note.content) : note.content
    console.log('Set note title:', noteTitle.value)
    console.log('Set note content:', noteContent.value)
  } else {
    noteTitle.value = ''
    noteContent.value = { type: 'doc', content: [{ type: 'paragraph' }] }
    console.log('Cleared note title and content')
  }
}

// Watch for changes in the current note
watch(currentNote, (newNote) => {
  console.log('MainAreaNoteEditor: currentNote changed:', newNote)
  loadNote(newNote)
}, { immediate: true })

// Watch for changes in the route params
watch(() => route.params.id, (newId) => {
  console.log('Route params id changed:', newId)
  if (newId) {
    noteStore.setCurrentNote(newId)
  } else {
    noteStore.setCurrentNote(null)
  }
})

// Watch for changes in the open notes
watch(() => noteStore.openNotes, (newOpenNotes) => {
  console.log('openNotes changed:', newOpenNotes)
  if (newOpenNotes.length === 0) {
    noteStore.setCurrentNote(null)
    router.push('/')
  } else if (!currentNote.value && newOpenNotes.length > 0) {
    noteStore.setCurrentNote(newOpenNotes[0].id.toString())
    router.push(`/note/${newOpenNotes[0].id}`)
  }
}, { deep: true })

const editorCore = ref(null)

const handleInsertTable = () => {
  console.log('MainAreaNoteEditor: handleInsertTable called');
  editorCore.value?.insertTable();
};

const handleAddColumnBefore = () => {
  console.log('MainAreaNoteEditor: handleAddColumnBefore called');
  editorCore.value?.addColumnBefore();
};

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
  padding: 10px 0;
  margin-bottom: 10px;
  background-color: transparent;
  font-family: var(--font-family);
}

.note-content-wrapper {
  flex-grow: 1;
  overflow: hidden;
  border: 1px solid #ccc;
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
  padding: 12px;
  overflow-y: auto;
}
</style>