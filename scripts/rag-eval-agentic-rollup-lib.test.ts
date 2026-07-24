import test from 'node:test'
import assert from 'node:assert/strict'

import {
  renderAgenticRollupMd,
  summarizeAgenticReport,
  summarizeAgenticReports,
} from './rag-eval-agentic-rollup-lib'

function agenticModeEval(overrides: Record<string, unknown> = {}) {
  return {
    isPositive: true,
    evidenceHit: true,
    toolCalled: true,
    toolCallCount: 1,
    latencyMs: 1200,
    routerEval: {
      scored: true,
      searchDecisionCorrect: true,
      noteAnswerDecisionCorrect: true,
      abstentionCorrect: null,
    },
    answerQuality: {
      scored: true,
      deterministicPass: true,
      requiredAssertions: { coverage: 1 },
      forbiddenAssertions: { violated: [] },
      citationSupport: { valid: true },
    },
    ...overrides,
  }
}

function makeReport({
  file = 'latest-agentic-report.sample.json',
  generatedAt,
  config,
  modes,
}: {
  file?: string
  generatedAt: string
  config?: Record<string, unknown>
  modes: Record<string, unknown>
}) {
  return {
    file,
    report: {
      generatedAt,
      config: {
        evalSplit: 'holdout',
        evalObjectives: ['answer-quality', 'citation-support'],
        judgeMode: 'deterministic',
        skipModes: [],
        ...config,
      },
      perQuestion: [{
        id: 'q-1',
        category: 'F',
        evalSplit: 'holdout',
        evalObjectives: config?.evalObjectives || ['answer-quality', 'citation-support'],
        modes,
      }],
      summary: {},
    },
  }
}

test('summarizeAgenticReport recomputes LLM judge metrics from perQuestion', () => {
  const input = makeReport({
    generatedAt: '2026-06-02T05:34:12.609Z',
    config: { judgeMode: 'both' },
    modes: {
      agentic: agenticModeEval({
        answerQuality: {
          scored: true,
          deterministicPass: false,
          requiredAssertions: { coverage: 0.5 },
          forbiddenAssertions: { violated: [] },
          citationSupport: { valid: true },
          llmJudge: {
            correctness: 0.9,
            faithfulness: 1,
            citationSupport: 0.8,
            passes: true,
            reason: 'ok',
          },
        },
      }),
    },
  })

  const summary = summarizeAgenticReport(input)

  assert.equal(summary.file, 'latest-agentic-report.sample.json')
  assert.equal(summary.fixtureCount, 1)
  assert.equal(summary.kind, 'answer-quality + LLM judge')
  assert.equal(summary.agentic.answerQuality.deterministicPassRate, 0)
  assert.equal(summary.agentic.answerQuality.llmJudge.scored, 1)
  assert.equal(summary.agentic.answerQuality.llmJudge.passRate, 1)
  assert.equal(summary.agentic.answerQuality.llmJudge.correctness, 0.9)
})

test('summarizeAgenticReports selects latest current signals by capability', () => {
  const reports = summarizeAgenticReports([
    makeReport({
      file: 'old-pro.json',
      generatedAt: '2026-06-02T04:00:00.000Z',
      config: { judgeMode: 'both' },
      modes: {
        agentic: agenticModeEval({
          answerQuality: {
            scored: true,
            deterministicPass: true,
            requiredAssertions: { coverage: 1 },
            forbiddenAssertions: { violated: [] },
            citationSupport: { valid: true },
            llmJudge: { correctness: 1, faithfulness: 1, citationSupport: 1, passes: true },
          },
        }),
      },
    }),
    makeReport({
      file: 'router-after-fix.json',
      generatedAt: '2026-06-02T05:00:00.000Z',
      config: {
        evalObjectives: ['router', 'abstention'],
      },
      modes: {
        agentic: {
          isPositive: false,
          evidenceHit: null,
          toolCalled: true,
          latencyMs: 800,
          routerEval: {
            scored: true,
            searchDecisionCorrect: true,
            noteAnswerDecisionCorrect: true,
            abstentionCorrect: true,
          },
          answerQuality: { scored: false },
        },
      },
    }),
    makeReport({
      file: 'latest-deterministic.json',
      generatedAt: '2026-06-02T08:00:00.000Z',
      config: { judgeMode: 'deterministic' },
      modes: {
        agentic: agenticModeEval(),
      },
    }),
  ])

  assert.ok(reports.currentSignals.router)
  assert.ok(reports.currentSignals.answerQuality)
  assert.ok(reports.currentSignals.llmJudge)
  assert.equal(reports.currentSignals.router.file, 'router-after-fix.json')
  assert.equal(reports.currentSignals.answerQuality.file, 'latest-deterministic.json')
  assert.equal(reports.currentSignals.llmJudge.file, 'old-pro.json')
})

test('summarizeAgenticReports deduplicates generic latest report aliases', () => {
  const specific = makeReport({
    file: 'latest-agentic-report.deepseek-v4-flash.holdout-answer-quality.after-fix.json',
    generatedAt: '2026-06-02T08:00:00.000Z',
    config: { judgeMode: 'deterministic' },
    modes: {
      agentic: agenticModeEval(),
    },
  })
  const generic = makeReport({
    file: 'latest-agentic-report.json',
    generatedAt: '2026-06-02T08:00:00.000Z',
    config: { judgeMode: 'deterministic' },
    modes: {
      agentic: agenticModeEval(),
    },
  })

  const rollup = summarizeAgenticReports([generic, specific])

  assert.equal(rollup.reports.length, 1)
  assert.equal(rollup.reports[0].file, 'latest-agentic-report.deepseek-v4-flash.holdout-answer-quality.after-fix.json')
  assert.ok(rollup.currentSignals.answerQuality)
  assert.equal(rollup.currentSignals.answerQuality.file, 'latest-agentic-report.deepseek-v4-flash.holdout-answer-quality.after-fix.json')
})

test('renderAgenticRollupMd includes coverage and current signal tables', () => {
  const rollup = summarizeAgenticReports([
    makeReport({
      file: 'pro.json',
      generatedAt: '2026-06-02T05:34:12.609Z',
      config: { judgeMode: 'both' },
      modes: {
        agentic: agenticModeEval({
          answerQuality: {
            scored: true,
            deterministicPass: true,
            requiredAssertions: { coverage: 1 },
            forbiddenAssertions: { violated: [] },
            citationSupport: { valid: true },
            llmJudge: { correctness: 1, faithfulness: 0.9, citationSupport: 1, passes: true },
          },
        }),
      },
    }),
  ])

  const md = renderAgenticRollupMd({
    generatedAt: '2026-06-03T00:00:00.000Z',
    rollup,
  })

  assert.match(md, /^# RAG Agentic Eval Rollup/m)
  assert.match(md, /## Current Signals/)
  assert.match(md, /answer-quality \+ LLM judge/)
  assert.match(md, /pro\.json/)
  assert.match(md, /LLM pass/)
})
