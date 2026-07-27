const assert = require('node:assert/strict')
const test = require('node:test')

const { createNoteRetrievalService } = require('./noteRetrievalService')

function row(overrides = {}) {
  return {
    noteid: 'note-1',
    source: 'First note',
    chunkindex: 0,
    chunkid: 'chunk-1',
    headingpath: ['Section'],
    blocktype: 'paragraph',
    contenthash: 'hash-1',
    text: 'indexed body',
    ...overrides,
  }
}

test('search maps hybrid retrieval output and caps limit', async () => {
  let received = null
  const service = createNoteRetrievalService({
    ragVector: {
      async performRAG(query, limit, noteId, options) {
        received = { query, limit, noteId, options }
        return {
          results: [[{
            pageContent: 'matched text',
            metadata: {
              noteId: 'note-1',
              source: 'First note',
              chunkId: 'chunk-1',
              chunkIndex: 2,
              headingPath: ['A'],
            },
          }, 0.2]],
          trace: { retriever: 'hybrid' },
        }
      },
      async readIndexedNoteRows() { return [] },
    },
  })

  const result = await service.search({ query: '  local   topic ', limit: 99 })

  assert.deepEqual(received, {
    query: 'local topic',
    limit: 10,
    noteId: null,
    options: { returnTrace: true },
  })
  assert.equal(result.status, 'ok')
  assert.equal(result.results[0].score, 0.8)
  assert.equal(result.results[0].noteTitle, 'First note')
  assert.equal(result.trace.retriever, 'hybrid')
})

test('read paginates indexed note content with an opaque cursor', async () => {
  const service = createNoteRetrievalService({
    ragVector: {
      async performRAG() { return [] },
      async readIndexedNoteRows() {
        return [row({ text: 'a'.repeat(1200) }), row({ chunkindex: 1, chunkid: 'chunk-2', text: 'b'.repeat(1200) })]
      },
    },
  })

  const first = await service.read({ noteId: 'note-1', maxChars: 1000 })
  const second = await service.read({ noteId: 'note-1', maxChars: 1000, cursor: first.nextCursor })

  assert.equal(first.status, 'ok')
  assert.equal(first.hasMore, true)
  assert.ok(first.nextCursor)
  assert.ok(first.toc.length > 0)
  assert.equal(second.status, 'ok')
  assert.equal(second.toc, undefined)
  assert.notEqual(second.evidence[0].content, first.evidence[0].content)
})

test('read rejects a cursor issued for another note', async () => {
  const rows = [row({ text: 'x'.repeat(2200) })]
  const service = createNoteRetrievalService({
    ragVector: {
      async performRAG() { return [] },
      async readIndexedNoteRows() { return rows },
    },
  })
  const first = await service.read({ noteId: 'note-1', maxChars: 1000 })
  const result = await service.read({ noteId: 'note-2', cursor: first.nextCursor })
  assert.equal(result.status, 'invalid_cursor')
})

test('read caps a requested page at 6000 characters', async () => {
  const service = createNoteRetrievalService({
    ragVector: {
      async performRAG() { return [] },
      async readIndexedNoteRows() { return [row({ text: 'x'.repeat(8000) })] },
    },
  })
  const result = await service.read({ noteId: 'note-1', maxChars: 99999 })
  const returnedChars = result.evidence.reduce((sum, item) => sum + item.content.length, 0)
  assert.equal(returnedChars, 6000)
  assert.equal(result.hasMore, true)
})
