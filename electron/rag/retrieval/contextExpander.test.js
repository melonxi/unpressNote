const test = require('node:test')
const assert = require('node:assert/strict')

const {
  MIN_OVERLAP_CHARS,
  dedupeOverlap,
  expandCandidates,
  headingPathEqual,
  renderHeadingContext,
  stripHeadingPrefix,
} = require('./contextExpander')

function row({
  noteId = 'note-1',
  chunkIndex,
  chunkId = `c${chunkIndex}`,
  headingPath = ['Section'],
  text,
}) {
  const heading = renderHeadingContext(headingPath)
  return {
    noteId,
    chunkIndex,
    chunkId,
    headingPath,
    text: text ?? `${heading}\n\nbody ${chunkIndex}`,
  }
}

function candidate({
  noteId = 'note-1',
  chunkIndex,
  chunkId = `c${chunkIndex}`,
  headingPath = ['Section'],
  pageContent,
}) {
  const heading = renderHeadingContext(headingPath)
  return {
    rank: 1,
    distance: 0.1,
    displaySimilarity: 0.9,
    pageContent: pageContent ?? `${heading}\n\nbody ${chunkIndex}`,
    metadata: {
      noteId,
      chunkId,
      chunkIndex,
      headingPath,
      blockType: 'paragraph',
      contentHash: chunkId,
    },
  }
}

test('renderHeadingContext matches chunk heading format', () => {
  assert.equal(renderHeadingContext(['Top', '', 'Deep']), '# Top\n### Deep')
})

test('headingPathEqual compares normalized string values', () => {
  assert.equal(headingPathEqual(['A', 2], ['A', '2']), true)
  assert.equal(headingPathEqual(['A'], ['A', 'B']), false)
  assert.equal(headingPathEqual(['A', '', 'B'], ['A', 'B']), false)
})

test('stripHeadingPrefix removes only the repeated heading prefix', () => {
  assert.equal(stripHeadingPrefix('# A\n## B\n\nbody', ['A', 'B']), 'body')
  assert.equal(stripHeadingPrefix('body without heading', ['A']), 'body without heading')
})

test('dedupeOverlap trims only sufficiently long suffix-prefix overlap', () => {
  const overlap = 'x'.repeat(MIN_OVERLAP_CHARS)
  const result = dedupeOverlap([`alpha ${overlap}`, `${overlap} beta`])
  assert.deepEqual(result, [`alpha ${overlap}`, ' beta'])

  const short = 'abc'
  assert.deepEqual(dedupeOverlap([`left ${short}`, `${short} right`]), [`left ${short}`, `${short} right`])
})

test('expandCandidates fills same-section neighbors in chunk order', async () => {
  const rows = [
    row({ chunkIndex: 0, text: '# Section\n\nleft body' }),
    row({ chunkIndex: 1, text: '# Section\n\nhit body' }),
    row({ chunkIndex: 2, text: '# Section\n\nright body' }),
  ]
  const hit = candidate({ chunkIndex: 1, pageContent: '# Section\n\nhit body' })

  const { candidates, expansionTrace } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: { windowN: 1, maxExpandedTokens: 1200 },
    env: {},
  })

  assert.equal(candidates.length, 1)
  // Expansion returns a new object; input candidate must stay untouched.
  assert.notEqual(candidates[0], hit)
  assert.equal(hit.pageContent, '# Section\n\nhit body')
  assert.equal(candidates[0].pageContent, '# Section\n\nleft body\n\nhit body\n\nright body')
  assert.deepEqual(candidates[0].metadata.neighborChunkIds, ['c0', 'c2'])
  assert.equal(candidates[0].metadata.expandedFrom, 'c1')
  assert.equal(expansionTrace.enabled, true)
  assert.deepEqual(expansionTrace.perHit[0].neighborChunkIds, ['c0', 'c2'])
  assert.equal(expansionTrace.perHit[0].expandFailed, false)
})

