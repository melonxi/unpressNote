<template>
  <div class="note-editor" v-if="currentNote && noteStore.openNotes.length > 0">
    <input
      v-model="noteTitle"
      class="note-title"
      placeholder="Enter note title"
      @input="updateNoteTitle"
    />
    <div class="editor-container">
      <div class="note-content-wrapper" v-if="!isLoading">
        <editor-core
          v-model="noteContent"
          :noteId="currentNote.id"
          class="note-content"
          ref="editorRef"
          @toggle-outline="toggleOutline"
        />
        <transition name="slide-right">
          <note-outline
            v-if="showOutline && editorRef"
            :editor="editorRef"
            class="note-outline"
          />
        </transition>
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
        type="primary" 
        size="small"
      >
        <file-addition theme="outline" />
      </el-button>
      按钮创建新笔记或从侧边栏选择已有笔记
    </p>
  </div>
</template>

<script setup>
import { ref, watch, computed, onMounted, nextTick, toRaw, inject } from 'vue'
import { useNoteStore } from '@/store'
import { useRoute, useRouter } from 'vue-router'
import { debounce } from 'lodash'
import EditorCore from '@/components/EditorCore/EditorCore.vue'
import { FileAddition } from '@icon-park/vue-next'
import NoteOutline from '@/components/EditorCore/NoteOutline.vue'

const noteStore = useNoteStore()
const route = useRoute()
const router = useRouter()

const noteTitle = ref('')
const noteContent = ref({ type: 'doc', content: [] })
const editorCore = ref(null)

const isLoading = ref(true)
const showOutline = ref(false)
const editorRef = ref(null)

// 从打开的笔记中找到当前的笔记
const currentNote = computed(() => {
  if (noteStore.openNotes.length === 0) {
    return null
  }
  const noteId = noteStore.currentNoteId
  // 从 noteTreeMap 获取最新的笔记数据
  return noteStore.noteTreeMap[noteId]
})

// 更新笔记标题，使用防抖函数，防止频繁更新
const updateNoteTitle = debounce(() => {
  if (currentNote.value) {
    noteStore.updateNoteInEditor(currentNote.value.id, 'title', noteTitle.value)
  } else {
    console.warn('updateNoteTitle called but currentNote is null')
  }
}, 100)

// 更新笔记内容
watch(noteContent, (newContent) => {
  if (currentNote.value && !isLoading.value) {
    noteStore.updateNoteInEditor(currentNote.value.id, 'content', toRaw(newContent))
  }
}, { deep: true })

// 加载笔记的方法，从笔记内容中加载笔记标题和笔记内容
// 逻辑是：当前笔记变量是计算属性，依赖于noteStore.openNotes和noteStore.currentNoteId
// 所以当noteStore.currentNoteId发生变化时，当前笔记变量会自动更新
// 通过设置watch监听currentNote变量，当其变化时，调用loadNote方法
// 入参是当前笔记的结构信息,不包含笔记内容
const loadNote = async (note) => {
  try {
    isLoading.value = true
    if (note) {
      noteTitle.value = note.title
      const content = await noteStore.getNoteContent(note.id)
      if (currentNote.value?.id === note.id) {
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

// Watch for changes in the current note
watch(currentNote, async (newNote) => {
  await loadNote(newNote)
}, { immediate: true })

// Watch for changes in the route params
watch(() => route.params.id, (newId) => {
  //console.log('Route params id changed:', newId)
  if (newId) {
    noteStore.setCurrentNote(newId)
  } else {
    noteStore.setCurrentNote(null)
  }
})

// Watch for changes in the open notes
watch(() => noteStore.openNotes, (newOpenNotes) => {
  if (newOpenNotes.length === 0) {
    noteStore.setCurrentNote(null)
    router.push('/')
  } else if (!currentNote.value && newOpenNotes.length > 0) {
    noteStore.setCurrentNote(newOpenNotes[0].id)
    router.push(`/note/${newOpenNotes[0].id}`)
  }
}, { deep: true })

// 添加创建笔记的方法
const createRootNote = async () => {
  try {
    const newNoteId = await noteStore.createNote('0', "根笔记")
    noteStore.openNoteById(newNoteId)
    router.push(`/note/${newNoteId}`)
  } catch (error) {
    console.error('Failed to create new note:', error)
  }
}

// Add a computed property to check if outline should be shown
const canShowOutline = computed(() => {
  return showOutline.value && editorRef.value?.editor != null
})

// Watch for editor instance
watch(editorRef, (newRef) => {
  if (newRef?.editor) {
    // Editor is ready
    console.log('Editor instance is ready')
  }
})

// 添加监听器来调试显示状态
watch(showOutline, (newVal) => {
  console.log('Outline visibility changed:', newVal)
})

// 在 editorRef 的方法调用中添加大纲切换
const toggleOutline = () => {
  showOutline.value = !showOutline.value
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
  font-size: 24px;
  margin-bottom: 20px;
}

.welcome-page p {
  font-size: 16px;
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: center;
}

.inline-button {
  padding: 6px;
  height: 24px;
  width: 24px;
}

.inline-button :deep(.i-icon) {
  font-size: 14px;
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
