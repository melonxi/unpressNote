<template>
  <NoteView />
</template>

<script setup lang="ts">
/**
 * 侧栏管理区（垃圾箱 / 收藏夹 / 标签）的确定性 fixture。
 *
 * 管理区的开合状态是 SideBar.vue 的局部 ref，fixture 无法直接置位，
 * 因此本视图只负责喂数据，打开面板交给场景表里的 `clicks: ['lucide-layout-grid']`。
 * `currentManagementView` 默认就是 'trash'，所以点开即落在垃圾箱。
 *
 * 数据刻意覆盖三种边界：跨年日期（补年份）、本年日期（省年份）、超长标题（省略号）。
 */
import NoteView from './NoteView.vue'
import { useLayoutStore } from '@/store/layoutStore'
import { useNoteStore, type NoteTreeItem } from '@/store/noteStore'
import { useTagStore, type TagRecord } from '@/store/tagStore'

const base = {
  parent_id: '0',
  is_in_knowledge_base: false,
  is_favorite: false,
  is_trash: false,
}

const notes: NoteTreeItem[] = [
  {
    ...base,
    // 同时是「当前笔记」与收藏项，用来验收收藏夹里的当前笔记高亮。
    ...{ is_favorite: true },
    id: 'keep-note',
    title: '正在写的产品复盘',
    created_at: '2026-07-01T08:00:00.000Z',
    updated_at: '2026-07-25T09:30:00.000Z',
    is_in_knowledge_base: true,
  },
  {
    ...base,
    id: 'trash-draft',
    title: '废弃的落地页文案草稿',
    created_at: '2026-06-02T08:00:00.000Z',
    updated_at: '2026-07-22T14:05:00.000Z',
    is_trash: true,
  },
  {
    ...base,
    id: 'trash-long',
    title: '关于本地优先架构下向量索引增量同步策略的长期观察记录',
    created_at: '2026-05-18T08:00:00.000Z',
    updated_at: '2026-07-19T10:40:00.000Z',
    is_trash: true,
  },
  {
    ...base,
    id: 'trash-meeting',
    title: '周会记录（已并入月报）',
    created_at: '2026-07-08T08:00:00.000Z',
    updated_at: '2026-07-11T02:15:00.000Z',
    is_trash: true,
  },
  {
    ...base,
    id: 'trash-old',
    title: '去年的选型对比表',
    created_at: '2025-11-20T08:00:00.000Z',
    updated_at: '2025-12-03T07:00:00.000Z',
    is_trash: true,
  },
  {
    ...base,
    id: 'favorite-principles',
    title: '写作原则清单',
    created_at: '2026-04-10T08:00:00.000Z',
    updated_at: '2026-07-24T11:00:00.000Z',
    is_favorite: true,
  },
  {
    ...base,
    id: 'favorite-long',
    title: '面向本地优先应用的检索评测方法论与指标口径备忘',
    created_at: '2026-03-02T08:00:00.000Z',
    updated_at: '2026-07-16T15:20:00.000Z',
    is_favorite: true,
    is_in_knowledge_base: true,
  },
  {
    ...base,
    id: 'favorite-reading',
    title: '读书笔记：认知负荷与界面密度',
    created_at: '2025-10-05T08:00:00.000Z',
    updated_at: '2025-11-28T09:10:00.000Z',
    is_favorite: true,
  },
]

const noteStore = useNoteStore()
noteStore.noteTreeMap = Object.fromEntries(notes.map(note => [note.id, note]))
noteStore.openNotes = [notes[0]]
noteStore.currentNoteId = notes[0].id

const tags: TagRecord[] = [
  { id: 1, name: '产品设计' },
  { id: 2, name: '本地优先' },
  { id: 3, name: '检索评测' },
  { id: 4, name: '写作方法' },
  { id: 5, name: '待整理' },
  { id: 6, name: '认知负荷' },
]

/** tagId 与笔记的关联，用来渲染标签的使用次数（含一个 0 次的废弃标签）。 */
const noteTags = [
  { noteId: 'keep-note', tagId: 1 },
  { noteId: 'keep-note', tagId: 4 },
  { noteId: 'favorite-long', tagId: 2 },
  { noteId: 'favorite-long', tagId: 3 },
  { noteId: 'favorite-principles', tagId: 4 },
  { noteId: 'favorite-reading', tagId: 6 },
  { noteId: 'trash-draft', tagId: 1 },
]

const tagStore = useTagStore()
tagStore.tags = tags
// fixture 不写 IndexedDB，因此把这两个读取动作换成常量，
// 否则 SidebarTags 挂载时的 fetchTags 会把上面的种子数据清空。
tagStore.fetchTags = async (): Promise<void> => { tagStore.tags = tags }
tagStore.getAllNoteTags = async (): Promise<typeof noteTags> => noteTags

const layoutStore = useLayoutStore()
layoutStore.setMode('notes')
</script>
