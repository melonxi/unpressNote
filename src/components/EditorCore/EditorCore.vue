<template>
  <div class="editor-core">
      <editor-toolbar :editor="editor" v-if="editor" @add-image="showImageInput" />
      <div class="editor-content-wrapper">
          <editor-content :editor="editor" class="editor-core-content" />
      </div>
      <div v-if="showImagePrompt" class="image-input-overlay">
          <div class="image-input-container">
              <input v-model="imageUrl" placeholder="Enter image URL" @keyup.enter="addImage" />
              <button @click="addImage">Add</button>
              <button @click="cancelImageInput">Cancel</button>
          </div>
      </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import { useEditor, EditorContent } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import Color from '@tiptap/extension-color';
import TextStyle from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import Image from '@tiptap/extension-image';
import EditorToolbar from './EditorToolbar.vue';
import { Markdown } from 'tiptap-markdown';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';

const props = defineProps({
  content: {
      type: Object,
      default: () => ({ type: 'doc', content: [{ type: 'paragraph' }] }),
  },
  editable: {
      type: Boolean,
      default: true,
  },
  autofocus: {
      type: [Boolean, String],
      default: false,
  },
  placeholder: {
      type: String,
      default: '开始写作...',
  },
});

const emit = defineEmits(['update:content']);

const showImagePrompt = ref(false);
const imageUrl = ref('');

const showImageInput = () => {
  showImagePrompt.value = true;
};

const addImage = () => {
  if (imageUrl.value && editor.value) {
      editor.value.chain().focus().setImage({ src: imageUrl.value }).run();
      cancelImageInput();
  }
};

const cancelImageInput = () => {
  showImagePrompt.value = false;
  imageUrl.value = '';
};

const editor = useEditor({
  content: props.content,
  editable: props.editable,
  autofocus: props.autofocus,
  extensions: [
      StarterKit.configure({
          heading: {
              levels: [1, 2, 3, 4, 5, 6],
          },
      }),
      Highlight,
      Link.configure({
          openOnClick: false,
      }),
      Color,
      TextStyle,
      TextAlign.configure({
          types: ['heading', 'paragraph'],
      }),
      Placeholder.configure({
          placeholder: props.placeholder,
      }),
      Image,
      Markdown.configure({
          transformPastedText: true,
          transformCopiedText: true,
      }),
      TaskList,
      TaskItem.configure({
          nested: true,
      }),
  ],
  editorProps: {
      attributes: {
          spellcheck: 'false',
      },
  },
  onUpdate: ({ editor }) => {
      console.log('EditorCore: Content updated');
      emit('update:content', editor.getJSON());
  },
});

onMounted(() => {
  console.log('EditorCore: Mounting editor');
});

onBeforeUnmount(() => {
  if (editor.value) {
      editor.value.destroy();
  }
});

watch(() => props.content, (newContent) => {
  if (editor.value && JSON.stringify(newContent) !== JSON.stringify(editor.value.getJSON())) {
      editor.value.commands.setContent(newContent);
  }
});

watch(() => props.editable, (newEditable) => {
  if (editor.value) {
      editor.value.setEditable(newEditable);
  }
});

// Helper methods
const getHTML = () => editor.value?.getHTML();
const getText = () => editor.value?.getText();
const undo = () => editor.value?.chain().focus().undo().run();
const redo = () => editor.value?.chain().focus().redo().run();

// Expose methods to parent components
defineExpose({
  getHTML,
  getText,
  undo,
  redo,
  addImage: showImageInput,
});

</script>

<style lang="scss">
.editor-core {
  display: flex;
  flex-direction: column;
  height: 100%;
  border: none; // 移除边框
  background-color: #ffffff;
}

.editor-content-wrapper {
  flex-grow: 1;
  overflow-y: auto;
  padding-top: 20px; // 为编辑器内容添加顶部内边距
}

.editor-core-content {
  height: 100%;
}

