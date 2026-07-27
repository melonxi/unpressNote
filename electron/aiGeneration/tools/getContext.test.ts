const test = require('node:test')
const assert = require('node:assert/strict')

const { createCorpusAccessSession } = require('./corpusAccessSession')
const {
  decodeCursor,
  encodeCursor,
  prepareModel,
} = require('./noteContextCore')
const { buildGetContextTool } = require('./getContext')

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

test('getContext returns toc and opaque cursor, then continues a long chunk', async () => {
  const rows = [makeRow({ chunkIndex: 0, headingPath: [], text: 'x'.repeat(7000) })]
  const session = createCorpusAccessSession({ noteIdHint: 'n1', maxFollowUps: 2 })
  const getContext = buildGetContextTool({
    tool: makeToolFactory(),
    z,
    session,
    maxChars: 6000,
    ragVector: { readIndexedNoteRows: async () => rows },
  })

  const first = await getContext.execute({ noteId: 'n1' })
  assert.equal(first.status, 'ok')
  assert.equal(first.hasMore, true)
  assert.equal(typeof first.nextCursor, 'string')
  assert.equal(decodeCursor(first.nextCursor).noteId, 'n1')

  const second = await getContext.execute({ noteId: 'n1', cursor: first.nextCursor })
  assert.equal(second.status, 'ok')
  assert.equal(second.hasMore, false)
  assert.equal(first.evidence[0].content.length + second.evidence[0].content.length, 7000)
})

test('getContext returns body evidence even when a long toc is truncated', async () => {
  const rows = Array.from({ length: 80 }, (_, index) => makeRow({
    chunkIndex: index,
    headingPath: [`Section ${index} with a deliberately long heading`],
    text: `# Section ${index}\n\nbody-${index}`,
  }))
  const session = createCorpusAccessSession({ noteIdHint: 'n1', maxFollowUps: 2 })
  const getContext = buildGetContextTool({
    tool: makeToolFactory(),
    z,
    session,
    maxChars: 6000,
    tocMaxChars: 2000,
    ragVector: { readIndexedNoteRows: async () => rows },
  })

  const first = await getContext.execute({ noteId: 'n1' })
  assert.equal(first.status, 'ok')
  assert.equal(first.tocTruncated, true)
  assert.ok(first.toc.length > 0)
  assert.ok(first.evidence.length > 0)
  assert.match(first.evidence[0].content, /body-0/)
})

test('getContext rejects unauthorized note ids and consumes the shared budget', async () => {
  const session = createCorpusAccessSession({ noteIdHint: 'authorized' })
  const getContext = buildGetContextTool({
    tool: makeToolFactory(),
    z,
    session,
    ragVector: { readIndexedNoteRows: async () => [] },
  })
  const result = await getContext.execute({ noteId: 'other' })
  assert.equal(result.status, 'forbidden_note_id')
  assert.equal(session.followUpsUsed, 0)
})

test('getContext reuses citation ids and enforces the hard context-read limit', async () => {
  const rows = [makeRow({ chunkIndex: 0, text: 'body' })]
  const session = createCorpusAccessSession({ noteIdHint: 'n1', maxFollowUps: 2 })
  const getContext = buildGetContextTool({
    tool: makeToolFactory(),
    z,
    session,
    ragVector: { readIndexedNoteRows: async () => rows },
  })
  const first = await getContext.execute({ noteId: 'n1' })
  const second = await getContext.execute({ noteId: 'n1' })
  const third = await getContext.execute({ noteId: 'n1' })

  assert.equal(first.evidence[0].citationId, 1)
  assert.equal(second.evidence[0].citationId, 1)
  assert.equal(session.citationCount, 1)
  assert.equal(third.status, 'budget_exceeded')
  assert.equal(third.reason, 'context_reads')
})

