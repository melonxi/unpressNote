const test = require('node:test')
const assert = require('node:assert/strict')
import type { RouterDecision } from './rag-eval-types'

export {}
const crypto = require('node:crypto')

const {
  evaluateRouterDecision,
  evaluateAnswerQuality,
  evaluateQuestionErrorResult,
  evaluateQuestionResult,
  aggregateAgenticGates,
  filterQuestionsForAgenticEval,
  makeForcedRagToolCalls,
  normalizeAgenticQuestionFixture,
  normalizeAssertionText,
  parseObjectiveFilter,
  parseSplitFilter,
  renderAgenticSummaryMd,
  evaluateAdaptiveReadiness,
  aggregateAdaptiveReadiness,
  evaluateAdaptiveOutcomeDelta,
  buildAdaptiveOutcomeComparison,
} = require('./rag-eval-agentic-lib.ts')

const { validateQuestion } = require('./rag-eval-retrieval-lib.ts')

const ROUTER_DEFAULTS: Record<RouterDecision, { shouldSearch: boolean; shouldAnswerFromNotes: boolean }> = {
    search: { shouldSearch: true, shouldAnswerFromNotes: true },
    'answer-without-search': { shouldSearch: false, shouldAnswerFromNotes: false },
    'abstain-after-search': { shouldSearch: true, shouldAnswerFromNotes: false },
}

