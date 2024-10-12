<template>
  <div class="status-bar ai-history-status-bar">
    <span class="status-item" v-if="modelValue === 'aiChat'">AI聊天: {{ aiChatCount }}</span>
    <span class="status-item" v-else-if="modelValue === 'docChat'">
      {{ currentDocName ? `当前的文档：${currentDocName} | 当前文档的聊天：${currentDocChatCount}` : '未选择文档' }}
    </span>
    <span class="status-item" v-else-if="modelValue === 'noteOverview'">
      有聊天的文档: {{ docsWithChatCount }} | 总文档聊天: {{ totalDocChatCount }}
    </span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'

const props = defineProps({
  modelValue: {
    type: String,
    required: true
  }
})

const emit = defineEmits(['update:modelValue'])

const aiStore = useAIStore()
const docChatStore = useDocChatStore()
const noteStore = useNoteStore()

const aiChatCount = computed(() => aiStore.chats.length)

const currentDocName = computed(() => {
  const currentNoteId = noteStore.currentNoteId
  if (currentNoteId) {
    const note = noteStore.noteTreeMap[currentNoteId]
    return note ? note.title : ''
  }
  return ''
})

const currentDocChatCount = computed(() => {
  const currentNoteId = noteStore.currentNoteId
  if (currentNoteId) {
    return docChatStore.docChats.filter(chat => chat.noteId === currentNoteId).length
  }
  return 0
})

const docsWithChatCount = computed(() => {
  const allNotes = Object.values(noteStore.noteTreeMap)
  return allNotes.filter(note => {
    const chats = docChatStore.docChats.filter(chat => chat.noteId === note.id)
    return chats.length > 0 && !note.is_trash // 添加 !note.is_trash 条件
  }).length
})

const totalDocChatCount = computed(() => {
  const allNotes = Object.values(noteStore.noteTreeMap)
  return allNotes.reduce((total, note) => {
    if (!note.is_trash) {
      const chats = docChatStore.docChats.filter(chat => chat.noteId === note.id)
      return total + chats.length
    }
    return total
  }, 0)
})
</script>

<style scoped>
/* 保持原有样式不变 */
</style>
