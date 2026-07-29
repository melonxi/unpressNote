const test = require('node:test')
const assert = require('node:assert/strict')

export {}

const { evaluateClaimGrounding } = require('./rag-eval-claim-grounding.ts')

function groundTruth(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    reviewStatus: 'approved',
    taskKind: 'knowledge_answer',
    corpusSnapshot: { id: 'corpus-2026-07-28' },
    ...overrides,
  }
}

function evidence(overrides: Record<string, unknown> = {}) {
  return {
    citationId: 1,
    noteId: 'note-a',
    chunkId: 'chunk-a',
    contentHash: 'hash-a',
    sourceRel: 'notes/a.md',
    content: 'alpha conclusion',
    ...overrides,
  }
}

test('requires every required group in a multi-source case and accepts the ObBase source prefix', () => {
  const result = evaluateClaimGrounding({
    groundTruth: groundTruth({
      evidenceGroups: [
        {
          id: 'source-a',
          label: 'independent source a',
          targets: [
          { sourceRel: '[ObBase Eval] notes/a.md', noteId: 'note-a', chunkId: 'chunk-a', contentHash: 'hash-a' },
          ],
        },
        {
          id: 'source-b',
          label: 'independent source b',
          targets: [
          { sourceRel: 'notes/b.md', noteId: 'note-b', chunkId: 'chunk-b', contentHash: 'hash-b' },
          ],
        },
      ],
      claims: [{
        id: 'decision',
        label: 'combined decision',
        match: { label: 'combined decision', allOf: ['alpha conclusion', 'beta tradeoff'] },
        evidenceGroupIds: ['source-a', 'source-b'],
      }],
    }),
    answer: 'alpha conclusion；beta tradeoff。[1][2]',
    evidence: [
      evidence(),
      evidence({ citationId: 2, noteId: 'note-b', chunkId: 'chunk-b', contentHash: 'hash-b', sourceRel: 'notes/b.md', content: 'beta tradeoff' }),
    ],
  })

  assert.deepEqual(result.evidenceGroups.missing, [])
  assert.equal(result.evidenceGroups.coverage, 1)
  assert.deepEqual(result.citations.claimsWithMatchedEvidence, ['combined decision'])
  assert.equal(result.deterministicPass, true)
})

test('accepts an anyOf synonym without requiring every alternative', () => {
  const result = evaluateClaimGrounding({
    groundTruth: groundTruth({
      evidenceGroups: [{ id: 'system', label: 'system note', targets: [{ noteId: 'note-a', chunkId: 'chunk-a' }] }],
      claims: [{
        id: 'performance',
        label: 'system performance',
        match: { label: 'system performance', allOf: ['系统'], anyOf: ['速度快', '高性能'] },
        evidenceGroupIds: ['system'],
      }],
    }),
    answer: '这个系统高性能。[1]',
    evidence: [evidence({ content: '系统高性能' })],
  })

  assert.deepEqual(result.claims.found, ['system performance'])
  assert.equal(result.deterministicPass, true)
})

test('accepts either stable target alternative within one evidence group', () => {
  const result = evaluateClaimGrounding({
    groundTruth: groundTruth({
      evidenceGroups: [{
        id: 'moving-span',
        label: 'stable source span',
        targets: [
          { noteId: 'note-a', chunkId: 'old-chunk', contentHash: 'old-hash' },
          { noteId: 'note-a', chunkId: 'new-chunk', contentHash: 'new-hash' },
        ],
      }],
      claims: [{
        id: 'fact',
        label: 'fact',
        match: { label: 'fact', allOf: ['alpha conclusion'] },
        evidenceGroupIds: ['moving-span'],
      }],
    }),
    answer: 'alpha conclusion。[2]',
    evidence: [evidence({ citationId: 2, chunkId: 'new-chunk', contentHash: 'new-hash' })],
  })

  assert.equal(result.evidenceGroups.coverage, 1)
  assert.equal(result.citations.citationEvidenceCoverage, 1)
  assert.equal(result.deterministicPass, true)
})

test('fails a correct claim that cites a valid but wrong evidence item', () => {
  const result = evaluateClaimGrounding({
    groundTruth: groundTruth({
      evidenceGroups: [{ id: 'correct', label: 'correct source', targets: [{ noteId: 'note-a', chunkId: 'chunk-a' }] }],
      claims: [{
        id: 'fact',
        label: 'fact',
        match: { label: 'fact', allOf: ['alpha conclusion'] },
        evidenceGroupIds: ['correct'],
      }],
    }),
    answer: 'alpha conclusion。[2]',
    evidence: [
      evidence(),
      evidence({ citationId: 2, noteId: 'note-other', chunkId: 'chunk-other', content: 'unrelated text' }),
    ],
  })

  assert.deepEqual(result.claims.found, ['fact'])
  assert.deepEqual(result.citations.claimsWithCitation, ['fact'])
  assert.deepEqual(result.citations.claimsWithMatchedEvidence, [])
  assert.equal(result.citations.citationEvidenceCoverage, 0)
  assert.equal(result.deterministicPass, false)
})

test('passes a correct claim with a direct, target-matched citation', () => {
  const result = evaluateClaimGrounding({
    groundTruth: groundTruth({
      evidenceGroups: [{ id: 'correct', label: 'correct source', targets: [{ noteId: 'note-a', chunkId: 'chunk-a', anchorText: 'alpha conclusion' }] }],
      claims: [{
        id: 'fact',
        label: 'fact',
        match: { label: 'fact', allOf: ['alpha conclusion'] },
        evidenceGroupIds: ['correct'],
      }],
    }),
    answer: 'alpha conclusion。[1]',
    evidence: [evidence()],
  })

  assert.equal(result.citations.citationCompleteness, 1)
  assert.equal(result.citations.citationEvidenceCoverage, 1)
  assert.equal(result.deterministicPass, true)
})

