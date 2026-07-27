import assert from 'node:assert/strict'
import test from 'node:test'
import type { TreeNote } from '@/store/noteStore'
import { filterNoteTree, getAllNoteIds, resolveDropParentId } from './noteTreeView'

const baseNote = {
  created_at: '2026-07-25T00:00:00.000Z',
  updated_at: '2026-07-25T00:00:00.000Z',
  is_trash: false,
  is_in_knowledge_base: false,
  is_favorite: false,
}

const tree: TreeNote[] = [{
  ...baseNote,
  id: 'research',
  title: '产品研究',
  parent_id: '0',
  children: [{
    ...baseNote,
    id: 'evidence',
    title: '证据链设计',
    parent_id: 'research',
  }],
}, {
  ...baseNote,
  id: 'release',
  title: '发布检查',
  parent_id: '0',
}]

test('filterNoteTree keeps ancestors of matching descendants', () => {
  const filtered = filterNoteTree(tree, '证据')
  assert.equal(filtered.length, 1)
  assert.equal(filtered[0].id, 'research')
  assert.deepEqual(filtered[0].children?.map(note => note.id), ['evidence'])
})

test('getAllNoteIds returns the complete hierarchy in display order', () => {
  assert.deepEqual(getAllNoteIds(tree), ['research', 'evidence', 'release'])
})

test('resolveDropParentId distinguishes nesting from sibling drops', () => {
  assert.equal(resolveDropParentId(tree[0], 'inner'), 'research')
  assert.equal(resolveDropParentId(tree[0], 'before'), '0')
  assert.equal(resolveDropParentId(tree[0], 'after'), '0')
})
