<template>
  <NoteView />
</template>

<script setup lang="ts">
/**
 * Deterministic long-form editor fixture.
 *
 * This route fills Pinia in memory only. It exercises the typography and
 * interaction density that empty-database screenshots cannot represent.
 */
import type { JSONContent } from '@tiptap/core'
import NoteView from './NoteView.vue'
import { useLayoutStore } from '@/store/layoutStore'
import { useNoteStore, type NoteTreeItem } from '@/store/noteStore'

const now = '2026-07-25T10:30:00.000Z'
const notes: NoteTreeItem[] = [
  {
    id: 'editor-fixture-principles',
    title: '构建可信赖的 AI 笔记工作流',
    created_at: '2026-07-18T08:00:00.000Z',
    updated_at: now,
    parent_id: '0',
    is_trash: false,
    is_in_knowledge_base: true,
    is_favorite: true,
  },
  {
    id: 'editor-fixture-research',
    title: '研究流程：证据、判断与写入',
    created_at: '2026-07-20T09:15:00.000Z',
    updated_at: '2026-07-24T15:40:00.000Z',
    parent_id: '0',
    is_trash: false,
    is_in_knowledge_base: true,
    is_favorite: false,
  },
  {
    id: 'editor-fixture-details',
    title: '渐进披露的交互细节',
    created_at: '2026-07-22T11:20:00.000Z',
    updated_at: '2026-07-23T12:20:00.000Z',
    parent_id: 'editor-fixture-principles',
    is_trash: false,
    is_in_knowledge_base: true,
    is_favorite: false,
  },
]

const text = (value: string, marks?: JSONContent['marks']): JSONContent => ({
  type: 'text',
  text: value,
  ...(marks ? { marks } : {}),
})

const paragraph = (...content: JSONContent[]): JSONContent => ({
  type: 'paragraph',
  content,
})

const content: JSONContent = {
  type: 'doc',
  content: [
    paragraph(
      text('真正可信赖的 AI 笔记工具，不是替用户多写几段文字，而是让'),
      text('证据、判断与写入', [{ type: 'bold' }]),
      text('形成一条可回溯的链路。界面应该让复杂能力保持安静，只在需要时出现。'),
    ),
    {
      type: 'blockquote',
      content: [
        paragraph(text('好的 Agent 体验不是展示更多过程，而是在关键节点提供恰到好处的控制权。')),
      ],
    },
    {
      type: 'heading',
      attrs: { level: 2 },
      content: [text('一、先建立清晰的工作边界')],
    },
    paragraph(
      text('用户只需要表达目标，系统负责决定何时检索、读取哪些笔记，以及是否需要提出写入提案。像 '),
      text('RAG', [{ type: 'code' }]),
      text(' 或向量召回这样的工程概念，不应该成为日常操作的前置选择。'),
    ),
    {
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [paragraph(text('回答需要引用时，来源必须能回到原始笔记和具体段落。'))] },
        { type: 'listItem', content: [paragraph(text('Agent 可以准备修改，但不能绕过用户直接改变知识库。'))] },
        { type: 'listItem', content: [paragraph(text('错误与中断要可恢复，不能让用户猜测任务是否仍在执行。'))] },
      ],
    },
    {
      type: 'heading',
      attrs: { level: 2 },
      content: [text('二、把复杂度放在正确的位置')],
    },
    paragraph(
      text('默认界面只呈现目标、结果和下一步。检索轨迹、工具参数与候选片段属于'),
      text('按需展开的信息', [{ type: 'highlight' }]),
      text('，而不是首屏噪声。更完整的讨论记录在'),
      text('《渐进披露的交互细节》', [{
        type: 'noteLink',
        attrs: { noteId: 'editor-fixture-details', 'data-tooltip': '复杂能力应隐藏在简单入口之后。' },
      }]),
      text('。'),
    ),
    {
      type: 'taskList',
      content: [
        {
          type: 'taskItem',
          attrs: { checked: true },
          content: [paragraph(text('让模式名称描述用户意图，而不是内部实现。'))],
        },
        {
          type: 'taskItem',
          attrs: { checked: true },
          content: [paragraph(text('为每次写入提供接受、拒绝和差异预览。'))],
        },
        {
          type: 'taskItem',
          attrs: { checked: false },
          content: [paragraph(text('补齐长任务的取消、重试与恢复反馈。'))],
        },
      ],
    },
    {
      type: 'heading',
      attrs: { level: 2 },
      content: [text('三、用一致的数据结构保存证据')],
    },
    {
      type: 'codeBlock',
      attrs: { language: 'javascript' },
      content: [text([
        'const proposal = {',
        "  action: 'appendNote',",
        '  citations: evidence.map(({ noteId, nodeId }) => ({ noteId, nodeId })),',
        "  status: 'pending-review',",
        '}',
      ].join('\n'))],
    },
    {
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [
            { type: 'tableHeader', content: [paragraph(text('阶段'))] },
            { type: 'tableHeader', content: [paragraph(text('用户看到什么'))] },
            { type: 'tableHeader', content: [paragraph(text('系统保证'))] },
          ],
        },
        {
          type: 'tableRow',
          content: [
            { type: 'tableCell', content: [paragraph(text('检索'))] },
            { type: 'tableCell', content: [paragraph(text('引用来源'))] },
            { type: 'tableCell', content: [paragraph(text('证据可追溯'))] },
          ],
        },
        {
          type: 'tableRow',
          content: [
            { type: 'tableCell', content: [paragraph(text('写入'))] },
            { type: 'tableCell', content: [paragraph(text('修改预览'))] },
            { type: 'tableCell', content: [paragraph(text('确认后落库'))] },
          ],
        },
      ],
    },
    {
      type: 'horizontalRule',
    },
    paragraph(
      text('延伸阅读：'),
      text('Human-in-the-loop design patterns', [{
        type: 'link',
        attrs: { href: 'https://example.com/human-in-the-loop', target: '_blank' },
      }]),
      text('。'),
    ),
  ],
}

const noteStore = useNoteStore()
noteStore.noteTreeMap = Object.fromEntries(notes.map((note) => [note.id, note]))
noteStore.noteContents = {
  'editor-fixture-principles': content,
  'editor-fixture-research': {
    type: 'doc',
    content: [paragraph(text('研究结论应该始终保留来源、时间和适用边界。'))],
  },
  'editor-fixture-details': {
    type: 'doc',
    content: [paragraph(text('复杂能力应当隐藏在简单入口之后，只在任务需要时展开。'))],
  },
}
noteStore.openNotes = [notes[0], notes[1]]
noteStore.currentNoteId = notes[0].id

const layoutStore = useLayoutStore()
layoutStore.setMode('notes')
if (layoutStore.showContext) layoutStore.toggleContext()
</script>
