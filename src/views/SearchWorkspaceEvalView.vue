<template>
  <NoteView />
</template>

<script setup lang="ts">
import { nextTick, onMounted } from 'vue'
import type { JSONContent } from '@tiptap/core'
import NoteView from './NoteView.vue'
import { useDocChatStore, type DocChatRecord } from '@/store/docChatStore'
import { useLayoutStore } from '@/store/layoutStore'
import { useNoteStore, type NoteTreeItem } from '@/store/noteStore'
import emitter from '@/utils/eventBus'

const now = '2026-07-25T12:30:00.000Z'
const notes: NoteTreeItem[] = [
  {
    id: 'search-principles',
    title: '构建可信赖的 AI 笔记工作流',
    created_at: '2026-07-18T08:00:00.000Z',
    updated_at: now,
    parent_id: '0',
    is_trash: false,
    is_in_knowledge_base: true,
    is_favorite: true,
  },
  {
    id: 'search-evidence',
    title: '研究流程：证据、判断与写入',
    created_at: '2026-07-20T09:15:00.000Z',
    updated_at: '2026-07-25T09:40:00.000Z',
    parent_id: '0',
    is_trash: false,
    is_in_knowledge_base: true,
    is_favorite: false,
  },
  {
    id: 'search-citations',
    title: '引用与来源追踪规范',
    created_at: '2026-07-22T10:00:00.000Z',
    updated_at: '2026-07-24T16:20:00.000Z',
    parent_id: 'search-evidence',
    is_trash: false,
    is_in_knowledge_base: true,
    is_favorite: false,
  },
  {
    id: 'search-interviews',
    title: '用户访谈记录：研究者如何管理资料',
    created_at: '2026-07-21T11:30:00.000Z',
    updated_at: '2026-07-23T14:10:00.000Z',
    parent_id: '0',
    is_trash: false,
    is_in_knowledge_base: false,
    is_favorite: false,
  },
]

function content(title: string, body: string): JSONContent {
  return {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: title }],
      },
      {
        type: 'paragraph',
        content: [{ type: 'text', text: body }],
      },
    ],
  }
}

const noteStore = useNoteStore()
noteStore.noteTreeMap = Object.fromEntries(notes.map((note) => [note.id, note]))
noteStore.noteContents = {
  'search-principles': content(
    '可信写入',
    '任何由 Agent 生成的结论都应保留证据来源，并在写入知识库之前提供一次人工确认。',
  ),
  'search-evidence': content(
    '证据链',
    '研究流程的核心不是收集更多材料，而是让证据、判断和最终结论之间保持可追溯关系。',
  ),
  'search-citations': content(
    '引用粒度',
    '引用需要定位到具体笔记与段落。证据片段应当展示来源标题、章节和更新时间。',
  ),
  'search-interviews': content(
    '访谈结论',
    '研究者希望搜索结果直接展示证据上下文，而不是只返回一串笔记标题。',
  ),
}
noteStore.openNotes = [notes[0]]
noteStore.currentNoteId = notes[0].id

const chats: DocChatRecord[] = [
  {
    id: 'search-chat-evidence',
    title: '整理产品决策的证据链',
    created_at: '2026-07-24T08:00:00.000Z',
    updated_at: '2026-07-25T10:10:00.000Z',
    summary: '讨论如何从访谈和笔记中整理可追溯的产品证据。',
    messages: [
      {
        id: 'search-chat-user',
        role: 'user',
        content: '帮我把关于证据链的笔记整理成三个设计原则。',
        chatMode: 'agentic',
      },
      {
        id: 'search-chat-assistant',
        role: 'assistant',
        content: '可以从来源可追溯、判断可解释、写入可审阅三个方向整理。',
        chatMode: 'agentic',
      },
    ],
  },
  {
    id: 'search-chat-interviews',
    title: '研究者访谈复盘',
    created_at: '2026-07-22T08:00:00.000Z',
    updated_at: '2026-07-23T13:20:00.000Z',
    summary: '复盘搜索结果需要包含哪些上下文。',
    messages: [{
      id: 'search-chat-interviews-user',
      role: 'user',
      content: '搜索结果是否应该直接显示证据上下文？',
      chatMode: 'no-rag',
    }],
  },
]

const docChatStore = useDocChatStore()
docChatStore.docChats = chats

const layoutStore = useLayoutStore()
layoutStore.setMode('notes')
layoutStore.showSearchDialog = true

onMounted(() => {
  void nextTick(() => emitter.emit('open-global-search', { query: '证据' }))
})
</script>
