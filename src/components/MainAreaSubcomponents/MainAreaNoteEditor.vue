<template>
  <div class="note-editor">
    <div v-if="currentNote">
      <el-input
        v-model="noteTitle"
        placeholder="Enter note title"
        @input="updateNoteTitle"
      />
      <div class="markdown-editor">
        <div ref="editor"></div>
      </div>
    </div>
    <div v-else class="welcome-page">
      <h1>Welcome to Your Note App</h1>
      <p>Click the "+" button to create a new note or select an existing note from the sidebar.</p>
    </div>
  </div>
</template>

<script>
import { ref, onMounted, onUnmounted, watch, nextTick } from 'vue';
import 'element-plus/theme-chalk/index.css';
import { useNoteStore } from '../../store';
import { useRoute, useRouter } from 'vue-router';
import Quill from 'quill';
import 'quill/dist/quill.snow.css';
import QuillMarkdown from 'quilljs-markdown';

export default {
  name: 'MarkdownEditor',
  setup() {
    const editor = ref(null);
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
      if (editor.value && !contentEditor) {
        contentEditor = new Quill(editor.value, {
          theme: 'snow',
          modules: {
            toolbar: [
              [{ 'header': [1, 2, false] }],
              ['bold', 'italic', 'underline'],
              ['image', 'code-block']
            ]
          }
        });

        // Initialize QuillMarkdown with error handling
        try {
          quillMarkdown = new QuillMarkdown(contentEditor, {
            ignoreTags: ['pre', 'strikethrough'],
            // Add more options as needed
          });
        } catch (error) {
          console.error('Error initializing QuillMarkdown:', error);
        }

        // Add error handling to text-change event
        contentEditor.on('text-change', () => {
          try {
            saveNote();
          } catch (error) {
            console.error('Error saving note:', error);
          }
        });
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

    // Watch for changes in openNotes
    watch(() => noteStore.openNotes, async (newOpenNotes) => {
      if (newOpenNotes.length === 0) {
        currentNote.value = null;
        noteTitle.value = '';
        setEditorContent('');
        contentEditor = null; // Reset contentEditor when all notes are closed
      } else if (route.params.id && !currentNote.value) {
        // If there's an ID in the route but no current note, try to load it
        await loadNote(route.params.id);
      }
    }, { deep: true });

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

    return {
      editor,
      noteTitle,
      updateNoteTitle,
      currentNote,
    };
  },
};
</script>

<style scoped>
/* ... (styles remain unchanged) ... */
.welcome-page {
  text-align: center;
  padding: 20px;
}
</style>