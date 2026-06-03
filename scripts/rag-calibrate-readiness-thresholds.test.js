const test = require('node:test')
const assert = require('node:assert/strict')

const {
  collectCalibrationRows,
  percentile,
  recommendThresholds,
  resolveConfig,
} = require('./rag-calibrate-readiness-thresholds')

function candidate(score, signals = {}) {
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

test('collectCalibrationRows extracts answer-ready top score, margin, and term signal', () => {
  const report = {
    results: [
      {
        id: 'q-ready',
        byRetriever: {
          'multi-query': {
            answerReadiness: { answerReady: true },
            trace: { candidates: [candidate(6, { exactPhrase: 1 }), candidate(4)] },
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

  const rows = collectCalibrationRows(report, { retriever: 'multi-query' })

  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, 'q-ready')
  assert.equal(rows[0].topScore, 6)
  assert.equal(rows[0].scoreMargin, 2)
  assert.equal(rows[0].combinedTermSignal, 1.5)
})

test('percentile and recommendThresholds use lower-tail answer-ready distribution', () => {
  assert.equal(percentile([10, 2, 6], 0.5), 6)
  const recommendation = recommendThresholds([
    { topScore: 5, scoreMargin: 0.8, combinedTermSignal: 0.9 },
    { topScore: 7, scoreMargin: 1.2, combinedTermSignal: 1.4 },
    { topScore: 9, scoreMargin: 2.2, combinedTermSignal: 1.8 },
  ])

  assert.equal(recommendation.count, 3)
  assert.equal(recommendation.thresholds.CONFIDENT_SCORE_THRESHOLD, 5)
  assert.equal(recommendation.thresholds.CONFIDENT_MARGIN_THRESHOLD, 0.8)
  assert.equal(recommendation.thresholds.CONFIDENT_TERM_SIGNAL_THRESHOLD, 0.9)
})

test('resolveConfig accepts report and output paths', () => {
  assert.deepEqual(resolveConfig({
    AIDOC_READINESS_CALIBRATION_REPORT: 'report.json',
    AIDOC_READINESS_CALIBRATION_OUTPUT: 'out.json',
    AIDOC_READINESS_CALIBRATION_RETRIEVER: 'multi-query+expand',
  }), {
    reportPath: 'report.json',
    outputPath: 'out.json',
    retriever: 'multi-query+expand',
  })
})
