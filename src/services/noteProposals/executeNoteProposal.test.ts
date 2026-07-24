import assert from 'node:assert/strict'
import test from 'node:test'

import {
  executeNoteProposal,
  type MarkdownToTipTapJson,
  type NoteDocument,
  type ProposalNoteStore,
} from './executeNoteProposal'

type Write =
  | { type: 'create'; parentId: string | null; title: string }
  | { type: 'update'; noteId: string; field: 'content'; content: NoteDocument }

function paragraphText(document: NoteDocument, blockIndex = 0): string | undefined {
  const blocks = document.content
  if (!Array.isArray(blocks)) return undefined
  const block = blocks[blockIndex]
  if (!block || typeof block !== 'object' || Array.isArray(block)) return undefined
  const content = (block as NoteDocument).content
  if (!Array.isArray(content)) return undefined
  const textNode = content[0]
  return textNode && typeof textNode === 'object' && !Array.isArray(textNode)
    ? (textNode as NoteDocument).text as string | undefined
    : undefined
}

function fixture() {
  const writes: Write[] = []
  const noteStore: ProposalNoteStore = {
    noteTreeMap: { existing: { id: 'existing' } },
    async createNote(parentId, title) { writes.push({ type: 'create', parentId, title }); return 'created' },
    async updateNoteInEditor(noteId, field, content) { writes.push({ type: 'update', noteId, field, content }) },
    async getNoteContent() {
      return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'old' }] }] }
    },
  }
  const markdownToTipTapJson: MarkdownToTipTapJson = async (value) => ({
    type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
  })
  return { markdownToTipTapJson, noteStore, writes }
}

test('create proposal writes only when the executor is explicitly called', async () => {
  const { markdownToTipTapJson, noteStore, writes } = fixture()
  const noteId = await executeNoteProposal({
    proposal: { action: 'createNote', title: 'Draft', content: 'Body' },
    noteStore,
    markdownToTipTapJson,
  })
  assert.equal(noteId, 'created')
  assert.deepEqual(writes.map((item) => item.type), ['create', 'update'])
})

test('append proposal preserves existing blocks and appends converted content', async () => {
  const { markdownToTipTapJson, noteStore, writes } = fixture()
  await executeNoteProposal({
    proposal: { action: 'appendToNote', targetNoteId: 'existing', content: 'new' },
    noteStore,
    markdownToTipTapJson,
  })
  const update = writes.find((item): item is Extract<Write, { type: 'update' }> => item.type === 'update')
  assert.equal(Array.isArray(update?.content.content) ? update.content.content.length : 0, 2)
})

test('edit proposal replaces only a unique matched block range', async () => {
  const { markdownToTipTapJson, noteStore, writes } = fixture()
  await executeNoteProposal({
    proposal: { action: 'editNote', targetNoteId: 'existing', originalText: 'old', content: 'new' },
    noteStore,
    markdownToTipTapJson,
    findBlockRange: () => ({ status: 'ok', start: 0, end: 0 }),
  })
  const update = writes.find((item): item is Extract<Write, { type: 'update' }> => item.type === 'update')
  assert.equal(update && paragraphText(update.content), 'new')
})

test('edit proposal fails closed on missing or ambiguous source text', async () => {
  const { markdownToTipTapJson, noteStore } = fixture()
  await assert.rejects(executeNoteProposal({
    proposal: { action: 'editNote', targetNoteId: 'existing', originalText: 'old', content: 'new' },
    noteStore,
    markdownToTipTapJson,
    findBlockRange: () => ({ status: 'not_found' }),
  }), /未能在笔记中定位/)
  await assert.rejects(executeNoteProposal({
    proposal: { action: 'editNote', targetNoteId: 'existing', originalText: 'old', content: 'new' },
    noteStore,
    markdownToTipTapJson,
    findBlockRange: () => ({ status: 'ambiguous', count: 2 }),
  }), /出现 2 处/)
})
