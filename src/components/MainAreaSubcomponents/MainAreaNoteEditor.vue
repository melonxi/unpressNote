<template>
  <div class="note-editor" v-if="currentNote && noteStore.openNotes.length > 0">
    <input
      v-model="noteTitle"
      class="note-title"
      placeholder="Enter note title"
      @input="saveNote('title')"
    />
    <editor-content :editor="editor" class="note-content" />
  </div>
  <div v-else class="welcome-page">
    <h1>Welcome to Your Note App</h1>
    <p>Click the "+" button to create a new note or select an existing note from the sidebar.</p>
  </div>
</template>

<script setup>
import { ref, watch, computed, onMounted, onBeforeUnmount } from 'vue';
import { useNoteStore } from '@/store';
import { useRoute, useRouter } from 'vue-router';
import { debounce } from 'lodash';
import { Editor, EditorContent } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';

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
const editor = ref(null);

const saveNote = debounce((field) => {
  console.log('Saving note, field:', field);
  if (currentNote.value) {
    const updatedData = field === 'title' ? noteTitle.value : editor.value.getHTML();
    noteStore.updateNoteInEditor(currentNote.value.id, field, updatedData);
  }
}, 300);

const loadNote = (note) => {
  console.log('Loading note:', note);
  if (note) {
    noteTitle.value = note.title;
    console.log('Set note title:', noteTitle.value);
    if (editor.value) {
      console.log('Setting editor content:', note.content);
      editor.value.commands.setContent(note.content);
    } else {
      console.log('Editor not initialized yet');
    }
  } else {
    noteTitle.value = '';
    if (editor.value) {
      console.log('Clearing editor content');
      editor.value.commands.setContent('');
    }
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

onMounted(() => {
  console.log('MainAreaNoteEditor mounted');
  editor.value = new Editor({
    extensions: [StarterKit],
    content: currentNote.value ? currentNote.value.content : '',
    onUpdate: ({ editor }) => {
      saveNote('content');
    },
  });
  console.log('Tiptap editor initialized');
  if (currentNote.value) {
    console.log('Setting initial content:', currentNote.value.content);
    editor.value.commands.setContent(currentNote.value.content);
  }
});

onBeforeUnmount(() => {
  if (editor.value) {
    editor.value.destroy();
  }
});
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

/* Tiptap 编辑器样式 */
:deep(.ProseMirror) {
  outline: none;
  min-height: 100px; /* 设置最小高度 */
}

:deep(.ProseMirror p) {
  margin: 0 0 1em 0;
}
</style>