<template>
  <div class="note-editor" v-if="currentNote && noteStore.openNotes.length > 0">
    <input
      v-model="noteTitle"
      class="note-title"
      placeholder="Enter note title"
      @input="saveNote('title')"
    />
    <editor-core
      v-model:content="noteContent"
      class="note-content"
      @update:content="saveNote('content')"
    />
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
import { debounce } from 'lodash';
import EditorCore from '@/components/EditorCore/EditorCore.vue';

const noteStore = useNoteStore();
const route = useRoute();
const router = useRouter();

const currentNote = computed(() => {
  console.log('Computing currentNote, openNotes:', noteStore.openNotes, 'currentNoteId:', noteStore.currentNoteId);
  if (noteStore.openNotes.length === 0) {
    return null;
  }
  return noteStore.openNotes.find(note => note.id === parseInt(noteStore.currentNoteId));
});

const noteTitle = ref('');
const noteContent = ref('');

const saveNote = debounce((field) => {
  console.log('Saving note, field:', field);
  if (currentNote.value) {
    const updatedData = field === 'title' ? noteTitle.value : noteContent.value;
    noteStore.updateNoteInEditor(currentNote.value.id, field, updatedData);
  }
}, 300);

const loadNote = (note) => {
  console.log('Loading note:', note);
  if (note) {
    noteTitle.value = note.title;
    noteContent.value = note.content;
    console.log('Set note title:', noteTitle.value);
    console.log('Set note content:', noteContent.value);
  } else {
    noteTitle.value = '';
    noteContent.value = '';
    console.log('Cleared note title and content');
  }
};

watch(currentNote, (newNote) => {
  console.log('currentNote changed:', newNote);
  loadNote(newNote);
}, { immediate: true });

watch(() => route.params.id, (newId) => {
  console.log('Route params id changed:', newId);
  if (newId) {
    noteStore.setCurrentNote(newId);
  } else {
    noteStore.setCurrentNote(null);
  }
});

watch(() => noteStore.openNotes, (newOpenNotes) => {
  console.log('openNotes changed:', newOpenNotes);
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
  overflow-y: auto;
  font-size: var(--font-size-small);
  line-height: 1.5;
  padding: 12px 0;
  font-family: var(--font-family);
  border: 1px solid #ccc; /* 添加边框以便于调试 */
  min-height: 200px; /* 设置最小高度 */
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