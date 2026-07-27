<template>
  <div class="note-editor" v-if="noteStore.openNotes.length > 0">
    <div class="note-heading">
      <input
        v-model="noteTitle"
        class="note-title"
        placeholder="未命名笔记"
        @input="scheduleTitleSave"
      />
      <div
        class="note-save-state"
        :class="`is-${saveState}`"
        role="status"
        aria-live="polite"
      >
        <span class="note-save-state__dot" aria-hidden="true"></span>
        {{ saveStateLabel }}
      </div>
    </div>
    <div class="editor-container">
      <div class="note-content-wrapper">
        <editor-core
          v-if="!isLoading && noteStore.currentNoteId"
          :key="noteStore.currentNoteId"
          v-model="noteContent"
          :noteId="noteStore.currentNoteId"
          class="note-content"
          ref="editorRef"
        />
        <div v-else class="editor-loading">正在载入…</div>
      </div>
    </div>
  </div>
  <div v-else class="welcome-page">
    <div class="welcome-mark" aria-hidden="true">
      <FilePlus />
    </div>
    <p class="welcome-eyebrow">LOCAL-FIRST KNOWLEDGE</p>
    <Heading1>从第一篇笔记开始</Heading1>
    <p class="welcome-copy">
      捕捉想法、连接知识，并让 Agent 在需要时帮你检索与整理。
    </p>
    <el-button
      type="primary"
      class="create-note-button"
      @click="createRootNote"
    >
        <FilePlus />
        新建笔记
    </el-button>
    <div class="welcome-trust">
      <span>数据保存在本地</span>
      <span>AI 写入前确认</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { FilePlus } from 'lucide-vue-next'
import { computed, onBeforeUnmount, ref, watch, toRaw } from 'vue'
import type { JSONContent } from '@tiptap/core'
import { useNoteStore } from '@/store'
import { debounce } from 'lodash'
import EditorCore from '@/components/EditorCore/EditorCore.vue'
const noteStore = useNoteStore()


const noteTitle = ref('')
const noteContent = ref<JSONContent>({ type: 'doc', content: [] })

const isLoading = ref(true)
const editorRef = ref<InstanceType<typeof EditorCore> | null>(null)
const saveState = ref<'saved' | 'saving' | 'error'>('saved')
const saveStateLabel = computed(() => ({
  saved: '已保存',
  saving: '正在保存',
  error: '保存失败',
})[saveState.value])
let activeSaveCount = 0
let savedStateTimer: ReturnType<typeof setTimeout> | null = null

const persistNoteField = async (
  noteId: string,
  field: 'title' | 'content',
  value: string | JSONContent,
): Promise<void> => {
  if (savedStateTimer) {
    clearTimeout(savedStateTimer)
    savedStateTimer = null
  }
  activeSaveCount += 1
  saveState.value = 'saving'
  try {
    await noteStore.updateNoteInEditor(noteId, field, value)
    activeSaveCount -= 1
    if (activeSaveCount === 0) {
      saveState.value = 'saved'
      savedStateTimer = setTimeout(() => {
        savedStateTimer = null
      }, 1200)
    }
  } catch (error) {
    activeSaveCount = Math.max(0, activeSaveCount - 1)
    saveState.value = 'error'
    console.error(`Failed to save note ${field}:`, error)
  }
}

const saveTitle = debounce((noteId: string, title: string): void => {
  void persistNoteField(noteId, 'title', title)
}, 320)

const saveContent = debounce((noteId: string, content: JSONContent): void => {
  void persistNoteField(noteId, 'content', content)
}, 420)

const scheduleTitleSave = (): void => {
  if (noteStore.currentNoteId) {
    saveState.value = 'saving'
    saveTitle(noteStore.currentNoteId, noteTitle.value)
  }
}

