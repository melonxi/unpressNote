<template>
    <editor-content :editor="editor" class="editor-content" />
  </template>
  
  <script setup>
  import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
  import { Editor, EditorContent } from '@tiptap/vue-3';
  import StarterKit from '@tiptap/starter-kit';
  
  const props = defineProps({
    content: {
      type: String,
      default: '',
    },
  });
  
  const emit = defineEmits(['update:content']);
  
  const editor = ref(null);
  
  onMounted(() => {
    editor.value = new Editor({
      extensions: [StarterKit],
      content: props.content,
      onUpdate: ({ editor }) => {
        emit('update:content', editor.getHTML());
      },
    });
  });
  
  onBeforeUnmount(() => {
    if (editor.value) {
      editor.value.destroy();
    }
  });
  
  watch(() => props.content, (newContent) => {
    if (editor.value && newContent !== editor.value.getHTML()) {
      editor.value.commands.setContent(newContent);
    }
  });
  </script>
  
  <style scoped>
  .editor-content {
    height: 100%;
    overflow-y: auto;
  }
  
  :deep(.ProseMirror) {
    outline: none;
    min-height: 100px;
  }
  
  :deep(.ProseMirror p) {
    margin: 0 0 1em 0;
  }
  </style>