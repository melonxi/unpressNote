<template>
  <!-- 当 currentNote 存在时，显示笔记编辑器 -->
  <div class="note-editor" v-if="currentNote">
    <!-- 输入笔记标题的输入框，绑定到 noteTitle，并在输入时调用 updateNoteTitle 方法 -->
    <input
      v-model="noteTitle"
      class="note-title"
      placeholder="Enter note title"
      @input="updateNoteTitle"
    />
    <!-- 用于 Quill 编辑器的容器 -->
    <div class="markdown-editor" ref="editorContainer"></div>
  </div>
  <!-- 当 currentNote 不存在时，显示欢迎页面 -->
  <div v-else class="welcome-page">
    <h1>Welcome to Your Note App</h1>
    <p>Click the "+" button to create a new note or select an existing note from the sidebar.</p>
  </div>
</template>

<script setup>
// 引入 Vue 相关的模块
import { ref, onMounted, onUnmounted, watch, nextTick, inject } from 'vue';
// 引入状态管理模块
import { useNoteStore } from '../../store';
// 引入路由相关的模块
import { useRoute, useRouter } from 'vue-router';
// 引入 Quill 编辑器及其样式
import Quill from 'quill';
import 'quill/dist/quill.snow.css';
// 引入 QuillMarkdown 插件
import QuillMarkdown from 'quilljs-markdown';

// 定义当前笔记的引用
const currentNote = ref(null);
// 定义笔记标题的引用
const noteTitle = ref('');
// 定义编辑器容器的引用
const editorContainer = ref(null);
// 定义 Quill 编辑器的引用
const contentEditor = ref(null);
// 定义 QuillMarkdown 插件的引用
const quillMarkdown = ref(null);

// 获取笔记状态管理对象
const noteStore = useNoteStore();
// 获取当前路由对象
const route = useRoute();
// 获取路由器对象
const router = useRouter();

// 更新笔记标题的方法
const updateNoteTitle = () => {
  if (currentNote.value) {
    currentNote.value.title = noteTitle.value; // 更新笔记标题
    noteStore.updateNote(currentNote.value); // 更新状态管理中的笔记
  }
};

// 保存笔记内容的方法
const saveNote = () => {
  if (currentNote.value && contentEditor.value) {
    currentNote.value.content = contentEditor.value.root.innerHTML; // 更新笔记内容
    currentNote.value.updated_at = new Date().toISOString(); // 更新笔记更新时间
    noteStore.updateNote(currentNote.value); // 更新状态管理中的笔记
  }
};

// 初始化 Quill 编辑器的方法
const initQuill = async () => {
  await nextTick(); // 等待 DOM 更新
  if (editorContainer.value && !contentEditor.value) {
    contentEditor.value = new Quill(editorContainer.value, {
      theme: 'snow', // 设置 Quill 主题
      modules: {
        toolbar: [
          [{ 'header': [1, 2, 3, false] }], // 标题工具
          ['bold', 'italic', 'underline', 'strike'], // 文本样式工具
          ['blockquote', 'code-block'], // 引用和代码块工具
          [{ 'list': 'ordered'}, { 'list': 'bullet' }], // 列表工具
          [{ 'script': 'sub'}, { 'script': 'super' }], // 上下标工具
          [{ 'indent': '-1'}, { 'indent': '+1' }], // 缩进工具
          [{ 'direction': 'rtl' }], // 文本方向工具
          [{ 'color': [] }, { 'background': [] }], // 颜色工具
          [{ 'font': [] }], // 字体工具
          [{ 'align': [] }], // 对齐工具
          ['clean'], // 清除格式工具
          ['link', 'image', 'video'] // 链接、图片、视频工具
        ]
      },
      placeholder: 'Start writing your note...' // 编辑器占位符
    });

    try {
      quillMarkdown.value = new QuillMarkdown(contentEditor.value, {
        ignoreTags: ['pre', 'strikethrough'], // 忽略的标签
      });
    } catch (error) {
      console.error('Error initializing QuillMarkdown:', error); // 初始化 QuillMarkdown 失败时的错误处理
    }

    contentEditor.value.on('text-change', saveNote); // 监听文本变化并保存笔记
  }
};

