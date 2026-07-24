import assert from 'node:assert/strict'
import test from 'node:test'

import { executeNoteProposal } from './executeNoteProposal.js'

function fixture() {
  const writes = []
  const noteStore = {
    noteTreeMap: { existing: { id: 'existing' } },
    async createNote(parentId, title) { writes.push(['create', parentId, title]); return 'created' },
    async updateNoteInEditor(noteId, field, value) { writes.push(['update', noteId, field, value]) },
    async getNoteContent() {
      return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'old' }] }] }
    },
  }
  const markdownToTipTapJson = async (value) => ({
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
  assert.deepEqual(writes.map((item) => item[0]), ['create', 'update'])
})

test('append proposal preserves existing blocks and appends converted content', async () => {
  const { markdownToTipTapJson, noteStore, writes } = fixture()
  await executeNoteProposal({
    proposal: { action: 'appendToNote', targetNoteId: 'existing', content: 'new' },
    noteStore,
    markdownToTipTapJson,
  })
  assert.equal(writes[0][3].content.length, 2)
})

test('edit proposal replaces only a unique matched block range', async () => {
  const { markdownToTipTapJson, noteStore, writes } = fixture()
  await executeNoteProposal({
    proposal: { action: 'editNote', targetNoteId: 'existing', originalText: 'old', content: 'new' },
    noteStore,
    markdownToTipTapJson,
    findBlockRange: () => ({ status: 'ok', start: 0, end: 0 }),
  })
  assert.equal(writes[0][3].content[0].content[0].text, 'new')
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