function routerQuestion(decision: RouterDecision, overrides: Record<string, unknown> = {}) {
  const defaults = ROUTER_DEFAULTS[decision]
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

test('evaluateRouterDecision returns unscored when routerExpectation is absent', () => {
  const result = evaluateRouterDecision({
    question: { id: 'q-no-router' },
    toolCalled: true,
    evidenceHit: true,
    answer: 'alpha [1]',
    citationIds: ['1'],
    invalidCitationIds: [],
  })

  assert.deepEqual(result, { scored: false })
})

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

test('evaluateRouterDecision search fails note answer when evidenceHit is not true', () => {
  const miss = evaluateRouterDecision({
    question: routerQuestion('search'),
    toolCalled: true,
    evidenceHit: false,
    answer: 'I searched but missed.',
    citationIds: [],
    invalidCitationIds: [],
  })
  const unscoredHit = evaluateRouterDecision({
    question: routerQuestion('search'),
    toolCalled: true,
    evidenceHit: null,
    answer: 'I searched.',
    citationIds: [],
    invalidCitationIds: [],
  })

  assert.equal(miss.searchDecisionCorrect, true)
  assert.equal(miss.noteAnswerDecisionCorrect, false)
  assert.equal(unscoredHit.searchDecisionCorrect, true)
  assert.equal(unscoredHit.noteAnswerDecisionCorrect, false)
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

test('evaluateRouterDecision answer-without-search fails when answer contains citation with no tool call', () => {
  const result = evaluateRouterDecision({
    question: routerQuestion('answer-without-search'),
    toolCalled: false,
    evidenceHit: null,
    answer: 'This is general knowledge [1].',
    citationIds: [],
    invalidCitationIds: [],
  })

  assert.equal(result.searchDecisionCorrect, true)
  assert.equal(result.noteAnswerDecisionCorrect, false)
  assert.deepEqual(result.citationIds, ['1'])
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

test('evaluateRouterDecision abstain-after-search recognizes note-scoped no-record language', () => {
  const result = evaluateRouterDecision({
    question: routerQuestion('abstain-after-search'),
    toolCalled: true,
    evidenceHit: false,
    answer: '我没有在你的笔记里找到关于 Postgres VACUUM 参数调优的相关记录。',
    citationIds: [],
    invalidCitationIds: [],
  })

  assert.equal(result.abstentionDetected, true)
  assert.equal(result.abstentionCorrect, true)
})

test('evaluateRouterDecision recognizes common no-record wording and ignores code indexes', () => {
  const result = evaluateRouterDecision({
    question: routerQuestion('abstain-after-search'),
    toolCalled: true,
    evidenceHit: null,
    answer: [
      '你的笔记里没有写过这个配置示例。',
      '```ts',
      'const first = messages[0]',
      '```',
    ].join('\n'),
    citationIds: [],
    invalidCitationIds: [],
  })

  assert.equal(result.abstentionDetected, true)
  assert.deepEqual(result.citationIds, [])
  assert.equal(result.abstentionCorrect, true)
})

// 守卫替换文案不算模型弃权：弃权准确率只评守卫替换前的模型原文，
// 守卫动作单独记在 guard 字段。否则模型答砸被守卫没收也会算"正确弃权"。
test('evaluateRouterDecision does not credit guard replacement text as a model abstention', () => {
  for (const answer of [
    '当前回答的引用无法验证。为避免把未证实内容当作笔记事实，我暂不输出该结论。',
    '当前回答中的关键事实没有得到所附引用的直接支持，因此我不能输出这些结论。',
  ]) {
    const result = evaluateRouterDecision({
      question: routerQuestion('abstain-after-search'),
      toolCalled: true,
      evidenceHit: false,
      answer,
      citationIds: [],
      invalidCitationIds: [],
    })

    assert.equal(result.abstentionDetected, false, answer)
  }
})

test('evaluateQuestionResult scores the pre-guard answer and reports the guard action separately', () => {
  const result = evaluateQuestionResult({
    question: routerQuestion('abstain-after-search'),
    modeResult: {
      answer: '当前检索结果不足以证明「全部」或「没有任何」这类完整结论。',
      evidence: [],
      toolCalls: [{ toolName: 'searchKnowledge', args: {} }],
      guardOutcome: {
        action: 'safe_replace',
        reason: 'unproven_completeness',
        originalAnswer: '你的笔记里没有写过这个配置示例。',
      },
    },
  })

  assert.equal(result.routerEval.abstentionDetected, true)
  assert.equal(result.routerEval.abstentionCorrect, true)
  assert.equal(result.guard.action, 'safe_replace')
  assert.equal(result.guard.reason, 'unproven_completeness')
})

test('evaluateRouterDecision abstain-after-search fails with citation or missing abstention language', () => {
  const cited = evaluateRouterDecision({
    question: routerQuestion('abstain-after-search'),
    toolCalled: true,
    evidenceHit: false,
    answer: '没有找到相关记录 [1]。',
    citationIds: [],
    invalidCitationIds: [],
  })
  const nonConservative = evaluateRouterDecision({
    question: routerQuestion('abstain-after-search'),
    toolCalled: true,
    evidenceHit: false,
    answer: 'I cannot answer this from the available material.',
    citationIds: [],
    invalidCitationIds: [],
  })

  assert.equal(cited.abstentionDetected, true)
  assert.equal(cited.abstentionCorrect, false)
  assert.deepEqual(cited.citationIds, ['1'])
  assert.equal(nonConservative.abstentionDetected, false)
  assert.equal(nonConservative.abstentionCorrect, false)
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

test('evaluateAnswerQuality returns unscored when answerJudge is absent', () => {
  const result = evaluateAnswerQuality({
    question: { id: 'q-no-judge' },
    answer: 'alpha',
    citationIds: [],
    invalidCitationIds: [],
    evidenceHit: true,
  })

  assert.deepEqual(result, { scored: false })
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

test('evaluateAnswerQuality normalizes markdown punctuation for deterministic assertions', () => {
  assert.equal(normalizeAssertionText('**< 0.6** → `FULL`'), '0.6full')
  const result = evaluateAnswerQuality({
    question: answerQuestion({
      answerJudge: {
        referenceAnswer: 'threshold',
        requiredAssertions: ['**< 0.6** → `FULL`'],
        forbiddenAssertions: [],
        citationSupport: 'optional',
      },
    }),
    answer: '当 usage ratio < 0.6 时使用 FULL。',
  })
  assert.equal(result.requiredAssertions.coverage, 1)
})

test('evaluateAnswerQuality ignores presentation-only ordered-list labels', () => {
  const result = evaluateAnswerQuality({
    question: answerQuestion({
      answerJudge: {
        referenceAnswer: 'decision',
        requiredAssertions: ['1. Agent 看不到的内容等于不存在'],
        forbiddenAssertions: [],
        citationSupport: 'optional',
      },
    }),
    answer: '## 决策一：Agent 看不到的内容等于不存在。',
    citationIds: [],
    invalidCitationIds: [],
    evidenceHit: true,
  })
  assert.equal(result.deterministicPass, true)
  assert.deepEqual(result.requiredAssertions.missing, [])
  assert.equal(normalizeAssertionText('0.6'), '0.6')
})

test('evaluateAnswerQuality supports curated allOf and anyOf assertion groups', () => {
  const result = evaluateAnswerQuality({
    question: answerQuestion({
      answerJudge: {
        referenceAnswer: 'four phases',
        requiredAssertions: ['legacy placeholder'],
        requiredAssertionGroups: [
          { label: 'four stages', allOf: ['4', '子阶段'] },
          { label: 'brief stage', allOf: ['brief'], anyOf: ['旅行画像', 'trip_brief'] },
        ],
        forbiddenAssertions: [],
        citationSupport: 'optional',
      },
    }),
    answer: 'Phase 3 一共有 4 个子阶段，第一步是 brief，用来生成旅行画像。',
  })
  assert.equal(result.requiredAssertions.coverage, 1)
  assert.deepEqual(result.requiredAssertions.found, ['four stages', 'brief stage'])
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

  assert.equal(invalid.citationSupport.expected, 'required')
  assert.equal(invalid.citationSupport.valid, false)
  assert.equal(invalid.deterministicPass, false)
  assert.equal(missing.citationSupport.expected, 'required')
  assert.equal(missing.citationSupport.valid, false)
  assert.equal(missing.deterministicPass, false)
})

test('evaluateAnswerQuality citationSupport required fails when evidenceHit is false despite valid citation', () => {
  const result = evaluateAnswerQuality({
    question: answerQuestion({
      answerJudge: {
        referenceAnswer: 'reference',
        requiredAssertions: ['alpha'],
        forbiddenAssertions: [],
        citationSupport: 'required',
      },
    }),
    answer: 'alpha [1]',
    citationIds: ['1'],
    invalidCitationIds: [],
    evidenceHit: false,
  })

  assert.equal(result.citationSupport.hasCitation, true)
  assert.equal(result.citationSupport.expected, 'required')
  assert.equal(result.citationSupport.valid, false)
  assert.equal(result.deterministicPass, false)
})

test('evaluateAnswerQuality citationSupport optional fails with invalid citations', () => {
  const result = evaluateAnswerQuality({
    question: answerQuestion({
      answerJudge: {
        referenceAnswer: 'reference',
        requiredAssertions: ['alpha'],
        forbiddenAssertions: [],
        citationSupport: 'optional',
      },
    }),
    answer: 'alpha [9]',
    citationIds: ['9'],
    invalidCitationIds: ['9'],
    evidenceHit: true,
  })

  assert.equal(result.citationSupport.expected, 'optional')
  assert.equal(result.citationSupport.valid, false)
  assert.equal(result.deterministicPass, false)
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

  assert.equal(result.citationSupport.expected, 'forbidden')
  assert.equal(result.citationSupport.valid, false)
  assert.equal(result.deterministicPass, false)
})

test('evaluateAnswerQuality drops nullish citation IDs from public citation support fields', () => {
  const result = evaluateAnswerQuality({
    question: answerQuestion({
      answerJudge: {
        referenceAnswer: 'reference',
        requiredAssertions: ['alpha'],
        forbiddenAssertions: [],
        citationSupport: 'optional',
      },
    }),
    answer: 'alpha',
    citationIds: ['1', null, undefined, '2'],
    invalidCitationIds: [null, '9', undefined],
    evidenceHit: true,
  })

  assert.deepEqual(result.citationSupport.citationIds, ['1', '2', '9'])
  assert.deepEqual(result.citationSupport.invalidCitationIds, ['9'])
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
          answerQuality: {
            scored: true,
            deterministicPass: true,
            requiredAssertions: { coverage: 1 },
            forbiddenAssertions: { violated: [] },
            citationSupport: { valid: true },
          },
        },
        'forced-rag': {
          isPositive: true,
          toolCalled: false,
          evidenceHit: true,
          latencyMs: 20,
          routerEval: { scored: false },
          answerQuality: {
            scored: true,
            deterministicPass: false,
            requiredAssertions: { coverage: 0.5 },
            forbiddenAssertions: { violated: ['bad'] },
            citationSupport: { valid: false },
          },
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
      tags: ['coarse-answer-points'],
      modes: {
        agentic: {
          isPositive: true,
          toolCalled: false,
          evidenceHit: false,
          latencyMs: 50,
          routerEval: { scored: false },
          answerQuality: {
            scored: true,
            deterministicPass: false,
            requiredAssertions: { coverage: 0 },
            forbiddenAssertions: { violated: [] },
            citationSupport: { valid: false },
          },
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
  assert.equal(summary.byMode.agentic.router.searchDecisionAccuracy, 1)
  assert.equal(summary.byMode.agentic.router.noteAnswerDecisionAccuracy, 1)
  assert.equal(summary.byMode.agentic.router.abstentionAccuracy, 1)
  assert.equal(summary.byMode.agentic.answerQuality.scored, 2)
  assert.equal(summary.byMode.agentic.answerQuality.deterministicPassRate, 0.5)
  assert.equal(summary.byMode.agentic.answerQuality.assertionCoverage, 0.5)
  assert.equal(summary.byMode.agentic.answerQuality.citationSupportPassRate, 0.5)
  assert.equal(summary.byMode.agentic.answerQualityBreakdown.curated.scored, 1)
  assert.equal(summary.byMode.agentic.answerQualityBreakdown.curated.deterministicPassRate, 1)
  assert.equal(summary.byMode.agentic.answerQualityBreakdown.coarseLexical.scored, 1)
  assert.equal(summary.byMode.agentic.answerQualityBreakdown.coarseLexical.deterministicPassRate, 0)
  assert.equal(summary.gates.agentic.answerQuality.deterministicPassRate, 0.5)
  assert.equal(summary.bySplit.holdout.agentic.answerQuality.scored, 2)
  assert.equal(summary.byObjective.router.agentic.router.scored, 1)
  assert.equal(summary.byObjective.abstention.agentic.router.abstentionAccuracy, 1)
  assert.equal(summary.byCategory.A.agentic.positive.count, 2)
})

test('aggregateAgenticGates summarizes llm judge metrics under answer quality', () => {
  const summary = aggregateAgenticGates([
    {
      id: 'q-pass',
      modes: {
        agentic: {
          answerQuality: {
            scored: true,
            deterministicPass: true,
            requiredAssertions: { coverage: 1 },
            forbiddenAssertions: { violated: [] },
            citationSupport: { valid: true },
            llmJudge: {
              passes: true,
              correctness: 1,
              faithfulness: 0.9,
              citationSupport: 0.8,
              reason: 'good',
            },
          },
        },
      },
    },
    {
      id: 'q-fail',
      modes: {
        agentic: {
          answerQuality: {
            scored: true,
            deterministicPass: false,
            requiredAssertions: { coverage: 0.5 },
            forbiddenAssertions: { violated: [] },
            citationSupport: { valid: false },
            llmJudge: {
              passes: false,
              correctness: 0.4,
              faithfulness: 0.6,
              citationSupport: 0.2,
              reason: 'missing exact term',
            },
          },
        },
      },
    },
  ])

  assert.equal(summary.byMode.agentic.answerQuality.llmJudge.scored, 2)
  assert.equal(summary.byMode.agentic.answerQuality.llmJudge.passRate, 0.5)
  assert.equal(summary.byMode.agentic.answerQuality.llmJudge.correctness, 0.7)
  assert.equal(summary.byMode.agentic.answerQuality.llmJudge.faithfulness, 0.75)
  assert.equal(summary.byMode.agentic.answerQuality.llmJudge.citationSupport, 0.5)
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

  assert.deepEqual(filtered.map((q: { id: string }) => q.id), ['holdout-router'])
})

test('filterQuestionsForAgenticEval can select explicit question ids after split filters', () => {
  const questions = [
    { id: 'q-1', evalSplit: 'holdout' },
    { id: 'q-2', evalSplit: 'holdout' },
    { id: 'q-3', evalSplit: 'dev' },
  ]
  const filtered = filterQuestionsForAgenticEval(questions, {
    split: 'holdout',
    ids: ['q-2'],
  })
  assert.deepEqual(filtered.map((question: { id: string }) => question.id), ['q-2'])
})

test('normalizeAgenticQuestionFixture converts the real ObBase report to source-based questions', () => {
  const questions = normalizeAgenticQuestionFixture({
    records: [{
      query: '具体问题',
      sourceRel: '02_Agent学习/知识/笔记.md',
      answerPoints: ['答案点'],
    }],
  })

  assert.deepEqual(questions[0], {
    id: 'obbase-001',
    question: '具体问题',
    expectedNoteIds: [],
    expectedChunkIds: [],
    expectedSourceRels: ['02_Agent学习/知识/笔记.md'],
    mustCite: true,
    expectedAnswerPoints: ['答案点'],
    answerJudge: {
      referenceAnswer: '答案点',
      requiredAssertions: ['答案点'],
      forbiddenAssertions: [],
      citationSupport: 'required',
    },
    tags: ['obbase-real'],
    evalSplit: 'dev',
  })
})

test('normalizeAgenticQuestionFixture only creates holdout entries from a frozen split manifest', () => {
  const raw = {
    records: [
      { query: '开发题', sourceRel: 'dev.md', answerPoints: ['dev'] },
      { query: '保留题', sourceRel: 'holdout.md', answerPoints: ['holdout'] },
    ],
  }
  const questions = normalizeAgenticQuestionFixture(raw, {
    splitManifest: {
      developmentEvidenceIds: ['obbase-001'],
      holdoutIds: ['obbase-002'],
    },
  })

  assert.equal(questions[0].evalSplit, 'dev')
  assert.deepEqual(questions[0].tags, ['obbase-real'])
  assert.equal(questions[1].evalSplit, 'holdout')
  assert.deepEqual(questions[1].tags, ['obbase-real', 'regression-holdout'])
})

test('normalizeAgenticQuestionFixture rejects overlapping or unknown manifest ids', () => {
  const raw = { records: [{ query: 'q', sourceRel: 'note.md', answerPoints: ['a'] }] }
  assert.throws(
    () => normalizeAgenticQuestionFixture(raw, {
      splitManifest: { developmentEvidenceIds: ['obbase-001'], holdoutIds: ['obbase-001'] },
    }),
    /both dev and holdout/,
  )
  assert.throws(
    () => normalizeAgenticQuestionFixture(raw, {
      splitManifest: { holdoutIds: ['obbase-999'] },
    }),
    /unknown ids/,
  )
})

test('normalizeAgenticQuestionFixture verifies deterministic dev and holdout selection policies', () => {
  const raw = {
    records: [
      { query: 'q1', sourceRel: '1.md', answerPoints: ['a1'], cov: 0.5 },
      { query: 'q2', sourceRel: '2.md', answerPoints: ['a2'], cov: 1 },
      { query: 'q3', sourceRel: '3.md', answerPoints: ['a3'], cov: 1 },
    ],
  }
  const hash = (id: string, record: { query: string; sourceRel: string }) => crypto.createHash('sha256')
    .update(`${id}\n${record.query}\n${record.sourceRel}`)
    .digest('hex')
  const expectedHoldoutId = raw.records
    .map((record, index) => ({ id: `obbase-00${index + 1}`, record }))
    .filter((item) => item.id !== 'obbase-001')
    .sort((left, right) => hash(left.id, left.record).localeCompare(hash(right.id, right.record)))[0].id
  const manifest = {
    developmentSelectionPolicy: 'cov<1',
    developmentEvidenceIds: ['obbase-001'],
    holdoutSelection: { algorithm: 'sha256-id-query-sourceRel-v1', size: 1 },
    holdoutIds: [expectedHoldoutId],
  }

  assert.doesNotThrow(() => normalizeAgenticQuestionFixture(raw, { splitManifest: manifest }))
  assert.throws(
    () => normalizeAgenticQuestionFixture(raw, {
      splitManifest: { ...manifest, holdoutIds: [expectedHoldoutId === 'obbase-002' ? 'obbase-003' : 'obbase-002'] },
    }),
    /hash selection policy/,
  )
})

test('normalizeAgenticQuestionFixture applies curated question and assertion overrides', () => {
  const questions = normalizeAgenticQuestionFixture({
    records: [{
      query: '这个项目怎么开始？',
      sourceRel: 'project/roadmap.md',
      answerPoints: ['先运行'],
    }],
  }, {
    overrides: {
      questions: {
        '这个项目怎么开始？': {
          question: '翻译器项目怎么开始？',
          equivalentSourceRels: ['project/duplicate.md'],
          referenceAnswer: '配置环境后运行',
          requiredAssertionGroups: [{ label: 'run', allOf: ['运行'] }],
        },
      },
    },
  })

  assert.equal(questions[0].question, '翻译器项目怎么开始？')
  assert.deepEqual(questions[0].expectedSourceRels, ['project/roadmap.md', 'project/duplicate.md'])
  assert.deepEqual(questions[0].answerJudge.requiredAssertionGroups, [{ label: 'run', allOf: ['运行'] }])
})

test('validateQuestion accepts non-empty curated assertion groups', () => {
  const question = {
    id: 'q-groups',
    question: 'q',
    expectedNoteIds: [],
    expectedChunkIds: [],
    mustCite: true,
    answerJudge: {
      referenceAnswer: 'reference',
      requiredAssertions: ['legacy'],
      requiredAssertionGroups: [{ label: 'group', allOf: ['alpha'], anyOf: ['beta'] }],
      forbiddenAssertions: [],
      citationSupport: 'required',
    },
  }
  assert.doesNotThrow(() => validateQuestion(question, 0))
})

test('evaluateQuestionResult treats a matching sourceRel as an evidence hit', () => {
  const result = evaluateQuestionResult({
    question: {
      id: 'obbase-001',
      question: '具体问题',
      expectedNoteIds: [],
      expectedChunkIds: [],
      expectedSourceRels: ['note.md'],
      mustCite: true,
    },
    modeResult: {
      answer: '回答 [1]',
      evidence: [{ noteTitle: '[ObBase Eval] note.md', citationId: 1 }],
      citationValidation: { citationIds: [1], invalidCitationIds: [] },
      toolCalls: [{ toolName: 'searchNotes' }],
    },
  })

  assert.equal(result.isPositive, true)
  assert.equal(result.evidenceHit, true)
})

test('evaluateQuestionResult and aggregateAgenticGates keep Gold claims, evidence, and review status separate from broad answer checks', () => {
  const question = {
    id: 'gold-claim',
    question: 'What is the alpha conclusion?',
    expectedNoteIds: ['note-a'],
    expectedChunkIds: [],
    mustCite: true,
    groundTruth: {
      schemaVersion: 1,
      reviewStatus: 'single-reviewed',
      taskKind: 'knowledge_answer',
      corpusSnapshot: { id: 'frozen-corpus' },
      evidenceGroups: [{
        id: 'alpha-source',
        label: 'alpha source',
        targets: [{ sourceRel: 'notes/alpha.md', contentHash: 'hash-a', anchorText: 'alpha conclusion' }],
      }],
      claims: [{
        id: 'alpha-claim',
        label: 'alpha claim',
        match: { label: 'alpha claim', allOf: ['alpha conclusion'] },
        evidenceGroupIds: ['alpha-source'],
        citationRequired: true,
      }],
    },
  }
  const result = evaluateQuestionResult({
    question,
    modeResult: {
      answer: 'The alpha conclusion is supported by the note. [1]',
      evidence: [{
        citationId: 1,
        noteId: 'note-a',
        chunkId: 'note-a:1:hash-a',
        contentHash: 'hash-a',
        sourceRel: 'notes/alpha.md',
        content: 'alpha conclusion',
      }],
      citationValidation: { citationIds: [1], invalidCitationIds: [] },
      toolCalls: [{ toolName: 'searchKnowledge', observation: { status: 'success' } }],
    },
  })

  assert.equal(result.groundTruth.scored, true)
  assert.equal(result.groundTruth.deterministicPass, true)
  assert.equal(result.groundTruth.citations.citationEvidenceCoverage, 1)

  const summary = aggregateAgenticGates([{
    id: question.id,
    evalSplit: 'holdout',
    modes: { agentic: result },
  }])
  assert.equal(summary.byMode.agentic.groundTruth.scored, 1)
  assert.equal(summary.byMode.agentic.groundTruth.reviewStatus.singleReviewed, 1)
  assert.equal(summary.byMode.agentic.groundTruth.approvedPassRate, null)
  assert.equal(summary.bySplit.holdout.agentic.groundTruth.citationEvidenceCoverage, 1)
  assert.match(renderAgenticSummaryMd({ perQuestion: [{ id: question.id, evalSplit: 'holdout', modes: { agentic: result } }], summary }), /Gold ground-truth scorecard/)
})

test('filterQuestionsForAgenticEval treats missing evalSplit as dev', () => {
  const questions = [
    { id: 'implicit-dev-router', evalObjectives: ['router'] },
    { id: 'explicit-dev-router', evalSplit: 'dev', evalObjectives: ['router'] },
    { id: 'holdout-router', evalSplit: 'holdout', evalObjectives: ['router'] },
  ]

  const filtered = filterQuestionsForAgenticEval(questions, {
    split: 'dev',
    objectives: ['router'],
  })

  assert.deepEqual(filtered.map((q: { id: string }) => q.id), ['implicit-dev-router', 'explicit-dev-router'])
})

test('filterQuestionsForAgenticEval rejects invalid limits and applies valid limit after filters', () => {
  const questions = [
    { id: 'dev-router', evalSplit: 'dev', evalObjectives: ['router'] },
    { id: 'holdout-router-1', evalSplit: 'holdout', evalObjectives: ['router'] },
    { id: 'holdout-router-2', evalSplit: 'holdout', evalObjectives: ['router'] },
    { id: 'holdout-quality', evalSplit: 'holdout', evalObjectives: ['answer-quality'] },
  ]

  for (const limit of ['', 'abc', 0, -1, NaN]) {
    assert.throws(
      () => filterQuestionsForAgenticEval(questions, { split: 'holdout', objectives: ['router'], limit }),
      /AIDOC_AGENTIC_LIMIT/,
    )
  }

  const filtered = filterQuestionsForAgenticEval(questions, {
    split: 'holdout',
    objectives: ['router'],
    limit: 2,
  })
  assert.deepEqual(filtered.map((q: { id: string }) => q.id), ['holdout-router-1', 'holdout-router-2'])
})

test('filterQuestionsForAgenticEval reports invalid limit before empty filtered results', () => {
  assert.throws(
    () => filterQuestionsForAgenticEval([
      { id: 'dev-router', evalSplit: 'dev', evalObjectives: ['router'] },
    ], { split: 'holdout', objectives: [], limit: 'bad' }),
    /AIDOC_AGENTIC_LIMIT/,
  )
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
          toolCallCount: 0,
          routerEval: {
            scored: true,
            expectedDecision: 'search',
            actualToolCalled: false,
            searchDecisionCorrect: false,
            noteAnswerDecisionCorrect: false,
            abstentionCorrect: null,
          },
          answerQuality: {
            scored: true,
            deterministicPass: false,
            requiredAssertions: { missing: ['alpha'], coverage: 0 },
            forbiddenAssertions: { violated: ['beta'] },
            citationSupport: { valid: false, invalidCitationIds: ['9'] },
          },
          invalidCitationIds: ['9'],
        },
      },
    },
    {
      id: 'q-citation-support',
      evalSplit: 'holdout',
      category: 'D',
      modes: {
        agentic: {
          routerEval: { scored: false },
          answerQuality: {
            scored: true,
            deterministicPass: false,
            requiredAssertions: { missing: [], coverage: 1 },
            forbiddenAssertions: { violated: [] },
            citationSupport: { valid: false, invalidCitationIds: [] },
          },
          invalidCitationIds: [],
        },
      },
    },
    {
      id: 'q-quality-only',
      evalSplit: 'holdout',
      category: 'F',
      modes: {
        agentic: {
          toolCallCount: 1,
          routerEval: {
            scored: true,
            expectedDecision: 'search',
            actualToolCalled: true,
            searchDecisionCorrect: true,
            noteAnswerDecisionCorrect: true,
            abstentionCorrect: null,
          },
          answerQuality: {
            scored: true,
            deterministicPass: false,
            requiredAssertions: { missing: ['gamma'], coverage: 0.5 },
            forbiddenAssertions: { violated: [] },
            citationSupport: { valid: true, invalidCitationIds: [] },
          },
          invalidCitationIds: [],
        },
      },
    },
  ]
  const summary = aggregateAgenticGates(perQuestion)
  const md = renderAgenticSummaryMd({ generatedAt: '2026-06-02T00:00:00.000Z', perQuestion, summary })

  assert.match(md, /^# RAG Agentic Eval/m)
  assert.match(md, /^## Headline/m)
  assert.match(md, /^## Router \/ abstention gates/m)
  assert.match(md, /^## Broad assertion diagnostics/m)
  assert.match(md, /^## Holdout diagnostics/m)
  assert.match(md, /^## Model token usage/m)
  assert.match(md, /^## Top failures/m)
  assert.match(md, /q-fail/)
  assert.match(md, /missing assertions: alpha/)
  assert.match(md, /forbidden violations: beta/)
  assert.match(md, /invalid citations: 9/)
  assert.match(md, /expected decision: search/)
  assert.match(md, /actual tool calls: 0/)
  assert.match(md, /q-citation-support/)
  assert.match(md, /citation support failed/)
  assert.match(md, /q-quality-only/)
  assert.match(md, /q-quality-only \(agentic\): .*expected decision: search/)
  assert.match(md, /q-quality-only \(agentic\): .*actual tool calls: 1/)
})

test('renderAgenticSummaryMd includes llm judge metrics and top judge failures', () => {
  const perQuestion = [
    {
      id: 'q-pass',
      modes: {
        agentic: {
          answerQuality: {
            scored: true,
            deterministicPass: true,
            requiredAssertions: { missing: [], coverage: 1 },
            forbiddenAssertions: { violated: [] },
            citationSupport: { valid: true },
            llmJudge: {
              passes: true,
              correctness: 1,
              faithfulness: 1,
              citationSupport: 1,
              reason: 'ok',
            },
          },
        },
      },
    },
    {
      id: 'q-fail',
      modes: {
        agentic: {
          answerQuality: {
            scored: true,
            deterministicPass: false,
            requiredAssertions: { missing: ['alpha'], coverage: 0.5 },
            forbiddenAssertions: { violated: [] },
            citationSupport: { valid: true },
            llmJudge: {
              passes: false,
              correctness: 0.4,
              faithfulness: 0.6,
              citationSupport: 0.8,
              reason: 'missing exact term from evidence',
            },
          },
        },
      },
    },
  ]
  const summary = aggregateAgenticGates(perQuestion)
  const md = renderAgenticSummaryMd({ perQuestion, summary })

  assert.match(md, /^## LLM judge gates/m)
  assert.match(md, /agentic \| 2 \| 50\.0% \| 0\.7 \| 0\.8 \| 0\.9/)
  assert.match(md, /^## Top LLM judge failures/m)
  assert.match(md, /q-fail \(agentic\): correctness 0\.4; faithfulness 0\.6; citation support 0\.8; missing exact term from evidence/)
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

test('evaluateQuestionErrorResult preserves error and fails scored router and answer gates', () => {
  const modeEval = evaluateQuestionErrorResult({
    question: {
      id: 'q-error',
      expectedNoteIds: ['n1'],
      routerExpectation: routerQuestion('search').routerExpectation,
      answerJudge: {
        referenceAnswer: 'reference',
        requiredAssertions: ['alpha'],
        forbiddenAssertions: ['beta'],
        citationSupport: 'required',
      },
    },
    error: new Error('model unavailable'),
  })
  const summary = aggregateAgenticGates([
    { id: 'q-error', evalSplit: 'holdout', modes: { agentic: modeEval } },
  ])

  assert.equal(modeEval.error, 'model unavailable')
  assert.equal(modeEval.isPositive, true)
  assert.equal(modeEval.toolCalled, false)
  assert.equal(modeEval.evidenceHit, false)
  assert.equal(modeEval.routerEval.scored, true)
  assert.equal(modeEval.routerEval.searchDecisionCorrect, false)
  assert.equal(modeEval.routerEval.noteAnswerDecisionCorrect, false)
  assert.equal(modeEval.answerQuality.scored, true)
  assert.deepEqual(modeEval.answerQuality.requiredAssertions.missing, ['alpha'])
  assert.equal(modeEval.answerQuality.deterministicPass, false)
  assert.equal(summary.byMode.agentic.router.scored, 1)
  assert.equal(summary.byMode.agentic.router.searchDecisionAccuracy, 0)
  assert.equal(summary.byMode.agentic.answerQuality.scored, 1)
  assert.equal(summary.byMode.agentic.answerQuality.deterministicPassRate, 0)
})

test('evaluateQuestionResult counts only named retrieval tool calls while preserving unnamed call behavior', () => {
  const otherOnly = evaluateQuestionResult({
    question: routerQuestion('search', {
      expectedNoteIds: ['n1'],
      expectedChunkIds: [],
    }),
    modeResult: {
      answer: 'alpha',
      toolCalls: [{ toolName: 'otherTool' }],
      evidence: [{ noteId: 'n1' }],
      citationValidation: { citationIds: [], invalidCitationIds: [] },
    },
  })
  const namedSearch = evaluateQuestionResult({
    question: routerQuestion('search', {
      expectedNoteIds: ['n1'],
      expectedChunkIds: [],
    }),
    modeResult: {
      answer: 'alpha',
      toolCalls: [{ name: 'otherTool' }, { toolName: 'searchNotes' }],
      evidence: [{ noteId: 'n1' }],
      citationValidation: { citationIds: [], invalidCitationIds: [] },
    },
  })
  const unnamed = evaluateQuestionResult({
    question: routerQuestion('search', {
      expectedNoteIds: ['n1'],
      expectedChunkIds: [],
    }),
    modeResult: {
      answer: 'alpha',
      toolCalls: [{}],
      evidence: [{ noteId: 'n1' }],
      citationValidation: { citationIds: [], invalidCitationIds: [] },
    },
  })

  assert.equal(otherOnly.toolCalled, false)
  assert.equal(otherOnly.toolCallCount, 0)
  assert.equal(namedSearch.toolCalled, true)
  assert.equal(namedSearch.toolCallCount, 1)
  const namedKeyword = evaluateQuestionResult({
    question: routerQuestion('search', { expectedNoteIds: ['n1'], expectedChunkIds: [] }),
    modeResult: {
      answer: 'alpha',
      toolCalls: [{ toolName: 'keywordSearchNotes' }],
      evidence: [{ noteId: 'n1' }],
      citationValidation: { citationIds: [], invalidCitationIds: [] },
    },
  })
  assert.equal(namedKeyword.toolCalled, true)
  assert.equal(namedKeyword.toolCallCount, 1)
  const namedV3Search = evaluateQuestionResult({
    question: routerQuestion('search', { expectedNoteIds: ['n1'], expectedChunkIds: [] }),
    modeResult: {
      answer: 'alpha',
      toolCalls: [{ toolName: 'searchKnowledge' }, { toolName: 'getContext' }],
      evidence: [{ noteId: 'n1' }],
      citationValidation: { citationIds: [], invalidCitationIds: [] },
    },
  })
  assert.equal(namedV3Search.toolCalled, true)
  assert.equal(namedV3Search.toolCallCount, 2)
  assert.equal(unnamed.toolCalled, true)
  assert.equal(unnamed.toolCallCount, 1)
})

test('makeForcedRagToolCalls records forced retrieval as a searchNotes tool call', () => {
  const calls = makeForcedRagToolCalls({
    queries: ['rewritten query', 'expanded query'],
    evidence: [{ noteId: 'n1' }, { noteId: 'n2' }],
    startedAt: 100,
    endedAt: 125,
  })

  assert.deepEqual(calls, [{
    toolName: 'searchNotes',
    args: { query: 'rewritten query', queries: ['rewritten query', 'expanded query'] },
    evidenceCount: 2,
    startedAt: 100,
    endedAt: 125,
  }])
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

test('evaluateQuestionResult keeps answer preview, citation IDs, routerEval, and answerQuality without full answer text', () => {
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
      usage: {
        calls: 3,
        reportedCalls: 3,
        promptTokens: 100,
        completionTokens: 20,
        totalTokens: 120,
        complete: true,
      },
      evidence: [{ noteId: 'n1', chunkId: 'c1' }],
      citationValidation: { citationIds: ['1'], invalidCitationIds: [] },
    },
  })

  assert.equal(Object.prototype.hasOwnProperty.call(result, 'answer'), false)
  assert.equal(result.answerPreview, 'alpha [1]')
  assert.equal(result.isPositive, true)
  assert.equal(result.evidenceHit, true)
  assert.equal(result.toolCalled, true)
  assert.equal(result.toolCallCount, 1)
  assert.equal(result.latencyMs, 42)
  assert.equal(result.usage.totalTokens, 120)
  assert.equal(result.evidenceCount, 1)
  assert.deepEqual(result.citationIds, ['1'])
  assert.deepEqual(result.invalidCitationIds, [])
  assert.equal(result.routerEval.scored, true)
  assert.equal(result.routerEval.searchDecisionCorrect, true)
  assert.equal(result.answerQuality.scored, true)
  assert.equal(result.answerQuality.deterministicPass, true)
})

test('aggregateAgenticGates summarizes token usage per mode', () => {
  const summary = aggregateAgenticGates([
    { id: 'q1', modes: { agentic: { isPositive: true, usage: { calls: 1, reportedCalls: 1, promptTokens: 100, completionTokens: 10, totalTokens: 110, complete: true } } } },
    { id: 'q2', modes: { agentic: { isPositive: true, usage: { calls: 2, reportedCalls: 2, promptTokens: 200, completionTokens: 20, totalTokens: 220, complete: true } } } },
  ])
  assert.equal(summary.byMode.agentic.usage.scored, 2)
  assert.equal(summary.byMode.agentic.usage.complete, true)
  assert.equal(summary.byMode.agentic.usage.modelRequests.total, 3)
  assert.equal(summary.byMode.agentic.usage.modelRequests.avg, 1.5)
  assert.equal(summary.byMode.agentic.usage.promptTokens.total, 300)
  assert.equal(summary.byMode.agentic.usage.promptTokens.avg, 150)
  assert.equal(summary.byMode.agentic.usage.totalTokens.p95, 220)
})

test('parse filters reject unknown split/objective', () => {
  assert.deepEqual(parseObjectiveFilter(undefined), [])
  assert.deepEqual(parseObjectiveFilter('router,abstention'), ['router', 'abstention'])
  assert.equal(parseSplitFilter(undefined), 'all')
  assert.equal(parseSplitFilter('holdout'), 'holdout')
  assert.throws(() => parseObjectiveFilter('router,bogus'), /Unsupported AIDOC_AGENTIC_EVAL_OBJECTIVES/)
  assert.throws(() => parseSplitFilter('bogus'), /Unsupported AIDOC_AGENTIC_EVAL_SPLIT/)
})

test('evaluateAdaptiveReadiness scores expected labels and fallback action', () => {
  const result = evaluateAdaptiveReadiness({
    question: {
      adaptiveExpectation: {
        initialLabel: 'query_mismatch',
        fallbackAction: 'second-search',
        finalLabel: 'enough',
        shouldAnswerFromNotes: true,
        rationale: 'query needs rewrite',
      },
    },
    modeResult: {
      readiness: {
        initialLabel: 'query_mismatch',
        fallbackAction: 'second-search',
        finalLabel: 'enough',
        judgeCalls: 1,
        fastPathReason: null,
      },
    },
  })

  assert.equal(result.scored, true)
  assert.equal(result.initialLabelCorrect, true)
  assert.equal(result.fallbackActionCorrect, true)
  assert.equal(result.finalLabelCorrect, true)
  assert.equal(result.judgeCalls, 1)
})

test('aggregateAdaptiveReadiness marks undersized branches as smoke tests', () => {
  const perQuestion = [
    { adaptiveReadiness: { scored: true, expectedInitialLabel: 'enough', actualInitialLabel: 'enough', initialLabelCorrect: true, expectedFallbackAction: 'none', actualFallbackAction: 'none', fallbackActionCorrect: true, expectedFinalLabel: 'enough', actualFinalLabel: 'enough', finalLabelCorrect: true, judgeCalls: 0, fastPathReason: 'confident evidence' } },
    { adaptiveReadiness: { scored: true, expectedInitialLabel: 'enough', actualInitialLabel: 'enough', initialLabelCorrect: true, expectedFallbackAction: 'none', actualFallbackAction: 'none', fallbackActionCorrect: true, expectedFinalLabel: 'enough', actualFinalLabel: 'enough', finalLabelCorrect: true, judgeCalls: 0, fastPathReason: 'confident evidence' } },
  ]
  const summary = aggregateAdaptiveReadiness(perQuestion, { minBranchExamples: 8 })

  assert.equal(summary.scored, 2)
  assert.equal(summary.initialLabelAccuracy, 1)
  assert.equal(summary.byExpectedInitialLabel.enough.scored, 2)
  assert.equal(summary.byExpectedInitialLabel.enough.metricStatus, 'smoke-test')
  assert.equal(summary.confidentEnoughFastPathRate, 1)
})

test('baseline holdout includes stable sample counts for adaptive readiness branches', () => {
  const questions = require('../docs/rag/eval/baseline-questions.json')
  const labels = ['enough', 'query_mismatch', 'ranking_uncertain', 'no_evidence']
  const counts = Object.fromEntries(labels.map((label) => [label, 0]))

  for (const question of questions) {
    if (question.evalSplit !== 'holdout' || !question.adaptiveExpectation) continue
    counts[question.adaptiveExpectation.initialLabel] += 1
  }

  assert.ok(counts.enough >= 8, `enough has ${counts.enough} adaptive holdout samples`)
  assert.ok(counts.no_evidence >= 8, `no_evidence has ${counts.no_evidence} adaptive holdout samples`)
  // The baseline intentionally has only smoke-test coverage for the two
  // repair branches; aggregateAdaptiveReadiness reports them as such.
  assert.ok(counts.query_mismatch >= 1, `query_mismatch has ${counts.query_mismatch} adaptive holdout samples`)
  assert.ok(counts.ranking_uncertain >= 1, `ranking_uncertain has ${counts.ranking_uncertain} adaptive holdout samples`)
})

test('aggregateAdaptiveReadiness reports actual tool-call budget observations', () => {
  const ready = {
    scored: true,
    expectedInitialLabel: 'enough',
    actualInitialLabel: 'enough',
    initialLabelCorrect: true,
    expectedFallbackAction: 'none',
    actualFallbackAction: 'none',
    fallbackActionCorrect: true,
    expectedFinalLabel: 'enough',
    actualFinalLabel: 'enough',
    finalLabelCorrect: true,
    judgeCalls: 0,
    fastPathReason: 'confident evidence',
  }
  const perQuestion = [
    {
      modes: {
        agentic: {
          toolCalls: [{ toolName: 'searchNotes' }],
          adaptiveReadiness: ready,
        },
      },
    },
    {
      modes: {
        agentic: {
          toolCalls: [{ toolName: 'searchNotes' }, { toolName: 'searchNotes' }],
          adaptiveReadiness: ready,
        },
      },
    },
  ]
  const summary = aggregateAdaptiveReadiness(perQuestion, { minBranchExamples: 1 })

  assert.equal(summary.toolCallsPerQuestion.avg, 1.5)
  assert.equal(summary.toolCallsPerQuestion.max, 2)
  assert.equal(summary.searchNotesCallsPerQuestion.avg, 1.5)
  assert.equal(summary.repeatedSearchRate, 0.5)
})

test('evaluateAdaptiveOutcomeDelta compares adaptive and baseline answer outcomes', () => {
  const delta = evaluateAdaptiveOutcomeDelta({
    adaptiveEval: {
      answerQuality: { scored: true, deterministicPass: true, requiredAssertions: { coverage: 1 }, citationSupport: { valid: true } },
      routerEval: { scored: true, abstentionCorrect: null },
      latencyMs: 110,
    },
    baselineEval: {
      answerQuality: { scored: true, deterministicPass: false, requiredAssertions: { coverage: 0.5 }, citationSupport: { valid: true } },
      routerEval: { scored: true, abstentionCorrect: null },
      latencyMs: 100,
    },
  })

  assert.equal(delta.scored, true)
  assert.equal(delta.deterministicPassDelta, 1)
  assert.equal(delta.assertionCoverageDelta, 0.5)
  assert.equal(delta.citationSupportDelta, 0)
  assert.equal(delta.latencyDeltaMs, 10)
})

test('buildAdaptiveOutcomeComparison joins adaptive and baseline reports by question id', () => {
  const adaptiveReport = {
    perQuestion: [
      {
        id: 'q1',
        modes: {
          agentic: {
            answerQuality: { scored: true, deterministicPass: true, requiredAssertions: { coverage: 1 }, citationSupport: { valid: true } },
            routerEval: { scored: true, abstentionCorrect: null },
            latencyMs: 120,
          },
        },
      },
    ],
  }
  const baselineReport = {
    perQuestion: [
      {
        id: 'q1',
        modes: {
          'agentic-baseline': {
            answerQuality: { scored: true, deterministicPass: false, requiredAssertions: { coverage: 0.5 }, citationSupport: { valid: true } },
            routerEval: { scored: true, abstentionCorrect: null },
            latencyMs: 100,
          },
        },
      },
    ],
  }

  const comparison = buildAdaptiveOutcomeComparison({ adaptiveReport, baselineReport })

  assert.equal(comparison.joinedCount, 1)
  assert.equal(comparison.summary.scored, 1)
  assert.equal(comparison.summary.deterministicPassDelta, 1)
  assert.equal(comparison.summary.assertionCoverageDelta, 0.5)
})

test('validateQuestion accepts adaptiveExpectation and adaptive objectives', () => {
  assert.doesNotThrow(() => validateQuestion({
    id: 'adaptive-q',
    question: 'q',
    expectedNoteIds: ['n1'],
    expectedChunkIds: [],
    mustCite: true,
    evalObjectives: ['adaptive-readiness', 'adaptive-outcome'],
    adaptiveExpectation: {
      initialLabel: 'ranking_uncertain',
      fallbackAction: 'cross-rerank',
      finalLabel: 'enough',
      shouldAnswerFromNotes: true,
      rationale: 'hard negative ranking',
    },
  }, 0))
})

test('validateQuestion rejects deferred local_context_missing adaptive label', () => {
  assert.throws(() => validateQuestion({
    id: 'adaptive-bad',
    question: 'q',
    expectedNoteIds: ['n1'],
    expectedChunkIds: [],
    mustCite: true,
    adaptiveExpectation: {
      initialLabel: 'local_context_missing',
      fallbackAction: 'context-expansion',
      finalLabel: 'enough',
      shouldAnswerFromNotes: true,
      rationale: 'deferred branch',
    },
  }, 0), /adaptiveExpectation/)
})

test('evaluateQuestionResult preserves readiness and adaptiveTrace from mode result', () => {
  const result = evaluateQuestionResult({
    question: {
      id: 'adaptive-q',
      expectedNoteIds: ['n1'],
      expectedChunkIds: [],
      adaptiveExpectation: {
        initialLabel: 'enough',
        fallbackAction: 'none',
        finalLabel: 'enough',
        shouldAnswerFromNotes: true,
        rationale: 'fast path',
      },
    },
    modeResult: {
      answer: 'alpha [1]',
      toolCalls: [{ toolName: 'searchNotes' }],
      evidence: [{ noteId: 'n1', chunkId: 'c1', citationId: 1 }],
      citationValidation: { citationIds: [1], invalidCitationIds: [] },
      readiness: { initialLabel: 'enough', finalLabel: 'enough', fallbackAction: 'none', judgeCalls: 0, fastPathReason: 'confident evidence' },
      adaptiveTrace: { policy: 'evidence-gated-v1', stages: [{ name: 'initial' }] },
    },
  })

  assert.equal(result.readiness.finalLabel, 'enough')
  assert.equal(result.adaptiveTrace.policy, 'evidence-gated-v1')
  assert.equal(result.adaptiveReadiness.scored, true)
  assert.equal(result.adaptiveReadiness.finalLabelCorrect, true)
})
