<template>
  <NoteView />
</template>

<script setup lang="ts">
/**
 * Deterministic note-list + context-drawer fixture.
 *
 * All state is held in Pinia memory. Store reads that normally go to Dexie are
 * replaced with fixture readers for this eval route only.
 */
import type { JSONContent } from '@tiptap/core'
import NoteView from './NoteView.vue'
import { useDocChatStore, type DocChatRecord } from '@/store/docChatStore'
import { useLayoutStore } from '@/store/layoutStore'
import { useNoteOverviewStore, type Flashcard } from '@/store/noteOverviewStore'
import { useNoteStore, type NoteTreeItem } from '@/store/noteStore'
import { useTagStore, type TagRecord } from '@/store/tagStore'

const activeNoteId = 'workspace-agent-notes'
const now = '2026-07-25T13:20:00.000Z'

const notes: NoteTreeItem[] = [
  {
    id: 'workspace-research',
    title: '产品研究',
    created_at: '2026-07-10T08:00:00.000Z',
    updated_at: now,
    parent_id: '0',
    is_trash: false,
    is_in_knowledge_base: true,
    is_favorite: true,
  },
  {
    id: 'workspace-agent-notes',
    title: '可信赖 Agent 的交互原则',
    created_at: '2026-07-18T08:00:00.000Z',
    updated_at: now,
    parent_id: 'workspace-research',
    is_trash: false,
    is_in_knowledge_base: true,
    is_favorite: true,
  },
  {
    id: 'workspace-evidence',
    title: '证据链与引用设计',
    created_at: '2026-07-19T08:00:00.000Z',
    updated_at: '2026-07-24T16:00:00.000Z',
    parent_id: 'workspace-research',
    is_trash: false,
    is_in_knowledge_base: true,
    is_favorite: false,
  },
  {
    id: 'workspace-interviews',
    title: '研究者访谈',
    created_at: '2026-07-15T08:00:00.000Z',
    updated_at: '2026-07-23T12:00:00.000Z',
    parent_id: 'workspace-research',
    is_trash: false,
    is_in_knowledge_base: false,
    is_favorite: false,
  },
  {
    id: 'workspace-interview-01',
    title: '访谈 01 · 资料整理习惯',
    created_at: '2026-07-15T09:00:00.000Z',
    updated_at: '2026-07-15T11:00:00.000Z',
    parent_id: 'workspace-interviews',
    is_trash: false,
    is_in_knowledge_base: false,
    is_favorite: false,
  },
  {
    id: 'workspace-design',
    title: '设计规范',
    created_at: '2026-07-12T08:00:00.000Z',
    updated_at: '2026-07-24T14:30:00.000Z',
    parent_id: '0',
    is_trash: false,
    is_in_knowledge_base: true,
    is_favorite: false,
  },
  {
    id: 'workspace-components',
    title: '组件与状态清单',
    created_at: '2026-07-20T08:00:00.000Z',
    updated_at: '2026-07-25T08:10:00.000Z',
    parent_id: 'workspace-design',
    is_trash: false,
    is_in_knowledge_base: true,
    is_favorite: false,
  },
  {
    id: 'workspace-release',
    title: '发布前检查',
    created_at: '2026-07-22T08:00:00.000Z',
    updated_at: '2026-07-25T07:30:00.000Z',
    parent_id: '0',
    is_trash: false,
    is_in_knowledge_base: false,
    is_favorite: false,
  },
]

const text = (value: string): JSONContent => ({ type: 'text', text: value })
const paragraph = (value: string): JSONContent => ({
  type: 'paragraph',
  content: [text(value)],
})

const activeContent: JSONContent = {
  type: 'doc',
  content: [
    paragraph('可信赖的 Agent 不应该靠展示更多过程建立信任，而应该在关键节点提供来源、边界和控制权。'),
    {
      type: 'heading',
      attrs: { level: 2 },
      content: [text('让复杂能力保持安静')],
    },
    paragraph('默认界面只呈现目标、结果和下一步；检索轨迹、工具调用与候选片段按需展开。'),
    {
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [paragraph('引用必须能回到原始笔记和具体段落。')] },
        { type: 'listItem', content: [paragraph('写入知识库前必须提供一次明确确认。')] },
        { type: 'listItem', content: [paragraph('失败、中断与恢复状态应当使用同一套反馈语言。')] },
      ],
    },
  ],
}

const noteStore = useNoteStore()
noteStore.noteTreeMap = Object.fromEntries(notes.map(note => [note.id, note]))
noteStore.noteContents = Object.fromEntries(notes.map(note => [
  note.id,
  note.id === activeNoteId ? activeContent : { type: 'doc', content: [paragraph(note.title)] },
]))
noteStore.openNotes = [notes[1], notes[2]]
noteStore.currentNoteId = activeNoteId
noteStore.expandedNodes = {
  'workspace-research': true,
  'workspace-interviews': true,
  'workspace-design': true,
}

const fixtureTags: TagRecord[] = [
  { id: 1, name: 'Agent UX' },
  { id: 2, name: '人机协作' },
  { id: 3, name: '可追溯性' },
]
const tagStore = useTagStore()
tagStore.tags = fixtureTags
tagStore.getTagsForNote = async noteId => noteId === activeNoteId ? fixtureTags : []

const fixtureFlashcards: Flashcard[] = [
  {
    id: 1,
    question: '可信赖 Agent 应在何时展示过程？',
    answer: '只在用户需要判断来源、边界或下一步时渐进披露。',
  },
  {
    id: 2,
    question: 'Agent 写入知识库前需要什么？',
    answer: '可理解的修改预览，以及一次明确的人工确认。',
  },
]
const noteOverviewStore = useNoteOverviewStore()
noteOverviewStore.noteOverviews = [{
  id: 1,
  noteId: activeNoteId,
  summary: '界面应让复杂能力保持安静，在引用、写入和失败恢复等关键节点提供恰到好处的控制权。',
  flashcards: fixtureFlashcards,
}]
noteOverviewStore.getNoteOverview = async noteId => (
  noteOverviewStore.noteOverviews.find(overview => overview.noteId === noteId)
)

const fixtureChats: DocChatRecord[] = [
  {
    id: 'workspace-chat-review',
    title: 'Agent 审阅流程复盘',
    created_at: '2026-07-24T08:00:00.000Z',
    updated_at: now,
    summary: '讨论何时展示来源与写入确认。',
    messages: [{
      id: 'workspace-chat-message',
      role: 'user',
      content: '怎样减少 Agent 过程噪声，同时保留控制权？',
      chatMode: 'agentic',
    }],
  },
]
const docChatStore = useDocChatStore()
docChatStore.docChats = fixtureChats

const layoutStore = useLayoutStore()
layoutStore.setMode('notes')
layoutStore.setListWidth(300)
layoutStore.setContextWidth(340)
if (!layoutStore.showContext) layoutStore.toggleContext()
</script>
