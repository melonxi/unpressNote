<template>
  <div class="note-editor" v-if="currentNote && noteStore.openNotes.length > 0">
    <input
      v-model="noteTitle"
      class="note-title"
      placeholder="Enter note title"
      @input="saveNote('title')"
    />
    <textarea
      v-model="noteContent"
      class="note-content"
      placeholder="Start writing your note..."
      @input="saveNote('content')"
    ></textarea>
  </div>
  <div v-else class="welcome-page">
    <h1>Welcome to Your Note App</h1>
    <p>Click the "+" button to create a new note or select an existing note from the sidebar.</p>
  </div>
</template>

<script setup>
import { ref, watch, computed } from 'vue';
import { useNoteStore } from '@/store';
import { useRoute, useRouter } from 'vue-router';
import { debounce } from 'lodash'; // 确保已安装 lodash

const noteStore = useNoteStore();
const route = useRoute();
const router = useRouter();

const currentNote = computed(() => {
  if (noteStore.openNotes.length === 0) {
    return null;
  }
  return noteStore.openNotes.find(note => note.id === parseInt(noteStore.currentNoteId));
});

const noteTitle = ref('');
const noteContent = ref('');

const saveNote = debounce((field) => {
  if (currentNote.value) {
    const updatedData = field === 'title' ? noteTitle.value : noteContent.value;
    noteStore.updateNoteInEditor(currentNote.value.id, field, updatedData);
  }
}, 300);

const loadNote = (note) => {
  if (note) {
    noteTitle.value = note.title;
    noteContent.value = note.content;
  } else {
    noteTitle.value = '';
    noteContent.value = '';
  }
};

watch(currentNote, (newNote) => {
  loadNote(newNote);
}, { immediate: true });

watch(() => route.params.id, (newId) => {
  if (newId) {
    noteStore.setCurrentNote(newId);
  } else {
    noteStore.setCurrentNote(null);
  }
});

watch(() => noteStore.openNotes, (newOpenNotes) => {
  if (newOpenNotes.length === 0) {
    noteStore.setCurrentNote(null);
    router.push('/');
  } else if (!currentNote.value && newOpenNotes.length > 0) {
    noteStore.setCurrentNote(newOpenNotes[0].id.toString());
    router.push(`/note/${newOpenNotes[0].id}`);
  }
}, { deep: true });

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

.note-content {
  flex-grow: 1;
  resize: none;
  border: none;
  outline: none;
  font-size: var(--font-size-small);
  line-height: 1.5;
  padding: 12px 0;
  background-color: transparent;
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
</style>