/* 基本编辑器样式 */
.tiptap {
  outline: none;
  padding: 0 96px 30vh; // 移除顶部内边距
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, 'Apple Color Emoji', Arial, sans-serif, 'Segoe UI Emoji', 'Segoe UI Symbol';
  font-size: 16px;
  line-height: 1.5;
  color: rgb(55, 53, 47);
  letter-spacing: -0.1px;
  max-width: 900px;
  margin: 0 auto;

  > * + * {
    margin-top: 1em;
  }

  p {
    margin-bottom: 1em;
  }

  /* 标题样式优化 */
  h1, h2, h3, h4, h5, h6 {
    line-height: 1.3;
    font-weight: 600;
    margin-top: 1.4em;
    margin-bottom: 0.5em;
  }

  h1 {
    font-size: 2.0em;
    margin-top: 2em;
  }

  h2 {
    font-size: 1.5em;
    margin-top: 1.8em;
  }

  h3 {
    font-size: 1.25em;
    margin-top: 1.6em;
  }

  h4, h5, h6 {
    font-size: 1em;
    margin-top: 1.4em;
  }

  /* 代码和预格式化文本样式 */
  code {
    background-color: rgba(135, 131, 120, 0.15);
    color: #eb5757;
    border-radius: 3px;
    font-size: 85%;
    padding: 0.2em 0.4em;
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, Courier, monospace;
  }

  pre {
    background: rgba(135, 131, 120, 0.15);
    border-radius: 3px;
    color: #37352f;
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, Courier, monospace;
    padding: 16px;
    overflow-x: auto;
    margin: 1em 0;

    code {
      background: none;
      color: inherit;
      font-size: 0.9em;
      padding: 0;
    }
  }

  /* 其他样式 */
  mark {
    background-color: rgba(255, 212, 0, 0.14);
    border-radius: 2px;
    padding: 0 2px;
  }

  blockquote {
    border-left: 3px solid rgba(55, 53, 47, 0.16);
    padding-left: 1em;
    color: rgba(55, 53, 47, 0.6);
    margin: 1em 0;
  }

  hr {
    border: none;
    border-top: 1px solid rgba(55, 53, 47, 0.09);
    margin: 2em 0;
  }

  /* List styles */
  ul, ol {
    padding-left: 1.5em;
    margin: 0.5em 0 1em;

    li {
      margin: 0.5em 0;
    }
  }

  /* Task list styles */
  ul[data-type="taskList"] {
    list-style: none;
    padding: 0;

    li {
      position: relative;
      padding-left: 24px; // 为复选框留出空间
      min-height: 24px; // 确保即使内容很短也有足够的高度
      margin: 0.25em 0;

      > label {
        position: absolute;
        left: 0;
        top: 2px; // 微调垂直位置
        width: 16px;
        height: 16px;
      }

      > div {
        margin: 0;
      }

      input[type="checkbox"] {
        cursor: pointer;
        width: 16px;
        height: 16px;
        border: 2px solid rgba(55, 53, 47, 0.16);
        border-radius: 3px;
        background-color: transparent;
        transition: all 0.2s;
        margin: 0;
        padding: 0;
        appearance: none;
        -webkit-appearance: none;
        -moz-appearance: none;

        &:checked {
          background-color: rgb(46, 170, 220);
          border-color: rgb(46, 170, 220);
        }
      }

      p {
        margin: 0;
        line-height: 1.5;
      }
    }

    // 处理嵌套的任务列表
    ul[data-type="taskList"] {
      padding-left: 1.5em;
      margin: 0;
    }
  }
}

.ProseMirror {
  outline: none;
  min-height: 100px;
  padding-top: 20px; // 添加顶部内边距
}

.image-input-overlay {
  background-color: rgba(15, 15, 15, 0.6);
}

.image-input-container {
  background-color: white;
  padding: 24px;
  border-radius: 3px;
  box-shadow: rgba(15, 15, 15, 0.05) 0px 0px 0px 1px, rgba(15, 15, 15, 0.1) 0px 3px 6px, rgba(15, 15, 15, 0.2) 0px 9px 24px;

  input {
    padding: 8px 12px;
    width: 300px;
    border: 1px solid rgba(55, 53, 47, 0.16);
    border-radius: 3px;
    font-size: 14px;
    transition: border-color 0.2s;

    &:focus {
      border-color: rgb(46, 170, 220);
      outline: none;
    }
  }

  button {
    padding: 8px 14px;
    cursor: pointer;
    background-color: rgb(46, 170, 220);
    color: white;
    border: none;
    border-radius: 3px;
    font-size: 14px;
    font-weight: 500;
    transition: background-color 0.2s;

    &:hover {
      background-color: rgb(6, 156, 205);
    }

    &:last-child {
      background-color: rgba(55, 53, 47, 0.08);
      color: rgb(55, 53, 47);

      &:hover {
        background-color: rgba(55, 53, 47, 0.12);
      }
    }
  }
}
</style>