import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chunkTipTapDocument,
  estimateTokens,
  extractPlainText,
  stableContentHash,
} from './tiptapChunker.js'

const timestamp = 1778064000000

test('estimateTokens uses a lightweight character estimate', () => {
  assert.equal(estimateTokens('12345678'), 2)
  assert.equal(estimateTokens(''), 0)
})

test('extractPlainText reads nested text and hard breaks', () => {
  const node = {
    type: 'paragraph',
    content: [
      { type: 'text', text: 'hello' },
      { type: 'hardBreak' },
      { type: 'text', text: 'world' },
    ],
  }

  assert.equal(extractPlainText(node), 'hello\nworld')
})

test('chunkTipTapDocument preserves heading path and heading context', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Project' }] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'RAG' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'The pipeline uses structured chunks.' }] },
    ],
  }

  const chunks = chunkTipTapDocument(doc, {
    noteId: 'note-1',
    timestamp,
    maxTokens: 500,
  })

  assert.equal(chunks.length, 1)
  assert.deepEqual(chunks[0].metadata.headingPath, ['Project', 'RAG'])
  assert.match(chunks[0].pageContent, /^# Project\n## RAG\n\nThe pipeline/)
  assert.equal(chunks[0].metadata.blockType, 'paragraph')
})

test('chunkTipTapDocument fills skipped heading levels with empty placeholders', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Project' }] },
      { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Details' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'body text' }] },
    ],
  }

  const chunks = chunkTipTapDocument(doc, { noteId: 'skip', timestamp })

  assert.equal(chunks.length, 1)
  assert.deepEqual(chunks[0].metadata.headingPath, ['Project', '', 'Details'])
  assert.match(chunks[0].pageContent, /^# Project\n### Details\n\nbody text/)
})

test('chunkTipTapDocument renders bullet and ordered lists', () => {
  const doc = {
    type: 'doc',
    content: [
      {
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'first' }] }] },
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'second' }] }] },
        ],
      },
      {
        type: 'orderedList',
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'alpha' }] }] },
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'beta' }] }] },
        ],
      },
    ],
  }

  const chunks = chunkTipTapDocument(doc, { noteId: 'note-2', timestamp })

  assert.equal(chunks.length, 1)
  assert.match(chunks[0].pageContent, /- first\n- second/)
  assert.match(chunks[0].pageContent, /1\. alpha\n2\. beta/)
})

test('chunkTipTapDocument keeps code blocks intact', () => {
  const doc = {
    type: 'doc',
    content: [
      {
        type: 'codeBlock',
        content: [{ type: 'text', text: 'function hello() { return true }' }],
      },
    ],
  }

  const chunks = chunkTipTapDocument(doc, {
    noteId: 'note-code',
    timestamp,
    maxTokens: 2,
  })

  assert.equal(chunks.length, 1)
  assert.equal(chunks[0].metadata.blockType, 'code')
  assert.match(chunks[0].pageContent, /```/)
  assert.match(chunks[0].pageContent, /function hello/)
})

test('chunkTipTapDocument flushes oversized predecessor before code block', () => {
  const longText = 'word '.repeat(40).trim() // ~199 chars => ~50 tokens
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: longText }] },
      { type: 'codeBlock', content: [{ type: 'text', text: 'function f() { return 1 }' }] },
    ],
  }

  const chunks = chunkTipTapDocument(doc, { noteId: 'mix', timestamp, maxTokens: 30 })

  assert.equal(chunks.length, 2)
  assert.equal(chunks[0].metadata.blockType, 'paragraph')
  assert.equal(chunks[1].metadata.blockType, 'code')
  assert.match(chunks[1].pageContent, /```/)
})

test('chunkTipTapDocument renders blockquotes with leading > marker', () => {
  const doc = {
    type: 'doc',
    content: [
      {
        type: 'blockquote',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'wisdom here' }] }],
      },
    ],
  }

  const chunks = chunkTipTapDocument(doc, { noteId: 'note-q', timestamp })

  assert.equal(chunks.length, 1)
  assert.equal(chunks[0].metadata.blockType, 'blockquote')
  assert.match(chunks[0].pageContent, /^> wisdom here/)
})

test('chunkTipTapDocument renders tables as compact rows', () => {
  const doc = {
    type: 'doc',
    content: [
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Name' }] }] },
              { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Value' }] }] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Embedding' }] }] },
              { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'bge-m3' }] }] },
            ],
          },
        ],
      },
    ],
  }

  const chunks = chunkTipTapDocument(doc, { noteId: 'note-table', timestamp })

  assert.equal(chunks.length, 1)
  assert.equal(chunks[0].metadata.blockType, 'table')
  assert.match(chunks[0].pageContent, /Name \| Value/)
  assert.match(chunks[0].pageContent, /Embedding \| bge-m3/)
})

test('chunkTipTapDocument returns an empty array for empty documents', () => {
  assert.deepEqual(chunkTipTapDocument({ type: 'doc', content: [] }, { noteId: 'empty', timestamp }), [])
  assert.deepEqual(chunkTipTapDocument(null, { noteId: 'empty', timestamp }), [])
})

test('chunk ids and hashes are stable for the same input', () => {
  const doc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'stable content' }] }],
  }

  const first = chunkTipTapDocument(doc, { noteId: 'stable', timestamp })
  const second = chunkTipTapDocument(doc, { noteId: 'stable', timestamp })

  assert.equal(first[0].chunkId, second[0].chunkId)
  assert.equal(first[0].metadata.contentHash, second[0].metadata.contentHash)
})

test('content hash changes when content changes', () => {
  assert.notEqual(stableContentHash('alpha'), stableContentHash('beta'))
})

test('chunk shape matches docs contract for ragStore mapping', () => {
  const doc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }],
  }

  const chunks = chunkTipTapDocument(doc, { noteId: 'shape', timestamp })

  assert.equal(chunks.length, 1)
  const chunk = chunks[0]
  assert.equal(typeof chunk.pageContent, 'string')
  assert.equal(typeof chunk.chunkId, 'string')
  assert.equal(typeof chunk.chunkIndex, 'number')

  assert.deepEqual(
    Object.keys(chunk.metadata).sort(),
    [
      'blockType',
      'chunkId',
      'chunkIndex',
      'contentHash',
      'headingPath',
      'noteId',
      'source',
      'timestamp',
      'tokenEstimate',
    ],
  )
})