test('expandCandidates includes sibling subsections under the same parent heading', async () => {
  const rows = [
    row({
      chunkIndex: 0,
      headingPath: ['Guide', 'Key Decisions', '1. Visibility'],
      text: '# Guide\n## Key Decisions\n### 1. Visibility\n\nfirst answer point',
    }),
    row({
      chunkIndex: 1,
      headingPath: ['Guide', 'Key Decisions', '2. Constraints'],
      text: '# Guide\n## Key Decisions\n### 2. Constraints\n\nhit answer point',
    }),
    row({
      chunkIndex: 2,
      headingPath: ['Guide', 'Key Decisions', '3. Autonomy'],
      text: '# Guide\n## Key Decisions\n### 3. Autonomy\n\nthird answer point',
    }),
    row({
      chunkIndex: 3,
      headingPath: ['Guide', 'Other Section'],
      text: '# Guide\n## Other Section\n\nunrelated',
    }),
  ]
  const hit = candidate({
    chunkIndex: 1,
    headingPath: ['Guide', 'Key Decisions', '2. Constraints'],
    pageContent: '# Guide\n## Key Decisions\n### 2. Constraints\n\nhit answer point',
  })

  const { candidates, expansionTrace } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: { maxExpandedTokens: 1200 },
    env: {},
  })

  assert.match(candidates[0].pageContent, /### 1\. Visibility/)
  assert.match(candidates[0].pageContent, /first answer point/)
  assert.match(candidates[0].pageContent, /### 2\. Constraints/)
  assert.match(candidates[0].pageContent, /hit answer point/)
  assert.match(candidates[0].pageContent, /### 3\. Autonomy/)
  assert.match(candidates[0].pageContent, /third answer point/)
  assert.doesNotMatch(candidates[0].pageContent, /Other Section/)
  assert.deepEqual(candidates[0].metadata.neighborChunkIds, ['c0', 'c2'])
  assert.equal(expansionTrace.perHit[0].expansionMode, 'section')
})

test('expandCandidates stops at section boundaries', async () => {
  const rows = [
    row({ chunkIndex: 0, headingPath: ['Other'], text: '# Other\n\nother body' }),
    row({ chunkIndex: 1, headingPath: ['Section'], text: '# Section\n\nhit body' }),
    row({ chunkIndex: 2, headingPath: ['Other'], text: '# Other\n\nother body 2' }),
  ]
  const hit = candidate({ chunkIndex: 1, headingPath: ['Section'], pageContent: '# Section\n\nhit body' })

  const { candidates } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: { windowN: 1 },
    env: {},
  })

  assert.equal(candidates[0].pageContent, '# Section\n\nhit body')
  assert.deepEqual(candidates[0].metadata.neighborChunkIds, [])
})

test('expandCandidates keeps one heading prefix after merging three chunks', async () => {
  const rows = [
    row({ chunkIndex: 0, text: '# Section\n\nleft' }),
    row({ chunkIndex: 1, text: '# Section\n\nhit' }),
    row({ chunkIndex: 2, text: '# Section\n\nright' }),
  ]
  const hit = candidate({ chunkIndex: 1, pageContent: '# Section\n\nhit' })

  const { candidates } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: { windowN: 1 },
    env: {},
  })

  assert.equal((candidates[0].pageContent.match(/# Section/g) || []).length, 1)
})

test('expandCandidates trims overlap between adjacent bodies', async () => {
  const overlap = 'shared overlap text that is definitely long enough'
  const rows = [
    row({ chunkIndex: 0, text: `# Section\n\nleft ${overlap}` }),
    row({ chunkIndex: 1, text: `# Section\n\n${overlap} hit` }),
  ]
  const hit = candidate({ chunkIndex: 1, pageContent: `# Section\n\n${overlap} hit` })

  const { candidates } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: { windowN: 1 },
    env: {},
  })

  assert.equal(candidates[0].pageContent, `# Section\n\nleft ${overlap}\n\n hit`)
})

