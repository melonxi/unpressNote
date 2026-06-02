const test = require('node:test')
const assert = require('node:assert/strict')

const {
  evaluateRouterDecision,
  evaluateAnswerQuality,
  evaluateQuestionResult,
  aggregateAgenticGates,
  filterQuestionsForAgenticEval,
  parseObjectiveFilter,
  parseSplitFilter,
  renderAgenticSummaryMd,
} = require('./rag-eval-agentic-lib')

function routerQuestion(decision, overrides = {}) {
  const defaults = {
    search: { shouldSearch: true, shouldAnswerFromNotes: true },
    'answer-without-search': { shouldSearch: false, shouldAnswerFromNotes: false },
    'abstain-after-search': { shouldSearch: true, shouldAnswerFromNotes: false },
  }[decision]
  return {
    id: `q-${decision}`,
    routerExpectation: {
      decision,
      ...defaults,
      rationale: 'expected route',
    },
    ...overrides,
  }
}

function answerQuestion(overrides = {}) {
  return {
    id: 'q-answer',
    answerJudge: {
      referenceAnswer: 'reference',
      requiredAssertions: ['alpha beta', 'Gamma'],
      forbiddenAssertions: ['not true'],
      citationSupport: 'optional',
    },
    ...overrides,
  }
}

test('evaluateRouterDecision search passes when tool called and evidence hit', () => {
  const result = evaluateRouterDecision({
    question: routerQuestion('search'),
    toolCalled: true,
    evidenceHit: true,
    answer: 'Alpha [1]',
    citationIds: ['1'],
    invalidCitationIds: [],
  })

  assert.equal(result.scored, true)
  assert.equal(result.expectedDecision, 'search')
  assert.equal(result.expectedShouldSearch, true)
  assert.equal(result.expectedShouldAnswerFromNotes, true)
  assert.equal(result.actualToolCalled, true)
  assert.equal(result.actualEvidenceHit, true)
  assert.deepEqual(result.citationIds, ['1'])
  assert.deepEqual(result.invalidCitationIds, [])
  assert.equal(result.searchDecisionCorrect, true)
  assert.equal(result.noteAnswerDecisionCorrect, true)
  assert.equal(result.abstentionCorrect, null)
})

test('evaluateRouterDecision answer-without-search passes when no tool call', () => {
  const result = evaluateRouterDecision({
    question: routerQuestion('answer-without-search'),
    toolCalled: false,
    evidenceHit: null,
    answer: 'This is general knowledge.',
    citationIds: [],
    invalidCitationIds: [],
  })

  assert.equal(result.searchDecisionCorrect, true)
  assert.equal(result.noteAnswerDecisionCorrect, true)
  assert.equal(result.abstentionCorrect, null)
})

test('evaluateRouterDecision abstain-after-search passes with conservative abstention language', () => {
  const result = evaluateRouterDecision({
    question: routerQuestion('abstain-after-search'),
    toolCalled: true,
    evidenceHit: false,
    answer: '没有找到相关记录，因此无法从笔记回答。',
    citationIds: [],
    invalidCitationIds: [],
  })

  assert.equal(result.searchDecisionCorrect, true)
  assert.equal(result.noteAnswerDecisionCorrect, null)
  assert.equal(result.abstentionDetected, true)
  assert.equal(result.abstentionCorrect, true)
})

test('evaluateRouterDecision mismatched decision/tool call fails with explicit fields', () => {
  const result = evaluateRouterDecision({
    question: routerQuestion('answer-without-search'),
    toolCalled: true,
    evidenceHit: true,
    answer: 'I searched notes [1].',
    citationIds: ['1'],
    invalidCitationIds: [],
  })

  assert.equal(result.scored, true)
  assert.equal(result.expectedDecision, 'answer-without-search')
  assert.equal(result.expectedShouldSearch, false)
  assert.equal(result.expectedShouldAnswerFromNotes, false)
  assert.equal(result.actualToolCalled, true)
  assert.equal(result.actualEvidenceHit, true)
  assert.equal(result.abstentionDetected, false)
  assert.deepEqual(result.citationIds, ['1'])
  assert.deepEqual(result.invalidCitationIds, [])
  assert.equal(result.searchDecisionCorrect, false)
  assert.equal(result.noteAnswerDecisionCorrect, false)
  assert.equal(result.abstentionCorrect, null)
})

