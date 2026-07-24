const test = require('node:test')
const assert = require('node:assert/strict')

const { createCorpusAccessSession } = require('./corpusAccessSession')
const {
  buildReadNoteTool,
  decodeCursor,
  prepareModel,
} = require('./readNote')

function makeRow({ noteId = 'n1', source = 'folder/note.md', chunkIndex, headingPath = ['Title'], text }) {
  return {
    noteid: noteId,
    source,
    chunkindex: chunkIndex,
    chunkid: `${noteId}:${String(chunkIndex).padStart(4, '0')}`,
    headingpath: headingPath,
    blocktype: 'paragraph',
    contenthash: `hash-${chunkIndex}`,
    text,
  }
}

function makeToolFactory() {
  return (definition) => definition
}

const z = require('zod')

test('prepareModel groups sections and gives duplicate headings stable distinct ids', () => {
  const model = prepareModel([
    makeRow({ chunkIndex: 0, headingPath: ['Same'], text: '# Same\n\nfirst' }),
    makeRow({ chunkIndex: 1, headingPath: ['Other'], text: '# Other\n\nsecond' }),
    makeRow({ chunkIndex: 2, headingPath: ['Same'], text: '# Same\n\nthird' }),
  ])
  assert.equal(model.sections.length, 3)
  assert.notEqual(model.sections[0].sectionId, model.sections[2].sectionId)
  assert.equal(model.noteTitle, 'folder/note.md')
})

test('readNote returns toc and opaque cursor, then continues a long chunk', async () => {
  const rows = [makeRow({ chunkIndex: 0, headingPath: [], text: 'x'.repeat(7000) })]
  const session = createCorpusAccessSession({ noteIdHint: 'n1', maxFollowUps: 2 })
  const readNote = buildReadNoteTool({
    tool: makeToolFactory(),
    z,
    session,
    maxChars: 6000,
    ragVector: { readNoteRows: async () => rows },
  })

  const first = await readNote.execute({ noteId: 'n1' })
  assert.equal(first.status, 'ok')
  assert.equal(first.hasMore, true)
  assert.equal(typeof first.nextCursor, 'string')
  assert.equal(decodeCursor(first.nextCursor).noteId, 'n1')

  const second = await readNote.execute({ noteId: 'n1', cursor: first.nextCursor })
  assert.equal(second.status, 'ok')
  assert.equal(second.hasMore, false)
  assert.equal(first.evidence[0].content.length + second.evidence[0].content.length, 7000)
})

test('readNote returns body evidence even when a long toc is truncated', async () => {
  const rows = Array.from({ length: 80 }, (_, index) => makeRow({
    chunkIndex: index,
    headingPath: [`Section ${index} with a deliberately long heading`],
    text: `# Section ${index}\n\nbody-${index}`,
  }))
  const session = createCorpusAccessSession({ noteIdHint: 'n1', maxFollowUps: 2 })
  const readNote = buildReadNoteTool({
    tool: makeToolFactory(),
    z,
    session,
    maxChars: 6000,
    tocMaxChars: 2000,
    ragVector: { readNoteRows: async () => rows },
  })

  const first = await readNote.execute({ noteId: 'n1' })
  assert.equal(first.status, 'ok')
  assert.equal(first.tocTruncated, true)
  assert.ok(first.toc.length > 0)
  assert.ok(first.evidence.length > 0)
  assert.match(first.evidence[0].content, /body-0/)
})

test('readNote rejects unauthorized note ids and consumes the shared budget', async () => {
  const session = createCorpusAccessSession({ noteIdHint: 'authorized' })
  const readNote = buildReadNoteTool({
    tool: makeToolFactory(),
    z,
    session,
    ragVector: { readNoteRows: async () => [] },
  })
  const result = await readNote.execute({ noteId: 'other' })
  assert.equal(result.status, 'forbidden_note_id')
  assert.equal(session.followUpsUsed, 0)
})

test('readNote reuses citation ids across calls and blocks the fourth access', async () => {
  const rows = [makeRow({ chunkIndex: 0, text: 'body' })]
  const session = createCorpusAccessSession({ noteIdHint: 'n1', maxFollowUps: 2 })
  const readNote = buildReadNoteTool({
    tool: makeToolFactory(),
    z,
    session,
    ragVector: { readNoteRows: async () => rows },
  })
  const first = await readNote.execute({ noteId: 'n1' })
  const second = await readNote.execute({ noteId: 'n1' })
  const third = await readNote.execute({ noteId: 'n1' })
  const fourth = await readNote.execute({ noteId: 'n1' })

  assert.equal(first.evidence[0].citationId, 1)
  assert.equal(second.evidence[0].citationId, 1)
  assert.equal(third.evidence[0].citationId, 1)
  assert.equal(session.citationCount, 1)
  assert.equal(fourth.status, 'budget_exceeded')
})

test('readNote rejects malformed cursors without guessing a location', async () => {
  const session = createCorpusAccessSession({ noteIdHint: 'n1' })
  const readNote = buildReadNoteTool({
    tool: makeToolFactory(),
    z,
    session,
    ragVector: { readNoteRows: async () => [makeRow({ chunkIndex: 0, text: 'body' })] },
  })
  const result = await readNote.execute({ noteId: 'n1', cursor: 'not-a-cursor' })
  assert.equal(result.status, 'invalid_cursor')
})
