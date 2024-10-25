<template>
  <div class="note-editor" v-if="currentNote && noteStore.openNotes.length > 0">
    <input
      v-model="noteTitle"
      class="note-title"
      placeholder="Enter note title"
      @input="updateNoteTitle"
    />
    <div class="note-content-wrapper">
      <editor-core
        ref="editorCore"
        :content="noteContent"
        :noteId="currentNote.id"
        class="note-content"
        @update:content="updateNoteContent"
        :autofocus="determineAutofocus"
      />
    </div>
  </div>
  <div v-else class="welcome-page">
    <h1>Welcome to Your Note App</h1>
    <p>Click the "+" button to create a new note or select an existing note from the sidebar.</p>
  </div>
</template>

<script setup>
import { ref, watch, computed, onMounted, nextTick } from 'vue'
import { useNoteStore } from '@/store'
import { useRoute, useRouter } from 'vue-router'
import { debounce } from 'lodash'
import EditorCore from '@/components/EditorCore/EditorCore.vue'

const noteStore = useNoteStore()
const route = useRoute()
const router = useRouter()

const noteTitle = ref('')
const noteContent = ref()
const editorCore = ref(null)

// 从打开的笔记中找到当前的笔记
const currentNote = computed(() => {
  if (noteStore.openNotes.length === 0) {
    return null
  }
  return noteStore.openNotes.find(note => note.id === noteStore.currentNoteId)
})

// 更新笔记标题，使用防抖函数，防止频繁更新
const updateNoteTitle = debounce(() => {
  if (currentNote.value) {
    noteStore.updateNoteInEditor(currentNote.value.id, 'title', noteTitle.value)
  } else {
    console.warn('updateNoteTitle called but currentNote is null')
  }
}, 100)

// 更新笔记内容，不使用防抖函数，因为笔记内容更新频繁
const updateNoteContent = (newContent) => {
  noteContent.value = newContent
  if (currentNote.value) {
    noteStore.updateNoteInEditor(currentNote.value.id, 'content', newContent)
  } else {
    console.warn('updateNoteContent called but currentNote is null')
  }
}

// 加载笔记的方法，从笔记内容中加载笔记标题和笔记内容
// 逻辑是：当前笔记变量是计算属性，依赖于noteStore.openNotes和noteStore.currentNoteId
// 所以当noteStore.currentNoteId发生变化时，当前笔记变量会自动更新
// 通过设置watch监听currentNote变量，当其变化时，调用loadNote方法
// 入参是当前笔记的结构信息,不包含笔记内容
const loadNote = async (note) => {
  if (note) {
    noteTitle.value = note.title
    noteContent.value = await noteStore.getNoteContent(note.id)
  } else {
    noteTitle.value = ''
    noteContent.value = createEmptyContent()
  }
}

const createEmptyContent = () => ({
  type: 'doc',
  content: []
})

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


// Remove table-related handler functions
const determineAutofocus = computed(() => {
  if (!noteContent.value || !noteContent.value.content || noteContent.value.content.length === 0) {
    return 'start'; // Focus at the start for new or empty notes
  }
  return 'end'; // Focus at the end for existing notes with content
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
  color: var(--secondary-text-color);
}

.welcome-page h1 {
  font-size: 24px;
  margin-bottom: 20px;
}

.welcome-page p {
  font-size: 16px;
}

:deep(.ProseMirror) {
  overflow-y: auto;
}
</style>