test('expandCandidates respects maxExpandedTokens while preserving hit body', async () => {
  const longLeft = 'L'.repeat(1200)
  const hitBody = 'hit'
  const rightBody = 'right'
  const rows = [
    row({ chunkIndex: 0, text: `# Section\n\n${longLeft}` }),
    row({ chunkIndex: 1, text: `# Section\n\n${hitBody}` }),
    row({ chunkIndex: 2, text: `# Section\n\n${rightBody}` }),
  ]
  const hit = candidate({ chunkIndex: 1, pageContent: `# Section\n\n${hitBody}` })

  const { candidates, expansionTrace } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: { windowN: 1, maxExpandedTokens: 2 },
    env: {},
  })

  assert.equal(candidates[0].pageContent.includes(hitBody), true)
  assert.equal(candidates[0].pageContent.includes(longLeft), false)
  assert.equal(candidates[0].pageContent.includes(rightBody), false)
  assert.equal(candidates[0].metadata.expansionTruncated, true)
  assert.equal(expansionTrace.perHit[0].truncated, true)
})

test('expandCandidates does not keep farther neighbors after a nearer neighbor is over budget', async () => {
  const tooLong = 'L'.repeat(1200)
  const rows = [
    row({ chunkIndex: 0, text: '# Section\n\nfar' }),
    row({ chunkIndex: 1, text: `# Section\n\n${tooLong}` }),
    row({ chunkIndex: 2, text: '# Section\n\nhit' }),
  ]
  const hit = candidate({ chunkIndex: 2, pageContent: '# Section\n\nhit' })

  const { candidates } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: { windowN: 2, maxExpandedTokens: 2 },
    env: {},
  })

  assert.equal(candidates[0].pageContent.includes('hit'), true)
  assert.equal(candidates[0].pageContent.includes(tooLong), false)
  assert.equal(candidates[0].pageContent.includes('far'), false)
  assert.deepEqual(candidates[0].metadata.neighborChunkIds, [])
})

test('expandCandidates can append query-matching chunks from the same note when enabled', async () => {
  const rows = [
    row({
      chunkIndex: 0,
      headingPath: ['Runtime', 'AgentLoop', 'Overview'],
      text: '# Runtime\n## AgentLoop\n### Overview\n\nAgentLoop.run 负责调度工具调用。',
    }),
    row({
      chunkIndex: 1,
      headingPath: ['Runtime', 'AgentLoop', 'Overview'],
      text: '# Runtime\n## AgentLoop\n### Overview\n\n核心循环会读取消息并决定下一步动作。',
    }),
    row({
      chunkIndex: 2,
      headingPath: ['Runtime', 'Other'],
      text: '# Runtime\n## Other\n\n这段只讨论无关的 UI 状态。',
    }),
    row({
      chunkIndex: 7,
      chunkId: 'overflow',
      headingPath: ['Memory', 'Context Overflow'],
      text: '# Memory\n## Context Overflow\n\n上下文溢出时会触发 compact，并把旧消息压缩成 summary。',
    }),
  ]
  const hit = candidate({
    chunkIndex: 0,
    headingPath: ['Runtime', 'AgentLoop', 'Overview'],
    pageContent: '# Runtime\n## AgentLoop\n### Overview\n\nAgentLoop.run 负责调度工具调用。',
  })

  const { candidates, expansionTrace } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: {
      query: 'AgentLoop.run 上下文溢出 怎么办 compact summary',
      noteLocalExpansion: true,
      noteLocalMaxRows: 2,
      maxExpandedTokens: 1200,
    },
    env: {},
  })

  assert.match(candidates[0].pageContent, /核心循环会读取消息/)
  assert.match(candidates[0].pageContent, /上下文溢出时会触发 compact/)
  assert.doesNotMatch(candidates[0].pageContent, /无关的 UI 状态/)
  assert.deepEqual(candidates[0].metadata.noteLocalChunkIds, ['overflow'])
  assert.equal(candidates[0].metadata.noteLocalExpansion, true)
  assert.deepEqual(expansionTrace.perHit[0].noteLocalChunkIds, ['overflow'])
})

