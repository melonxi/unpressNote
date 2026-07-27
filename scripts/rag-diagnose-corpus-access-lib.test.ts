import test from 'node:test'
import assert from 'node:assert/strict'

import {
  computeCoverage,
  corpusPreflight,
  extractLexicalAnchors,
  extractMechanicalKeywordQueries,
  keywordDecisionEligibility,
  normalizeIndexRows,
  paginateRenderedRows,
  parseB1bResponse,
  prepareReadNoteModel,
  retrieveKeywordWithPolicy,
  simulateReadNoteOracle,
  sourceRank,
} from './rag-diagnose-corpus-access-lib'

function row({
  noteId = 'n1',
  source = '[ObBase Eval] folder/note.md',
  chunkIndex,
  headingPath = ['Title'],
  text,
}: {
  noteId?: string
  source?: string
  chunkIndex: number
  headingPath?: string[]
  text: string
}) {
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

test('normalizeIndexRows preserves getContext citation metadata and sorts chunks', () => {
  const rows = normalizeIndexRows([
    row({ chunkIndex: 2, text: 'second' }),
    row({ chunkIndex: 1, text: 'first' }),
  ])

  assert.deepEqual(rows.map((item) => item.chunkIndex), [1, 2])
  assert.deepEqual(rows[0], {
    noteId: 'n1',
    source: '[ObBase Eval] folder/note.md',
    chunkIndex: 1,
    chunkId: 'n1:0001',
    headingPath: ['Title'],
    blockType: 'paragraph',
    contentHash: 'hash-1',
    text: 'first',
  })
})

test('prepareReadNoteModel removes adjacent chunk overlap and renders a heading once', () => {
  const overlap = '0123456789abcdefghijklmnopqrstuv'
  const model = prepareReadNoteModel([
    row({ chunkIndex: 0, text: `# Title\n\nleft-${overlap}` }),
    row({ chunkIndex: 1, text: `# Title\n\n${overlap}-right` }),
  ])
  const text = model.renderedRows.map((item) => item.content).join('')

  assert.equal((text.match(/# Title/g) || []).length, 1)
  assert.equal((text.match(new RegExp(overlap, 'g')) || []).length, 1)
  assert.match(text, /left-/)
  assert.match(text, /-right/)
})

test('duplicate heading labels receive distinct stable section ids', () => {
  const rows = [
    row({ chunkIndex: 0, headingPath: ['Repeated'], text: 'first' }),
    row({ chunkIndex: 1, headingPath: ['Other'], text: 'middle' }),
    row({ chunkIndex: 2, headingPath: ['Repeated'], text: 'last' }),
  ]
  const first = prepareReadNoteModel(rows)
  const second = prepareReadNoteModel(rows)

  assert.notEqual(first.sections[0].sectionId, first.sections[2].sectionId)
  assert.deepEqual(
    first.sections.map((section) => section.sectionId),
    second.sections.map((section) => section.sectionId),
  )
})

test('paginateRenderedRows can continue inside a chunk larger than one page', () => {
  const content = 'x'.repeat(7000)
  const model = prepareReadNoteModel([row({ chunkIndex: 0, headingPath: [], text: content })])
  const first = paginateRenderedRows(model.renderedRows, { maxChars: 6000 })
  const second = paginateRenderedRows(model.renderedRows, { maxChars: 6000, ...first.nextState })

  assert.equal(first.usedChars, 6000)
  assert.deepEqual(first.nextState, { startIndex: 0, charOffset: 6000 })
  assert.equal(second.usedChars, 1000)
  assert.equal(second.hasMore, false)
})

test('getContext oracle can recover answer points with a section jump under two follow-ups', () => {
  const rows = [
    row({ chunkIndex: 0, headingPath: ['Intro'], text: `# Intro\n\n${'x'.repeat(200)}` }),
    row({ chunkIndex: 1, headingPath: ['Target'], text: '# Target\n\nneedle-one and needle-two' }),
  ]
  const result = simulateReadNoteOracle(['needle-one', 'needle-two'], rows, {
    maxChars: 80,
    tocMaxChars: 40,
    maxFollowUps: 2,
  })

  assert.equal(result.oracleA0.score, 1)
  assert.equal(result.oracleA1.score, 1)
  assert.ok(result.actions.length <= 3)
  assert.ok(result.actions.some((action) => action.startsWith('section-')))
})

test('coverage normalization handles markdown and case', () => {
  const result = computeCoverage(['BGE-M3', 'index-profile.json'], '**bge-m3** and `index-profile.json`')
  assert.equal(result.score, 1)
})

test('mechanical keyword probes expose literal anchors without answer leakage', () => {
  const question = 'Phase 3有哪些子阶段？阈值是不是 0.6？'
  const anchors = extractLexicalAnchors(question)
  const queries = extractMechanicalKeywordQueries(question)

  assert.ok(anchors.includes('Phase 3'))
  assert.ok(anchors.includes('0.6'))
  assert.ok(queries.length >= 1 && queries.length <= 2)
  assert.match(queries.join(' '), /phase|0\.6/i)
})

test('keyword decision allows one lexical probe only for non-enough readiness', () => {
  assert.equal(keywordDecisionEligibility({
    readinessLabel: 'no_evidence',
    question: 'Phase 3 怎么处理？',
  }).eligible, true)
  assert.equal(keywordDecisionEligibility({
    readinessLabel: 'enough',
    question: 'Phase 3 怎么处理？',
  }).eligible, false)
})

test('keyword policy applies per-note diversity before final k', async () => {
  const candidates = [
    { metadata: { noteId: 'a', source: '[ObBase Eval] a.md' } },
    { metadata: { noteId: 'a', source: '[ObBase Eval] a.md' } },
    { metadata: { noteId: 'a', source: '[ObBase Eval] a.md' } },
    { metadata: { noteId: 'target', source: '[ObBase Eval] target.md' } },
  ]
  const result = await retrieveKeywordWithPolicy({
    query: 'needle',
    k: 3,
    maxPerNote: 2,
    keywordIndex: { bm25: { documents: new Map(candidates.map((_, index) => [index, {}])) } },
    retrieveKeywordCandidates: async ({ k }) => ({ candidates: candidates.slice(0, k), trace: {} }),
  })

  assert.deepEqual(result.candidates.map((item) => item.metadata?.noteId), ['a', 'a', 'target'])
  assert.equal(sourceRank(result.candidates, 'target.md'), 3)
})

test('corpus preflight rejects an incomplete index instead of producing a fake gate report', () => {
  const report = {
    config: { corpusNotes: 2 },
    records: [{ sourceRel: 'a.md' }, { sourceRel: 'b.md' }],
  }
  const incomplete = corpusPreflight({ rows: [row({ chunkIndex: 0, source: '[ObBase Eval] a.md', text: 'a' })], report })

  assert.equal(incomplete.complete, false)
  assert.deepEqual(incomplete.missingRequiredSources, ['b.md'])

  const complete = corpusPreflight({
    rows: [
      row({ chunkIndex: 0, source: '[ObBase Eval] a.md', text: 'a' }),
      row({ noteId: 'n2', chunkIndex: 0, source: '[ObBase Eval] b.md', text: 'b' }),
    ],
    report,
  })
  assert.equal(complete.complete, true)
})

test('B1b parser accepts fenced JSON and rejects empty probes', () => {
  assert.deepEqual(parseB1bResponse('```json\n{"queries":[{"terms":"Phase 3"}]}\n```'), ['Phase 3'])
  assert.throws(() => parseB1bResponse('{"queries":[]}'), /no usable terms/)
})