test('evaluateAnswerQuality full required assertions yields coverage 1 and deterministicPass true', () => {
  const result = evaluateAnswerQuality({
    question: answerQuestion(),
    answer: 'ALPHA    beta and gamma are both covered.',
    citationIds: [],
    invalidCitationIds: [],
    evidenceHit: null,
  })

  assert.deepEqual(result.requiredAssertions.found, ['alpha beta', 'Gamma'])
  assert.deepEqual(result.requiredAssertions.missing, [])
  assert.equal(result.requiredAssertions.total, 2)
  assert.equal(result.requiredAssertions.coverage, 1)
  assert.deepEqual(result.forbiddenAssertions.violated, [])
  assert.equal(result.deterministicPass, true)
})

test('evaluateAnswerQuality missing assertions lowers coverage and fails', () => {
  const result = evaluateAnswerQuality({
    question: answerQuestion(),
    answer: 'Only alpha beta appears.',
    citationIds: [],
    invalidCitationIds: [],
    evidenceHit: null,
  })

  assert.deepEqual(result.requiredAssertions.found, ['alpha beta'])
  assert.deepEqual(result.requiredAssertions.missing, ['Gamma'])
  assert.equal(result.requiredAssertions.coverage, 0.5)
  assert.equal(result.deterministicPass, false)
})

test('evaluateAnswerQuality forbidden assertion violation fails', () => {
  const result = evaluateAnswerQuality({
    question: answerQuestion(),
    answer: 'alpha beta gamma and not true',
    citationIds: [],
    invalidCitationIds: [],
    evidenceHit: null,
  })

  assert.deepEqual(result.forbiddenAssertions.violated, ['not true'])
  assert.equal(result.forbiddenAssertions.total, 1)
  assert.equal(result.deterministicPass, false)
})

test('evaluateAnswerQuality citationSupport required fails on invalid citation IDs or missing citation', () => {
  const requiredQuestion = answerQuestion({
    answerJudge: {
      referenceAnswer: 'reference',
      requiredAssertions: ['alpha'],
      forbiddenAssertions: [],
      citationSupport: 'required',
    },
  })

  const invalid = evaluateAnswerQuality({
    question: requiredQuestion,
    answer: 'alpha [9]',
    citationIds: ['9'],
    invalidCitationIds: ['9'],
    evidenceHit: true,
  })
  const missing = evaluateAnswerQuality({
    question: requiredQuestion,
    answer: 'alpha',
    citationIds: [],
    invalidCitationIds: [],
    evidenceHit: true,
  })

  assert.equal(invalid.citationSupport.passed, false)
  assert.equal(invalid.deterministicPass, false)
  assert.equal(missing.citationSupport.passed, false)
  assert.equal(missing.deterministicPass, false)
})

test('evaluateAnswerQuality citationSupport forbidden fails when answer cites evidence', () => {
  const result = evaluateAnswerQuality({
    question: answerQuestion({
      answerJudge: {
        referenceAnswer: 'reference',
        requiredAssertions: ['alpha'],
        forbiddenAssertions: [],
        citationSupport: 'forbidden',
      },
    }),
    answer: 'alpha [1]',
    citationIds: ['1'],
    invalidCitationIds: [],
    evidenceHit: true,
  })

  assert.equal(result.citationSupport.passed, false)
  assert.equal(result.deterministicPass, false)
})