// 更新笔记内容
watch(noteContent, (newContent) => {
  if (noteStore.currentNoteId && !isLoading.value) {
    saveState.value = 'saving'
    const contentSnapshot = structuredClone(toRaw(newContent))
    saveContent(noteStore.currentNoteId, contentSnapshot)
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
  saveTitle.flush()
  saveContent.flush()
  await loadNote(newNoteId)
}, { immediate: true })

onBeforeUnmount(() => {
  saveTitle.flush()
  saveContent.flush()
  if (savedStateTimer) clearTimeout(savedStateTimer)
})

// 添加创建笔记的方法
const createRootNote = async (): Promise<void> => {
  try {
    const newNoteId = await noteStore.createNote('0', '未命名笔记')
    noteStore.openNoteById(newNoteId)

  } catch (error) {
    console.error('Failed to create new note:', error)
  }
}



</script>

<style scoped>
.note-editor {
  --editor-page-width: 760px;

  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.note-heading {
  position: relative;
  box-sizing: border-box;
  width: min(100%, calc(var(--editor-page-width) + 64px));
  margin: 0 auto;
  padding: 40px 32px 18px;
}

.note-title {
  display: block;
  box-sizing: border-box;
  width: 100%;
  padding: 0 7rem 0 0;
  border: none;
  outline: none;
  background-color: transparent;
  color: var(--foreground);
  font-family: var(--font-family);
  font-size: clamp(var(--app-text-2xl), 3.2vw, var(--app-text-3xl));
  font-weight: 720;
  letter-spacing: -0.035em;
  line-height: 1.18;
}

.note-title::placeholder {
  color: var(--foreground-30);
}

.note-save-state {
  position: absolute;
  top: 50px;
  right: 32px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-weight: 600;
  letter-spacing: 0.02em;
}

.note-save-state__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--foreground-30);
}

.note-save-state.is-saving .note-save-state__dot {
  background: var(--info);
  animation: save-state-pulse 1.2s ease-in-out infinite;
}

.note-save-state.is-error {
  color: var(--destructive-text);
}

.note-save-state.is-error .note-save-state__dot {
  background: var(--destructive);
}

@keyframes save-state-pulse {
  50% {
    opacity: 0.35;
    transform: scale(0.75);
  }
}

.note-content-wrapper {
  flex-grow: 1;
  overflow: hidden;
  position: relative;
}

.note-content {
  height: 100%;
  font-family: var(--font-family);
}

.welcome-page {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  height: 100%;
  text-align: center;
  padding: 2rem;
  color: var(--foreground);
}

.welcome-page h1 {
  margin: 0;
  font-size: var(--app-text-xl);
  font-weight: 680;
  letter-spacing: -0.025em;
}

.welcome-mark {
  display: grid;
  width: 3rem;
  height: 3rem;
  margin-bottom: 0.9rem;
  place-items: center;
  border-radius: 1rem;
  background: var(--foreground);
  color: var(--background);
  box-shadow: var(--shadow-medium);
  font-size: var(--app-text-lg);
}

.welcome-eyebrow {
  margin: 0 0 0.45rem;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-weight: 700;
  letter-spacing: 0.14em;
}

.welcome-copy {
  max-width: 32rem;
  margin: 0.65rem 0 1.25rem;
  color: var(--foreground-muted);
  font-size: var(--app-text-sm);
  line-height: 1.65;
}

.create-note-button {
  gap: 0.4rem;
  font-weight: 650;
}

.welcome-trust {
  display: flex;
  margin-top: 1rem;
  gap: 1rem;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
}

.welcome-trust span + span {
  position: relative;
}

.welcome-trust span + span::before {
  position: absolute;
  top: 50%;
  left: -0.55rem;
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: var(--foreground-30);
  content: '';
}

.editor-loading {
  display: grid;
  height: 100%;
  place-items: center;
  color: var(--foreground-muted);
  font-size: var(--app-text-sm);
}

.editor-container {
  display: flex;
  flex: 1;
  overflow: hidden;
  position: relative;
}

.slide-right-enter-active,
.slide-right-leave-active {
  transition:
    transform var(--duration-base) var(--ease-standard),
    opacity var(--duration-base) var(--ease-standard);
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

@media (max-width: 720px) {
  .note-heading {
    padding: 28px 24px 14px;
  }

  .note-title {
    padding-right: 0;
  }

  .note-save-state {
    position: static;
    margin-top: 10px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .note-save-state.is-saving .note-save-state__dot {
    animation: none;
  }
}
</style>
