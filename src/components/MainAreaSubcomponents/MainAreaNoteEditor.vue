<template>
  <div class="note-editor" v-if="currentNote">
    <input
      v-model="noteTitle"
      class="note-title"
      placeholder="Enter note title"
      @input="updateNoteTitle"
    />
    <div class="markdown-editor" ref="editorContainer"></div>
  </div>
  <div v-else class="welcome-page">
    <h1>Welcome to Your Note App</h1>
    <p>Click the "+" button to create a new note or select an existing note from the sidebar.</p>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch, nextTick } from 'vue';
import { useNoteStore } from '../../store';
import { useRoute, useRouter } from 'vue-router';
import Quill from 'quill';
import 'quill/dist/quill.snow.css';
import QuillMarkdown from 'quilljs-markdown';

const editorContainer = ref(null);
let contentEditor = null;
let quillMarkdown = null;
const noteStore = useNoteStore();
const route = useRoute();
const router = useRouter();

const currentNote = ref(null);
const noteTitle = ref('');

const updateNoteTitle = () => {
  if (currentNote.value) {
    currentNote.value.title = noteTitle.value;
    noteStore.updateNote(currentNote.value);
  }
};

const saveNote = () => {
  if (currentNote.value && contentEditor) {
    currentNote.value.content = contentEditor.root.innerHTML;
    currentNote.value.updated_at = new Date().toISOString();
    noteStore.updateNote(currentNote.value);
  }
};

const initQuill = async () => {
  await nextTick();
  if (editorContainer.value && !contentEditor) {
    contentEditor = new Quill(editorContainer.value, {
      theme: 'snow',
      modules: {
        toolbar: [
          [{ 'header': [1, 2, 3, false] }],
          ['bold', 'italic', 'underline', 'strike'],
          ['blockquote', 'code-block'],
          [{ 'list': 'ordered'}, { 'list': 'bullet' }],
          [{ 'script': 'sub'}, { 'script': 'super' }],
          [{ 'indent': '-1'}, { 'indent': '+1' }],
          [{ 'direction': 'rtl' }],
          [{ 'color': [] }, { 'background': [] }],
          [{ 'font': [] }],
          [{ 'align': [] }],
          ['clean'],
          ['link', 'image', 'video']
        ]
      },
      placeholder: 'Start writing your note...'
    });

    try {
      quillMarkdown = new QuillMarkdown(contentEditor, {
        ignoreTags: ['pre', 'strikethrough'],
      });
    } catch (error) {
      console.error('Error initializing QuillMarkdown:', error);
    }

    contentEditor.on('text-change', saveNote);
  }
};

const setEditorContent = (content) => {
  if (contentEditor) {
    contentEditor.root.innerHTML = content || '';
  }
};

const loadNote = async (noteId) => {
  try {
    currentNote.value = await noteStore.getNoteById(parseInt(noteId));
    if (currentNote.value) {
      noteTitle.value = currentNote.value.title;
      await initQuill();
      setEditorContent(currentNote.value.content);
    } else {
      router.push('/');
    }
  } catch (error) {
    console.error('Error fetching note:', error);
  }
};

watch(
  () => route.params.id,
  async (newId) => {
    if (newId) {
      await loadNote(newId);
    } else {
      currentNote.value = null;
      noteTitle.value = '';
      setEditorContent('');
    }
  },
  { immediate: true }
);

onMounted(async () => {
  if (route.params.id) {
    await loadNote(route.params.id);
  }
});

onUnmounted(() => {
  if (contentEditor) {
    contentEditor.off('text-change');
    contentEditor = null;
  }
  if (quillMarkdown) {
    quillMarkdown = null;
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
  font-size: 24px;
  font-weight: bold;
  border: none;
  outline: none;
  padding: 10px 0;
  margin-bottom: 10px;
  background-color: transparent;
}

.markdown-editor {
  flex-grow: 1;
  overflow: auto;
}

:deep(.ql-toolbar) {
  border: none;
  border-bottom: 1px solid var(--border-color);
}

:deep(.ql-container) {
  border: none;
  font-size: 16px;
}

:deep(.ql-editor) {
  padding: 12px 0;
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
