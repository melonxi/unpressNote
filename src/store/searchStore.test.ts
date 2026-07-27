import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { buildMatchPreview, extractSearchableText, useSearchStore } from './searchStore'
import { useNoteStore } from './noteStore'

function createMemoryStorage(): Storage {
  const entries = new Map<string, string>()
  return {
    get length() { return entries.size },
    clear() { entries.clear() },
    getItem(key) { return entries.get(key) ?? null },
    key(index) { return [...entries.keys()][index] ?? null },
    removeItem(key) { entries.delete(key) },
    setItem(key, value) { entries.set(key, String(value)) },
  }
}

test('buildMatchPreview returns a ProseMirror position and nearest heading', () => {
  const document = {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: '研究流程' }],
      },
      {
        type: 'paragraph',
        content: [{ type: 'text', text: '证据让结果可信，证据也让写入可回溯。' }],
      },
    ],
  }

  const preview = buildMatchPreview(document, '证据')
  assert.equal(preview.heading, '研究流程')
  assert.equal(preview.position, 7)
  assert.equal(preview.occurrences, 2)
  assert.match(preview.preview, /证据让结果可信/)
})

test('extractSearchableText preserves readable boundaries between blocks', () => {
  const document = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '第一段' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '第二段' }] },
    ],
  }
  assert.equal(extractSearchableText(document), '第一段 第二段')
})

test('reindexUpdatedNotes indexes body content independently from title timestamps', async () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: createMemoryStorage(),
  })
  setActivePinia(createPinia())
  const noteStore = useNoteStore()
  noteStore.noteTreeMap = {
    'search-note': {
      id: 'search-note',
      title: '没有命中词的标题',
      created_at: '2026-07-25T00:00:00.000Z',
      updated_at: '2026-07-25T01:00:00.000Z',
      parent_id: '0',
      is_trash: false,
      is_in_knowledge_base: false,
      is_favorite: false,
    },
  }
  noteStore.noteContents = {
    'search-note': {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [{ type: 'text', text: '正文包含一条完整的证据链。' }],
      }],
    },
  }

  const searchStore = useSearchStore()
  await searchStore.reindexUpdatedNotes()
  const results = await searchStore.search('证据链')

  assert.equal(results.length, 1)
  assert.equal(results[0].id, 'search-note')
  assert.equal(results[0].matchType, 'content')
  assert.equal(results[0].position, 10)
})
