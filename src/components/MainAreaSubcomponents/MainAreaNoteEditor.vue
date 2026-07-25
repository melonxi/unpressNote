<template>
  <div class="note-editor" v-if="noteStore.openNotes.length > 0">
    <input
      v-model="noteTitle"
      class="note-title"
      placeholder="Enter note title"
      @input="updateNoteTitle"
    />
    <div class="editor-container">
      <div class="note-content-wrapper">
        <editor-core
          v-if="!isLoading && noteStore.currentNoteId"
          v-model="noteContent"
          :noteId="noteStore.currentNoteId"
          class="note-content"
          ref="editorRef"
        />
        <div v-else>Loading...</div>
      </div>
    </div>
  </div>
  <div v-else class="welcome-page">
    <h1>欢迎使用笔记应用</h1>
    <p>
      点击
      <el-button 
        class="inline-button" 
        @click="createRootNote" 
        size="small"
      >
        <file-addition theme="outline" />
      </el-button>
      按钮创建新笔记或从侧边栏选择已有笔记
    </p>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, toRaw } from 'vue'
import type { JSONContent } from '@tiptap/core'
import { useNoteStore } from '@/store'
import { debounce } from 'lodash'
import EditorCore from '@/components/EditorCore/EditorCore.vue'
import { FileAddition } from '@icon-park/vue-next'

const noteStore = useNoteStore()


const noteTitle = ref('')
const noteContent = ref<JSONContent>({ type: 'doc', content: [] })

const isLoading = ref(true)
const editorRef = ref<InstanceType<typeof EditorCore> | null>(null)

// 更新笔记标题，使用防抖函数，防止频繁更新
const updateNoteTitle = debounce((): void => {
  if (noteStore.currentNoteId) {
    noteStore.updateNoteInEditor(noteStore.currentNoteId, 'title', noteTitle.value)
  } else {
    console.warn('updateNoteTitle called but currentNoteId is null')
  }
}, 100)

// 更新笔记内容
watch(noteContent, (newContent) => {
  if (noteStore.currentNoteId && !isLoading.value) {
    noteStore.updateNoteInEditor(noteStore.currentNoteId, 'content', toRaw(newContent))
  }
}, { deep: true })

// 加载笔记的方法
const loadNote = async (noteId: string | null): Promise<void> => {
  try {
    isLoading.value = true
    if (noteId) {
      const note = noteStore.noteTreeMap[noteId]
      if (!note) return
      noteTitle.value = note.title
      const content = await noteStore.getNoteContent(noteId)
      if (noteStore.currentNoteId === noteId) {
        noteContent.value = content
      }
    } else {
      noteTitle.value = ''
      noteContent.value = { type: 'doc', content: [] }
    }
  } catch (error) {
    console.error('Failed to load note:', error)
  } finally {
    isLoading.value = false
  }
}

// Watch for changes in the currentNoteId
watch(() => noteStore.currentNoteId, async (newNoteId) => {
  await loadNote(newNoteId)
}, { immediate: true })


// 添加创建笔记的方法
const createRootNote = async (): Promise<void> => {
  try {
    const newNoteId = await noteStore.createNote('0', "根笔记")
    noteStore.openNoteById(newNoteId)

  } catch (error) {
    console.error('Failed to create new note:', error)
  }
}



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

  background-color: transparent;
  font-family: var(--font-family);
  padding-left: 32px;
  padding-right: 32px;
  padding-top: 32px;
  padding-bottom: 32px;
}

.note-content-wrapper {
  flex-grow: 1;
  overflow: hidden;
  position: relative;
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
  color: var(--el-text-color-secondary);
}

.welcome-page h1 {
  font-size: var(--app-text-xl);
  margin-bottom: 20px;
}

.welcome-page p {
  font-size: var(--app-text-base);
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: center;
}

.inline-button {
  padding: 6px;
  height: 24px;
  width: 24px;
  /* 内联在说明文字里，用 accent 着色保证可发现性，但不做成实色块 —— 
     正文中的实色按钮过重，会盖过它旁边的说明文字。 */
  color: var(--accent);
}

.inline-button:hover {
  background-color: color-mix(in oklab, var(--accent) 12%, var(--background));
  color: var(--accent);
}

.inline-button :deep(.i-icon) {
  font-size: var(--app-text-sm);
}

:deep(.ProseMirror) {
  overflow-y: auto;
}

.editor-container {
  display: flex;
  flex: 1;
  overflow: hidden;
  position: relative;
}

.slide-right-enter-active,
.slide-right-leave-active {
  transition: all 0.3s ease;
}

.slide-right-enter-from,
.slide-right-leave-to {
  transform: translateX(100%);
  opacity: 0;
}

.slide-right-enter-to,
.slide-right-leave-from {
  transform: translateX(0);
  opacity: 1;
}
</style>
