import test from 'node:test'
import assert from 'node:assert/strict'

import {
  collectCalibrationRows,
  percentile,
  recommendThresholds,
  resolveConfig,
  splitTrainHoldout,
  evaluateHoldout,
  inferStrategyFromRetrieverName,
} from './rag-calibrate-readiness-thresholds'

function candidate(score: number, signals: Record<string, number> = {}) {
  return {
    rerankScore: score,
    rerankSignals: {
      tokenOverlap: 0.3,
      headingOverlap: 0.2,
      exactPhrase: 0,
      ...signals,
    },
  }
}

test('collectCalibrationRows extracts ready and not-ready rows with strategy', () => {
  const report = {
    results: [
      {
        id: 'q-ready',
        byRetriever: {
          'multi-query': {
            answerReadiness: { answerReady: true },
            trace: {
              retriever: 'multi-query',
              candidates: [candidate(6, { exactPhrase: 1 }), candidate(4)],
            },
          },
        },
      },
      {
        id: 'q-not-ready',
        byRetriever: {
          'multi-query': {
            answerReadiness: { answerReady: false },
            trace: { retriever: 'multi-query', candidates: [candidate(3), candidate(2)] },
          },
        },
      },
    ],
  }

  const rows = collectCalibrationRows(report, { retriever: 'multi-query' })

  assert.equal(rows.length, 2)
  assert.equal(rows[0].id, 'q-ready')
  assert.equal(rows[0].answerReady, true)
  assert.equal(rows[0].strategy, 'heuristic')
  assert.equal(rows[0].topScore, 6)
  assert.equal(rows[0].scoreMargin, 2)
  assert.equal(rows[0].combinedTermSignal, 1.5)
  assert.equal(rows[1].answerReady, false)
})

test('collectCalibrationRows can filter answer-ready only', () => {
  const report = {
    results: [
      {
        id: 'q-ready',
        byRetriever: {
          'multi-query': {
            answerReadiness: { answerReady: true },
            trace: { candidates: [candidate(6), candidate(4)] },
          },
        },
      },
      {
        id: 'q-not-ready',
        byRetriever: {
          'multi-query': {
            answerReadiness: { answerReady: false },
            trace: { candidates: [candidate(3), candidate(2)] },
          },
        },
      },
    ],
  }
  const rows = collectCalibrationRows(report, { retriever: 'multi-query', answerReadyOnly: true })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, 'q-ready')
})

test('percentile and recommendThresholds use lower-tail answer-ready distribution', () => {
  assert.equal(percentile([10, 2, 6], 0.5), 6)
  const recommendation = recommendThresholds([
    { answerReady: true, topScore: 5, scoreMargin: 0.8, combinedTermSignal: 0.9 },
    { answerReady: true, topScore: 7, scoreMargin: 1.2, combinedTermSignal: 1.4 },
    { answerReady: true, topScore: 9, scoreMargin: 2.2, combinedTermSignal: 1.8 },
    { answerReady: false, topScore: 1, scoreMargin: 0.01, combinedTermSignal: 0 },
  ])

  assert.equal(recommendation.count, 3)
  assert.equal(recommendation.answerReadyCount, 3)
  assert.equal(recommendation.thresholds.CONFIDENT_SCORE_THRESHOLD, 5)
  assert.equal(recommendation.thresholds.CONFIDENT_MARGIN_THRESHOLD, 0.8)
  assert.equal(recommendation.thresholds.CONFIDENT_TERM_SIGNAL_THRESHOLD, 0.9)
})

test('recommendThresholds tightens gates when a not-ready row passes the positive baseline', () => {
  const recommendation = recommendThresholds([
    { answerReady: true, topScore: 5, scoreMargin: 0.8, combinedTermSignal: 0.9 },
    { answerReady: true, topScore: 7, scoreMargin: 1.2, combinedTermSignal: 1.4 },
    { answerReady: false, topScore: 6, scoreMargin: 1, combinedTermSignal: 1.1 },
  ], { maxNotReadyFalseConfidentRate: 0 })

  assert.equal(recommendation.optimizedWithNegatives, true)
  assert.equal(recommendation.trainingEval.notReadyFalseConfidentRate, 0)
  assert.notDeepEqual(recommendation.thresholds, {
    CONFIDENT_SCORE_THRESHOLD: 5,
    CONFIDENT_MARGIN_THRESHOLD: 0.8,
    CONFIDENT_TERM_SIGNAL_THRESHOLD: 0.9,
  })
})

test('splitTrainHoldout is deterministic for a seed', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    id: `q${i}`,
    answerReady: i % 2 === 0,
    topScore: i,
    scoreMargin: 0.1,
    combinedTermSignal: 0.2,
  }))
  const a = splitTrainHoldout(rows, { holdoutRatio: 0.2, seed: 7 })
  const b = splitTrainHoldout(rows, { holdoutRatio: 0.2, seed: 7 })
  assert.deepEqual(a.holdout.map((r) => r.id), b.holdout.map((r) => r.id))
  assert.equal(a.holdout.length, 2)
  assert.equal(a.train.length, 8)
})

test('evaluateHoldout reports miss and false-confident rates', () => {
  const thresholds = {
    CONFIDENT_SCORE_THRESHOLD: 5,
    CONFIDENT_MARGIN_THRESHOLD: 0.5,
    CONFIDENT_TERM_SIGNAL_THRESHOLD: 0.5,
  }
  const holdout = [
    { answerReady: true, topScore: 6, scoreMargin: 1, combinedTermSignal: 1 },
    { answerReady: true, topScore: 4, scoreMargin: 1, combinedTermSignal: 1 },
    { answerReady: false, topScore: 9, scoreMargin: 2, combinedTermSignal: 2 },
    { answerReady: false, topScore: 1, scoreMargin: 0, combinedTermSignal: 0 },
  ]
  const evalResult = evaluateHoldout(holdout, thresholds)
  assert.equal(evalResult.answerReadyMissRate, 0.5)
  assert.equal(evalResult.notReadyFalseConfidentRate, 0.5)
})

test('inferStrategyFromRetrieverName maps cross-encoder retrievers', () => {
  assert.equal(inferStrategyFromRetrieverName('multi-query'), 'heuristic')
  assert.equal(inferStrategyFromRetrieverName('hybrid-cross-encoder'), 'cross-encoder')
})

test('resolveConfig accepts multi-retriever list and holdout knobs', () => {
  assert.deepEqual(resolveConfig({
    AIDOC_READINESS_CALIBRATION_REPORT: 'report.json',
    AIDOC_READINESS_CALIBRATION_OUTPUT: 'out.json',
    AIDOC_READINESS_CALIBRATION_RETRIEVERS: 'multi-query,hybrid-cross-encoder',
    AIDOC_READINESS_CALIBRATION_HOLDOUT_RATIO: '0.25',
    AIDOC_READINESS_CALIBRATION_SEED: '9',
  }), {
    reportPath: 'report.json',
    outputPath: 'out.json',
    retrievers: ['multi-query', 'hybrid-cross-encoder'],
    retriever: 'multi-query',
    holdoutRatio: 0.25,
    seed: 9,
    maxNotReadyFalseConfidentRate: 0.1,
    maxAnswerReadyMissRate: 0.25,
  })
})