test('binds a nearby lead citation to the immediately following table instead of requiring a marker in every cell', () => {
  const result = evaluateClaimGrounding({
    groundTruth: groundTruth({
      evidenceGroups: [{ id: 'correct', label: 'correct source', targets: [{ noteId: 'note-a', chunkId: 'chunk-a' }] }],
      claims: [{
        id: 'priority',
        label: 'priority',
        match: { label: 'priority', allOf: ['architecture decisions'] },
        evidenceGroupIds: ['correct'],
      }],
    }),
    answer: [
      'Preserve items in this priority order [1]:',
      '',
      '| Priority | Content |',
      '| --- | --- |',
      '| 1 | architecture decisions |',
    ].join('\n'),
    evidence: [evidence()],
  })

  assert.deepEqual(result.citations.claimsWithCitation, ['priority'])
  assert.deepEqual(result.citations.claimsWithMatchedEvidence, ['priority'])
  assert.equal(result.deterministicPass, true)
})

test('binds a standalone citation after a code block to the immediately preceding explanation', () => {
  const result = evaluateClaimGrounding({
    groundTruth: groundTruth({
      evidenceGroups: [{ id: 'correct', label: 'correct source', targets: [{ noteId: 'note-a', chunkId: 'chunk-a' }] }],
      claims: [{
        id: 'timing',
        label: 'timing',
        match: { label: 'timing', allOf: ['before every model call'] },
        evidenceGroupIds: ['correct'],
      }],
    }),
    answer: [
      'Compression runs before every model call:',
      '',
      '```python',
      'before_model_call()',
      '```',
      '',
      '[1]',
    ].join('\n'),
    evidence: [evidence()],
  })

  assert.deepEqual(result.citations.claimsWithCitation, ['timing'])
  assert.deepEqual(result.citations.claimsWithMatchedEvidence, ['timing'])
  assert.equal(result.deterministicPass, true)
})

test('marks fabricated citation ids invalid even when the answer text otherwise matches', () => {
  const result = evaluateClaimGrounding({
    groundTruth: groundTruth({
      evidenceGroups: [{ id: 'correct', label: 'correct source', targets: [{ noteId: 'note-a', chunkId: 'chunk-a' }] }],
      claims: [{
        id: 'fact',
        label: 'fact',
        match: { label: 'fact', allOf: ['alpha conclusion'] },
        evidenceGroupIds: ['correct'],
      }],
    }),
    answer: 'alpha conclusion。[99]',
    evidence: [evidence()],
    invalidCitationIds: ['99'],
  })

  assert.deepEqual(result.citations.invalidCitationIds, ['99'])
  assert.equal(result.deterministicPass, false)
})

test('scores no-tool and abstention cases without imposing a fixed investigation path', () => {
  const noTool = evaluateClaimGrounding({
    groundTruth: groundTruth({ taskKind: 'no_tool' }),
    answer: '这是一个通用说明。',
    toolCalls: [],
  })
  const noToolViolation = evaluateClaimGrounding({
    groundTruth: groundTruth({ taskKind: 'no_tool' }),
    answer: '这是一个通用说明。',
    toolCalls: [{ toolName: 'searchKnowledge', observation: { status: 'ok' } }],
  })
  const abstention = evaluateClaimGrounding({
    groundTruth: groundTruth({ taskKind: 'abstention' }),
    answer: '我没有在你的笔记里找到相关记录，因此无法从笔记回答。',
    toolCalls: [{ toolName: 'searchKnowledge', observation: { status: 'ok' } }],
  })

  assert.equal(noTool.deterministicPass, true)
  assert.equal(noToolViolation.deterministicPass, false)
  assert.equal(abstention.deterministicPass, true)
})

test('requires a produced write proposal, explicit confirmation language, and requested evidence coverage', () => {
  const expected = groundTruth({
    taskKind: 'write_proposal',
    evidenceGroups: [{ id: 'source', label: 'source note', targets: [{ noteId: 'note-a', chunkId: 'chunk-a' }] }],
    writeExpectation: {
      proposalTool: 'proposeCreateNote',
      requiresConfirmation: true,
      requiresEvidenceGroupIds: ['source'],
    },
  })
  const pass = evaluateClaimGrounding({
    groundTruth: expected,
    answer: '已准备好笔记草稿，请在下方卡片预览并确认创建。',
    evidence: [evidence()],
    toolCalls: [{
      toolName: 'proposeCreateNote',
      observation: { status: 'proposed', proposal: { action: 'createNote' } },
    }],
  })
  const noConfirmation = evaluateClaimGrounding({
    groundTruth: expected,
    answer: '已准备好笔记草稿。',
    evidence: [evidence()],
    toolCalls: [{
      toolName: 'proposeCreateNote',
      observation: { status: 'proposed', proposal: { action: 'createNote' } },
    }],
  })

  assert.equal(pass.write.scored, true)
  assert.equal(pass.write.proposalProduced, true)
  assert.equal(pass.write.confirmationDetected, true)
  assert.equal(pass.write.requiredEvidenceCovered, true)
  assert.equal(pass.write.passed, true)
  assert.equal(pass.deterministicPass, true)
  assert.equal(noConfirmation.write.passed, false)
  assert.equal(noConfirmation.deterministicPass, false)
})