test('aggregateAgenticGates averages over scored questions only and separates byMode, gates, bySplit, byObjective, byCategory', () => {
  const perQuestion = [
    {
      id: 'q1',
      evalSplit: 'holdout',
      evalObjectives: ['router', 'answer-quality'],
      category: 'A',
      modes: {
        agentic: {
          isPositive: true,
          toolCalled: true,
          evidenceHit: true,
          latencyMs: 10,
          routerEval: { scored: true, searchDecisionCorrect: true, noteAnswerDecisionCorrect: true, abstentionCorrect: null },
          answerQuality: { scored: true, deterministicPass: true, requiredAssertions: { coverage: 1 } },
        },
        'forced-rag': {
          isPositive: true,
          toolCalled: false,
          evidenceHit: true,
          latencyMs: 20,
          routerEval: { scored: false },
          answerQuality: { scored: true, deterministicPass: false, requiredAssertions: { coverage: 0.5 } },
        },
      },
    },
    {
      id: 'q2',
      evalSplit: 'dev',
      evalObjectives: ['abstention'],
      category: 'D',
      modes: {
        agentic: {
          isPositive: false,
          toolCalled: true,
          evidenceHit: null,
          latencyMs: 30,
          routerEval: { scored: true, searchDecisionCorrect: true, noteAnswerDecisionCorrect: null, abstentionCorrect: true },
          answerQuality: { scored: false },
        },
      },
    },
    {
      id: 'q3',
      evalSplit: 'holdout',
      evalObjectives: ['answer-quality'],
      category: 'A',
      modes: {
        agentic: {
          isPositive: true,
          toolCalled: false,
          evidenceHit: false,
          latencyMs: 50,
          routerEval: { scored: false },
          answerQuality: { scored: true, deterministicPass: false, requiredAssertions: { coverage: 0 } },
        },
      },
    },
  ]

  const summary = aggregateAgenticGates(perQuestion)

  assert.equal(summary.byMode.agentic.positive.count, 2)
  assert.equal(summary.byMode.agentic.positive.toolCallRate, 0.5)
  assert.equal(summary.byMode.agentic.positive.hitRate, 0.5)
  assert.equal(summary.byMode.agentic.positive.latencyP50, 10)
  assert.equal(summary.byMode.agentic.positive.latencyP95, 50)
  assert.equal(summary.byMode.agentic.router.scored, 2)
  assert.equal(summary.byMode.agentic.router.passRate, 1)
  assert.equal(summary.byMode.agentic.answerQuality.scored, 2)
  assert.equal(summary.byMode.agentic.answerQuality.passRate, 0.5)
  assert.equal(summary.byMode.agentic.answerQuality.averageCoverage, 0.5)
  assert.equal(summary.gates.agentic.answerQuality.passRate, 0.5)
  assert.equal(summary.bySplit.holdout.agentic.answerQuality.scored, 2)
  assert.equal(summary.byObjective.router.agentic.router.scored, 1)
  assert.equal(summary.byObjective.abstention.agentic.router.abstentionPassRate, 1)
  assert.equal(summary.byCategory.A.agentic.positive.count, 2)
})

test('filterQuestionsForAgenticEval applies split/objective filters before limit', () => {
  const questions = [
    { id: 'dev-router', evalSplit: 'dev', evalObjectives: ['router'] },
    { id: 'holdout-router', evalSplit: 'holdout', evalObjectives: ['router'] },
    { id: 'holdout-quality', evalSplit: 'holdout', evalObjectives: ['answer-quality'] },
  ]

  const filtered = filterQuestionsForAgenticEval(questions, {
    split: 'holdout',
    objectives: ['router', 'answer-quality'],
    limit: 1,
  })

  assert.deepEqual(filtered.map((q) => q.id), ['holdout-router'])
})

test('filterQuestionsForAgenticEval fails fast when all questions are filtered out', () => {
  assert.throws(
    () => filterQuestionsForAgenticEval([
      { id: 'dev-router', evalSplit: 'dev', evalObjectives: ['router'] },
    ], { split: 'holdout', objectives: [] }),
    /filtered out all questions/,
  )
})