// 设置编辑器内容的方法
const setEditorContent = (content) => {
  if (contentEditor.value) {
    contentEditor.value.setContents(contentEditor.value.clipboard.convert(content || '')); // 设置编辑器内容
  }
};

// 加载笔记的方法
const loadNote = async (noteId) => {
  try {
    currentNote.value = await noteStore.getNoteById(parseInt(noteId)); // 根据 ID 获取笔记
    if (currentNote.value) {
      noteTitle.value = currentNote.value.title; // 设置笔记标题
      await nextTick(); // 等待 DOM 更新
      if (!contentEditor.value) {
        await initQuill(); // 初始化 Quill 编辑器
      }
      setEditorContent(currentNote.value.content); // 设置编辑器内容
    } else {
      router.push('/'); // 如果笔记不存在，跳转到首页
    }
  } catch (error) {
    console.error('Error fetching note:', error); // 获取笔记失败时的错误处理
  }
};

// 监听路由参数变化，加载对应的笔记
watch(
  () => route.params.id,
  async (newId) => {
    if (newId) {
      await loadNote(newId); // 加载新笔记
    } else {
      currentNote.value = null; // 清空当前笔记
      noteTitle.value = ''; // 清空笔记标题
      if (contentEditor.value) {
        contentEditor.value.setText(''); // 清空编辑器内容
      }
    }
  },
  { immediate: true } // 立即执行监听
);

// 组件挂载时初始化 Quill 编辑器并加载笔记
onMounted(async () => {
  await initQuill(); // 初始化 Quill 编辑器
  if (route.params.id) {
    await loadNote(route.params.id); // 加载笔记
  }
});

// 组件卸载时清理编辑器事件监听和引用
onUnmounted(() => {
  if (contentEditor.value) {
    contentEditor.value.off('text-change', saveNote); // 移除文本变化监听
    contentEditor.value = null; // 清空编辑器引用
  }
  quillMarkdown.value = null; // 清空 QuillMarkdown 引用
});

// 获取注入的笔记头部高度
const noteHeaderHeight = inject('noteHeaderHeight');
// 获取注入的笔记底部高度
const noteFooterHeight = inject('noteFooterHeight');
</script>

<style scoped>
/* 笔记编辑器的样式 */
.note-editor {
  display: flex;
  flex-direction: column;
  height: calc(100vh - v-bind(noteHeaderHeight) - v-bind(noteFooterHeight));
  overflow: hidden;
}

/* 笔记标题输入框的样式 */
.note-title {
  font-size: 24px;
  font-weight: bold;
  border: none;
  outline: none;
  padding: 10px 0;
  margin-bottom: 10px;
  background-color: transparent;
}

/* Markdown 编辑器的样式 */
.markdown-editor {
  flex-grow: 1;
  overflow: auto;
  min-height: 300px; /* 添加最小高度 */
}

/* Quill 工具栏的样式 */
:deep(.ql-toolbar) {
  border: none;
  border-bottom: 1px solid var(--border-color);
}

/* Quill 编辑器容器的样式 */
:deep(.ql-container) {
  border: none;
  font-size: 16px;
}

/* Quill 编辑器内容的样式 */
:deep(.ql-editor) {
  padding: 12px 0;
}

/* 欢迎页面的样式 */
.welcome-page {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  height: 100%;
  text-align: center;
  color: var(--secondary-text-color);
}

/* 欢迎页面标题的样式 */
.welcome-page h1 {
  font-size: 24px;
  margin-bottom: 20px;
}

/* 欢迎页面段落的样式 */
.welcome-page p {
  font-size: 16px;
}
</style>