test('getContext rejects malformed cursors without guessing a location', async () => {
  const session = createCorpusAccessSession({ noteIdHint: 'n1' })
  const getContext = buildGetContextTool({
    tool: makeToolFactory(),
    z,
    session,
    ragVector: { readIndexedNoteRows: async () => [makeRow({ chunkIndex: 0, text: 'body' })] },
  })
  const result = await getContext.execute({ noteId: 'n1', cursor: 'not-a-cursor' })
  assert.equal(result.status, 'invalid_cursor')
})

test('getContext continues from an anchorChunkId and starts near the matched chunk', async () => {
  const rows = [
    makeRow({ chunkIndex: 0, headingPath: ['Intro'], text: '# Intro\n\nunrelated' }),
    makeRow({ chunkIndex: 1, headingPath: ['Details'], text: '# Details\n\nbefore anchor' }),
    makeRow({ chunkIndex: 2, headingPath: ['Details'], text: '# Details\n\nanchor body' }),
    makeRow({ chunkIndex: 3, headingPath: ['Details'], text: '# Details\n\nafter anchor' }),
  ]
  const session = createCorpusAccessSession({ noteIdHint: 'n1' })
  const getContext = buildGetContextTool({
    tool: makeToolFactory(),
    z,
    session,
    ragVector: { readIndexedNoteRows: async () => rows },
  })

  const result = await getContext.execute({ noteId: 'n1', anchorChunkId: 'n1:0002' })

  assert.equal(result.status, 'ok')
  assert.equal(result.anchorChunkId, 'n1:0002')
  assert.equal(typeof result.resolvedSectionId, 'string')
  assert.deepEqual(result.evidence.map((item) => item.chunkId), ['n1:0001', 'n1:0002', 'n1:0003'])
  assert.equal(result.toc, undefined)

  const anchorOnly = await getContext.execute({
    noteId: 'n1',
    anchorChunkId: 'n1:0002',
    beforeChunks: 0,
    afterChunks: 0,
  })
  assert.deepEqual(anchorOnly.evidence.map((item) => item.chunkId), ['n1:0002'])
  assert.deepEqual(anchorOnly.contextWindow, { beforeChunks: 0, afterChunks: 0 })
})

test('getContext binds pagination cursors to the indexed document revision', async () => {
  const rows = [makeRow({ chunkIndex: 0, headingPath: [], text: 'x'.repeat(7000) })]
  const session = createCorpusAccessSession({
    noteIdHint: 'n1',
    catalog: [{
      id: 'n1',
      sourceRevision: 'source-v2',
      indexRevision: 'index-v2',
      freshnessStatus: 'stale',
    }],
  })
  const getContext = buildGetContextTool({
    tool: makeToolFactory(),
    z,
    session,
    maxChars: 6000,
    ragVector: { readIndexedNoteRows: async () => rows },
  })
  const first = await getContext.execute({ noteId: 'n1' })
  const decoded = decodeCursor(first.nextCursor)
  const staleCursor = encodeCursor({ ...decoded, sourceRevision: 'source-v1' })

  const result = await getContext.execute({ noteId: 'n1', cursor: staleCursor })

  assert.equal(result.status, 'invalid_cursor')
  assert.equal(result.schemaVersion, 1)
  assert.equal(result.freshness.status, 'stale')
  assert.match(result.instruction, /文档版本已经变化/)
})

test('getContext returns the common schema and freshness envelope on authorization errors', async () => {
  const session = createCorpusAccessSession({
    noteIdHint: 'allowed',
    catalog: [{ id: 'allowed', sourceRevision: '1', indexRevision: '1', freshnessStatus: 'fresh' }],
  })
  const getContext = buildGetContextTool({
    tool: makeToolFactory(),
    z,
    session,
    ragVector: { readIndexedNoteRows: async () => [] },
  })

  const result = await getContext.execute({ noteId: 'forbidden' })

  assert.equal(result.status, 'forbidden_note_id')
  assert.equal(result.schemaVersion, 1)
  assert.equal(result.freshness.status, 'fresh')
})