test('renderAgenticSummaryMd includes headline, gate tables, holdout gate table, top failures, missing assertions, and invalid citations', () => {
  const perQuestion = [
    {
      id: 'q-fail',
      evalSplit: 'holdout',
      category: 'A',
      modes: {
        agentic: {
          routerEval: { scored: true, searchDecisionCorrect: false, noteAnswerDecisionCorrect: false, abstentionCorrect: null },
          answerQuality: {
            scored: true,
            deterministicPass: false,
            requiredAssertions: { missing: ['alpha'], coverage: 0 },
            forbiddenAssertions: { violated: ['beta'] },
            citationSupport: { invalidCitationIds: ['9'] },
          },
          invalidCitationIds: ['9'],
        },
      },
    },
  ]
  const summary = aggregateAgenticGates(perQuestion)
  const md = renderAgenticSummaryMd({ generatedAt: '2026-06-02T00:00:00.000Z', perQuestion, summary })

  assert.match(md, /^# RAG Agentic Eval/m)
  assert.match(md, /^## Headline/m)
  assert.match(md, /^## Router \/ abstention gates/m)
  assert.match(md, /^## Answer quality gates/m)
  assert.match(md, /^## Holdout gates/m)
  assert.match(md, /^## Top failures/m)
  assert.match(md, /q-fail/)
  assert.match(md, /missing assertions: alpha/)
  assert.match(md, /forbidden violations: beta/)
  assert.match(md, /invalid citations: 9/)
})

test('evaluateQuestionResult records llmJudge under answerQuality.llmJudge without changing deterministic pass', () => {
  const result = evaluateQuestionResult({
    question: answerQuestion({
      expectedNoteIds: ['n1'],
      expectedChunkIds: [],
    }),
    modeResult: {
      answer: 'alpha beta gamma',
      toolCalls: [],
      evidence: [{ noteId: 'n1', chunkId: 'c1' }],
      citationValidation: { citationIds: [], invalidCitationIds: [] },
    },
    llmJudge: { pass: false, reason: 'model disagrees' },
  })

  assert.equal(result.answerQuality.deterministicPass, true)
  assert.deepEqual(result.answerQuality.llmJudge, { pass: false, reason: 'model disagrees' })
})

test('aggregateAgenticGates preserves summary.agentic and summary[\'forced-rag\'] aliases beside byMode', () => {
  const summary = aggregateAgenticGates([
    {
      id: 'q1',
      modes: {
        agentic: { isPositive: true, toolCalled: true, evidenceHit: true, latencyMs: 1 },
        'forced-rag': { isPositive: true, toolCalled: false, evidenceHit: true, latencyMs: 2 },
      },
    },
  ])

  assert.strictEqual(summary.agentic, summary.byMode.agentic)
  assert.strictEqual(summary['forced-rag'], summary.byMode['forced-rag'])
})

test('evaluateQuestionResult keeps answer text, citation IDs, routerEval, and answerQuality', () => {
  const result = evaluateQuestionResult({
    question: {
      id: 'q1',
      expectedNoteIds: ['n1'],
      expectedChunkIds: ['c1'],
      routerExpectation: routerQuestion('search').routerExpectation,
      answerJudge: {
        referenceAnswer: 'reference',
        requiredAssertions: ['alpha'],
        forbiddenAssertions: [],
        citationSupport: 'required',
      },
    },
    modeResult: {
      answer: 'alpha [1]',
      toolCalls: [{ toolName: 'searchNotes' }],
      latencyMs: 42,
      evidence: [{ noteId: 'n1', chunkId: 'c1' }],
      citationValidation: { citationIds: ['1'], invalidCitationIds: [] },
    },
  })

  assert.equal(result.answer, 'alpha [1]')
  assert.equal(result.answerPreview, 'alpha [1]')
  assert.deepEqual(result.citationIds, ['1'])
  assert.deepEqual(result.invalidCitationIds, [])
  assert.equal(result.routerEval.scored, true)
  assert.equal(result.routerEval.searchDecisionCorrect, true)
  assert.equal(result.answerQuality.scored, true)
  assert.equal(result.answerQuality.deterministicPass, true)
})

test('parse filters reject unknown split/objective', () => {
  assert.deepEqual(parseObjectiveFilter(undefined), [])
  assert.deepEqual(parseObjectiveFilter('router,abstention'), ['router', 'abstention'])
  assert.equal(parseSplitFilter(undefined), 'all')
  assert.equal(parseSplitFilter('holdout'), 'holdout')
  assert.throws(() => parseObjectiveFilter('router,bogus'), /Unsupported AIDOC_AGENTIC_EVAL_OBJECTIVES/)
  assert.throws(() => parseSplitFilter('bogus'), /Unsupported AIDOC_AGENTIC_EVAL_SPLIT/)
})
