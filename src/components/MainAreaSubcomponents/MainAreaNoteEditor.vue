<template>
  <div class="note-editor" v-if="currentNote">
    <input
      v-model="noteTitle"
      class="note-title"
      placeholder="Enter note title"
      @input="updateNoteTitle"
    />
    <textarea
      v-model="noteContent"
      class="note-content"
      placeholder="Start writing your note..."
      @input="saveNote"
    ></textarea>
  </div>
  <div v-else class="welcome-page">
    <h1>Welcome to Your Note App</h1>
    <p>Click the "+" button to create a new note or select an existing note from the sidebar.</p>
  </div>
</template>

<script setup>
import { ref, onMounted, watch, inject } from 'vue';
import { useNoteStore } from '../../store';
import { useRoute, useRouter } from 'vue-router';

const currentNote = ref(null);
const noteTitle = ref('');
const noteContent = ref('');

const noteStore = useNoteStore();
const route = useRoute();
const router = useRouter();

const noteHeaderHeight = inject('noteHeaderHeight');
const noteFooterHeight = inject('noteFooterHeight');

const updateNoteTitle = () => {
  if (currentNote.value) {
    currentNote.value.title = noteTitle.value;
    noteStore.updateNote(currentNote.value);
  }
};

const saveNote = () => {
  if (currentNote.value) {
    currentNote.value.content = noteContent.value;
    currentNote.value.updated_at = new Date().toISOString();
    noteStore.updateNote(currentNote.value);
  }
};

const loadNote = async (noteId) => {
  try {
    if (noteId) {
      currentNote.value = await noteStore.getNoteById(parseInt(noteId));
      if (currentNote.value) {
        noteTitle.value = currentNote.value.title;
        noteContent.value = currentNote.value.content;
      } else {
        router.push('/');
      }
    } else {
      currentNote.value = null;
      noteTitle.value = '';
      noteContent.value = '';
    }
  } catch (error) {
    console.error('Error fetching note:', error);
  }
};

watch(
  () => route.params.id,
  async (newId) => {
    await loadNote(newId);
  },
  { immediate: true }
);

onMounted(async () => {
  if (route.params.id) {
    await loadNote(route.params.id);
  } else {
    currentNote.value = null;
  }
});
</script>

<style scoped>
.note-editor {
  display: flex;
  flex-direction: column;
  height: calc(100vh - v-bind(noteHeaderHeight) - v-bind(noteFooterHeight));
  overflow: hidden;
}

.note-title {
  font-size: 24px;
  font-weight: bold;
  border: none;
  outline: none;
  padding: 10px 0;
  margin-bottom: 10px;
  background-color: transparent;
}

.note-content {
  flex-grow: 1;
  resize: none;
  border: none;
  outline: none;
  font-size: 16px;
  line-height: 1.5;
  padding: 12px 0;
  background-color: transparent;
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
</style>