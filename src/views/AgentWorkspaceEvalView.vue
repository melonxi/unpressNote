<template>
  <NoteView />
</template>

<script setup lang="ts">
/**
 * Deterministic, read-only visual fixture for the agent workspace.
 *
 * The regular screenshot suite used to exercise only an empty database, which
 * cannot catch regressions in tool activity, citations, proposals, or message
 * density. This route patches Pinia in memory and never writes to IndexedDB.
 */
import NoteView from './NoteView.vue'
import { useDocChatStore, type DocChatRecord } from '@/store/docChatStore'
import { useLayoutStore } from '@/store/layoutStore'

const now = '2026-07-25T08:30:00.000Z'
const evidence = [
  {
    citationId: 1,
    noteId: 'note-product-principles',
    chunkId: 'note-product-principles::2',
    chunkIndex: 2,
    headingPath: ['产品原则', '渐进披露'],
    headingLabel: '产品原则 / 渐进披露',
    blockType: 'paragraph',
    contentHash: 'fixture-evidence-1',
    noteTitle: 'AI 笔记产品原则',
    score: 0.91,
    preview: '复杂能力应当隐藏在简单入口之后，只在任务需要时展开。',
    content: '复杂能力应当隐藏在简单入口之后，只在任务需要时展开。',
  },
  {
    citationId: 2,
    noteId: 'note-research-workflow',
    chunkId: 'note-research-workflow::4',
    chunkIndex: 4,
    headingPath: ['研究工作流', '证据'],
    headingLabel: '研究工作流 / 证据',
    blockType: 'paragraph',
    contentHash: 'fixture-evidence-2',
    noteTitle: '研究工作流复盘',
    score: 0.87,
    preview: '所有结论都应回链到来源，写入知识库前保留一次人工确认。',
    content: '所有结论都应回链到来源，写入知识库前保留一次人工确认。',
  },
  {
    citationId: 3,
    noteId: 'note-agent-observability',
    chunkId: 'note-agent-observability::1',
    chunkIndex: 1,
    headingPath: ['Agent 工程', '可观测性'],
    headingLabel: 'Agent 工程 / 可观测性',
    blockType: 'paragraph',
    contentHash: 'fixture-evidence-3',
    noteTitle: 'Agent 可观测性设计',
    score: 0.63,
    preview: '检索轨迹适合保留给调试与评估，但不应默认占据用户的主要阅读路径。',
    content: '检索轨迹适合保留给调试与评估，但不应默认占据用户的主要阅读路径。',
  },
]

const fixture: DocChatRecord = {
  id: 'design-agent-workspace',
  title: '整理 Agent 产品设计原则',
  created_at: now,
  updated_at: now,
  summary: '',
  messages: [
    {
      id: 'fixture-user',
      role: 'user',
      content: '检索我的笔记，整理出适合 AI 笔记产品的三个核心设计原则，并起草一篇新笔记。',
      chatMode: 'agentic',
    },
    {
      id: 'fixture-assistant',
      role: 'assistant',
      chatMode: 'agentic',
      content: [
        '最值得保留的三个原则是：',
        '',
        '1. **以用户目标命名能力**，不让用户选择 RAG、向量检索等实现策略。',
        '2. **复杂能力渐进披露**，先给清晰结果，需要时再展开检索细节。[1]',
        '3. **让写入保持可审阅**，结论回链来源，修改知识库前由用户确认。[2]',
      ].join('\n'),
      citations: evidence,
      toolCalls: [
        {
          toolCallId: 'fixture-search',
          toolName: 'searchNotes',
          args: { query: 'AI 笔记 产品设计原则 渐进披露 证据' },
          status: 'done',
          startedAt: 1000,
          endedAt: 1680,
          evidenceCount: 8,
          evidence,
          rewrittenQuery: 'AI 笔记产品的交互原则与可信写入',
          expandedQueries: ['渐进披露', '引用与人工确认'],
          trace: {
            retriever: 'hybrid',
            timings: { embedMs: 92, vectorSearchMs: 140, keywordSearchMs: 48, rerankMs: 210, totalMs: 680 },
            fusion: { vectorCount: 14, keywordCount: 11, fusedUniqueCount: 18, finalK: 8 },
            candidates: evidence,
          },
        },
        {
          toolCallId: 'fixture-read',
          toolName: 'getContext',
          args: { noteId: 'note-product-principles' },
          status: 'done',
          startedAt: 1700,
          endedAt: 1840,
          evidenceCount: 2,
          evidence,
          noteTitle: 'AI 笔记产品原则',
        },
      ],
      proposals: [
        {
          toolCallId: 'fixture-proposal',
          proposalStatus: 'pending',
          action: 'createNote',
          title: 'AI 笔记产品的三个设计原则',
          content: '以目标命名能力；复杂能力渐进披露；写入前保持可审阅并回链来源。',
          reason: '把本次研究结论沉淀为一篇可继续编辑的笔记。',
          createdNoteId: null,
          proposedAt: now,
          source: 'agentic',
          acceptAttempts: 0,
          lastErrorCode: null,
        },
      ],
      completedAt: now,
    },
  ],
}

const layoutStore = useLayoutStore()
layoutStore.setMode('chat')

const docChatStore = useDocChatStore()
docChatStore.docChats = [fixture]
docChatStore.currentDocChatId = fixture.id
docChatStore.currentDocChat = fixture
</script>
