import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chunkTipTapDocument,
  CONTENT_HASH_HEX_LENGTH,
  estimateTokens,
  extractPlainText,
  isCurrentContentHash,
  isLegacyContentHash,
  stableContentHash,
} from './tiptapChunker'

const timestamp = 1778064000000

test('estimateTokens weights CJK denser than ASCII', () => {
  assert.equal(estimateTokens(''), 0)
  // 8 ASCII letters → 8 * 0.25 = 2
  assert.equal(estimateTokens('12345678'), 2)
  // 4 CJK chars → ~4 tokens (not 1 under the old length/4 rule)
  assert.equal(estimateTokens('中文测试'), 4)
  assert.ok(estimateTokens('中文测试中文测试') > estimateTokens('abcdefghijklmnop'))
})

test('CJK split overlap respects overlapTokens (not ASCII char budget)', () => {
  // 1200 CJK chars ≈ 1200 tokens; maxTokens=500 → need multiple segments.
  // With token-accurate overlap=60, advance ≈ 440, so ~3 chunks (not 4 with 240-char overlap).
  const body = '测'.repeat(1200)
  const doc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: body }] }],
  }
  const chunks = chunkTipTapDocument(doc, {
    noteId: 'cjk-split',
    timestamp,
    maxTokens: 500,
    overlapTokens: 60,
  })
  assert.ok(chunks.length <= 3, `expected <=3 chunks, got ${chunks.length}`)
  assert.ok(chunks.length >= 2)
  for (const chunk of chunks) {
    assert.ok(estimateTokens(chunk.pageContent) <= 520, 'chunk near maxTokens budget')
  }
})

test('stableContentHash uses 128-bit hex prefix', () => {
  const hash = stableContentHash('alpha')
  assert.equal(hash.length, CONTENT_HASH_HEX_LENGTH)
  assert.equal(isCurrentContentHash(hash), true)
  assert.equal(isLegacyContentHash('abcd1234'), true)
  assert.equal(isLegacyContentHash(hash), false)
  assert.notEqual(stableContentHash('alpha'), stableContentHash('beta'))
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
    maxTokens: 50,
  })

  assert.equal(chunks.length, 1)
  assert.equal(chunks[0].metadata.blockType, 'code')
  assert.match(chunks[0].pageContent, /```/)
  assert.match(chunks[0].pageContent, /function hello/)
})

test('chunkTipTapDocument flushes oversized predecessor before code block', () => {
  // Paragraph fits within maxTokens by itself (~25 tokens) but combined with the
  // code block exceeds it. Confirms that an atomic block following accumulated
  // content correctly triggers a flush rather than being merged into an oversize chunk.
  const text = 'word '.repeat(20).trim() // ~99 chars => ~25 tokens
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text }] },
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

test('chunkTipTapDocument splits oversized paragraphs into multiple chunks', () => {
  const sentence = 'This is a sentence. '
  const longText = sentence.repeat(120) // ~2400 chars => ~600 tokens, well above maxTokens
  const doc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Topic' }] },
      { type: 'paragraph', content: [{ type: 'text', text: longText.trim() }] },
    ],
  }

  const chunks = chunkTipTapDocument(doc, {
    noteId: 'long-para',
    timestamp,
    maxTokens: 100,
    overlapTokens: 20,
  })

  assert.ok(chunks.length >= 2, `expected >= 2 chunks, got ${chunks.length}`)

  // Every chunk's body should fit roughly within the budget. Allow a small overshoot
  // for the heading prefix and overlap math.
  for (const chunk of chunks) {
    assert.ok(
      chunk.metadata.tokenEstimate <= 150,
      `chunk ${chunk.chunkIndex} tokenEstimate=${chunk.metadata.tokenEstimate} exceeded budget`,
    )
  }

  // Heading path is inherited by every sub-chunk.
  for (const chunk of chunks) {
    assert.deepEqual(chunk.metadata.headingPath, ['Topic'])
    assert.equal(chunk.metadata.blockType, 'paragraph')
  }

  // chunkIds remain unique even though pageContent overlaps.
  const ids = chunks.map(c => c.chunkId)
  assert.equal(new Set(ids).size, ids.length, 'duplicate chunkIds across split sub-chunks')
})

test('chunkTipTapDocument splits oversized code blocks into fenced chunks', () => {
  const longCode = 'const x = 1\n'.repeat(80) // ~960 chars => ~240 tokens
  const doc = {
    type: 'doc',
    content: [{ type: 'codeBlock', content: [{ type: 'text', text: longCode.trim() }] }],
  }

  const chunks = chunkTipTapDocument(doc, {
    noteId: 'big-code',
    timestamp,
    maxTokens: 50,
    overlapTokens: 10,
  })

  assert.ok(chunks.length > 1, `expected split code chunks, got ${chunks.length}`)
  for (const chunk of chunks) {
    assert.equal(chunk.metadata.blockType, 'code')
    assert.match(chunk.pageContent, /^```\n/)
    assert.match(chunk.pageContent, /\n```$/)
    assert.ok(
      chunk.metadata.tokenEstimate <= 70,
      `chunk ${chunk.chunkIndex} tokenEstimate=${chunk.metadata.tokenEstimate} exceeded budget`,
    )
  }
})

test('chunkTipTapDocument leaves oversized tables atomic', () => {
  const rows = []
  for (let i = 0; i < 40; i++) {
    rows.push({
      type: 'tableRow',
      content: [
        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: `row${i}` }] }] },
        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: `value content ${i}` }] }] },
      ],
    })
  }

  const doc = { type: 'doc', content: [{ type: 'table', content: rows }] }

  const chunks = chunkTipTapDocument(doc, {
    noteId: 'big-table',
    timestamp,
    maxTokens: 30,
    overlapTokens: 5,
  })

  assert.equal(chunks.length, 1)
  assert.equal(chunks[0].metadata.blockType, 'table')
})

test('chunkTipTapDocument produces stable ids across runs for split paragraphs', () => {
  const longText = 'sentence content here. '.repeat(60).trim()
  const doc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: longText }] }],
  }

  const opts = { noteId: 'stable-split', timestamp, maxTokens: 80, overlapTokens: 15 }
  const first = chunkTipTapDocument(doc, opts)
  const second = chunkTipTapDocument(doc, opts)

  assert.equal(first.length, second.length)
  assert.ok(first.length >= 2)
  for (let i = 0; i < first.length; i++) {
    assert.equal(first[i].chunkId, second[i].chunkId)
    assert.equal(first[i].pageContent, second[i].pageContent)
  }
})

test('chunkTipTapDocument keeps overlap between consecutive split chunks', () => {
  const markers = Array.from({ length: 30 }, (_, i) => `Marker${i} content content content.`).join(' ')
  const doc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: markers }] }],
  }

  const chunks = chunkTipTapDocument(doc, {
    noteId: 'overlap',
    timestamp,
    maxTokens: 50,
    overlapTokens: 15,
  })

  assert.ok(chunks.length >= 2, 'expected the marker stream to split into multiple chunks')

  let foundOverlap = false
  for (let i = 1; i < chunks.length; i++) {
    const prevMarkers: string[] = [...(chunks[i - 1].pageContent.match(/Marker\d+/g) ?? [])]
    const currMarkers: string[] = [...(chunks[i].pageContent.match(/Marker\d+/g) ?? [])]
    if (prevMarkers.some(m => currMarkers.includes(m))) {
      foundOverlap = true
      break
    }
  }
  assert.ok(foundOverlap, 'expected at least one shared marker between consecutive split chunks')
})