test('expandCandidates skips note-local chunks with only generic query overlap', async () => {
  const rows = [
    row({ chunkIndex: 0, headingPath: ['A'], text: '# A\n\nhit' }),
    row({
      chunkIndex: 5,
      chunkId: 'generic',
      headingPath: ['B'],
      text: '# B\n\n这个工具怎么使用，需要先了解入口。',
    }),
    row({
      chunkIndex: 6,
      chunkId: 'permission',
      headingPath: ['C'],
      text: '# C\n\n权限系统有 default、plan、auto 三种模式。',
    }),
  ]
  const hit = candidate({ chunkIndex: 0, headingPath: ['A'], pageContent: '# A\n\nhit' })

  const { candidates } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: {
      query: '这个工具的权限是怎么分级的？有哪些模式？',
      noteLocalExpansion: true,
      noteLocalMaxRows: 2,
      maxExpandedTokens: 1200,
    },
    env: {},
  })

  assert.doesNotMatch(candidates[0].pageContent, /这个工具怎么使用/)
  assert.match(candidates[0].pageContent, /权限系统有 default/)
  assert.deepEqual(candidates[0].metadata.noteLocalChunkIds, ['permission'])
})

test('expandCandidates does not append distant note-local chunks by default', async () => {
  const rows = [
    row({ chunkIndex: 0, headingPath: ['A'], text: '# A\n\nhit' }),
    row({ chunkIndex: 5, chunkId: 'distant', headingPath: ['B'], text: '# B\n\ncompact summary answer' }),
  ]
  const hit = candidate({ chunkIndex: 0, headingPath: ['A'], pageContent: '# A\n\nhit' })

  const { candidates } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => rows,
    options: { query: 'compact summary answer', maxExpandedTokens: 1200 },
    env: {},
  })

  assert.doesNotMatch(candidates[0].pageContent, /compact summary answer/)
  assert.deepEqual(candidates[0].metadata.noteLocalChunkIds, [])
})

test('expandCandidates returns original candidates when disabled by option or env', async () => {
  const hit = candidate({ chunkIndex: 0 })
  const byOption = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => { throw new Error('should not load') },
    options: { expandContext: false },
    env: {},
  })
  assert.equal(byOption.candidates[0], hit)
  assert.equal(byOption.expansionTrace.enabled, false)

  const byEnv = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => { throw new Error('should not load') },
    options: {},
    env: { RAG_CONTEXT_EXPANSION_DISABLE: '1' },
  })
  assert.equal(byEnv.expansionTrace.enabled, false)
})

test('expandCandidates memoizes loadNoteChunks per note', async () => {
  const calls = []
  const rowsByNote = {
    a: [row({ noteId: 'a', chunkIndex: 0 }), row({ noteId: 'a', chunkIndex: 1 })],
    b: [row({ noteId: 'b', chunkIndex: 0 })],
  }
  const hits = [
    candidate({ noteId: 'a', chunkIndex: 0 }),
    candidate({ noteId: 'a', chunkIndex: 1 }),
    candidate({ noteId: 'b', chunkIndex: 0 }),
  ]

  await expandCandidates({
    candidates: hits,
    loadNoteChunks: async (noteId) => {
      calls.push(noteId)
      return rowsByNote[noteId]
    },
    options: { windowN: 1 },
    env: {},
  })

  assert.deepEqual(calls, ['a', 'b'])
})

test('expandCandidates records expandFailed and leaves hit unchanged on loader failure', async () => {
  const hit = candidate({ chunkIndex: 0, pageContent: '# Section\n\noriginal' })

  const { candidates, expansionTrace } = await expandCandidates({
    candidates: [hit],
    loadNoteChunks: async () => { throw new Error('db unavailable') },
    options: { windowN: 1 },
    env: {},
  })

  assert.equal(candidates[0].pageContent, '# Section\n\noriginal')
  assert.equal(expansionTrace.perHit[0].expandFailed, true)
  assert.match(expansionTrace.perHit[0].error, /db unavailable/)
})
