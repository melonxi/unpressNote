#!/usr/bin/env node

/* eslint-disable no-console */

const fs = require('node:fs')
const path = require('node:path')

function combinedTermSignal(candidate) {
  const signals = candidate?.rerankSignals || {}
  return Number(signals.tokenOverlap || 0)
    + Number(signals.headingOverlap || 0)
    + Number(signals.exactPhrase || 0)
}

function collectCalibrationRows(report, { retriever = 'multi-query' } = {}) {
  const rows = []
  for (const result of report?.results || []) {
    const entry = result?.byRetriever?.[retriever]
    if (entry?.answerReadiness?.answerReady !== true) continue
    const candidates = entry?.trace?.candidates || []
    if (!candidates[0] || !Number.isFinite(candidates[0].rerankScore)) continue
    const topScore = candidates[0].rerankScore
    const secondScore = Number.isFinite(candidates[1]?.rerankScore) ? candidates[1].rerankScore : topScore
    rows.push({
      id: result.id,
      topScore,
      scoreMargin: topScore - secondScore,
      combinedTermSignal: combinedTermSignal(candidates[0]),
    })
  }
  return rows
}

function percentile(values, p) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.max(0, Math.ceil(sorted.length * p) - 1)
  return sorted[Math.min(index, sorted.length - 1)]
}

function recommendThresholds(rows) {
  const scores = rows.map((row) => row.topScore).filter(Number.isFinite)
  const margins = rows.map((row) => row.scoreMargin).filter(Number.isFinite)
  const termSignals = rows.map((row) => row.combinedTermSignal).filter(Number.isFinite)
  return {
    count: rows.length,
    distributions: {
      topScore: { p10: percentile(scores, 0.1), p25: percentile(scores, 0.25), p50: percentile(scores, 0.5) },
      scoreMargin: { p10: percentile(margins, 0.1), p25: percentile(margins, 0.25), p50: percentile(margins, 0.5) },
      combinedTermSignal: { p10: percentile(termSignals, 0.1), p25: percentile(termSignals, 0.25), p50: percentile(termSignals, 0.5) },
    },
    thresholds: {
      CONFIDENT_SCORE_THRESHOLD: percentile(scores, 0.1),
      CONFIDENT_MARGIN_THRESHOLD: percentile(margins, 0.1),
      CONFIDENT_TERM_SIGNAL_THRESHOLD: percentile(termSignals, 0.1),
    },
  }
}

function resolveConfig(env = process.env) {
  return {
    reportPath: env.AIDOC_READINESS_CALIBRATION_REPORT || 'docs/rag/eval/latest-report.json',
    outputPath: env.AIDOC_READINESS_CALIBRATION_OUTPUT || 'docs/rag/eval/latest-readiness-threshold-calibration.json',
    retriever: env.AIDOC_READINESS_CALIBRATION_RETRIEVER || 'multi-query',
  }
}

function main() {
  const config = resolveConfig(process.env)
  const report = JSON.parse(fs.readFileSync(config.reportPath, 'utf8'))
  const rows = collectCalibrationRows(report, { retriever: config.retriever })
  const recommendation = recommendThresholds(rows)
  const output = { config, rows, recommendation }
  fs.mkdirSync(path.dirname(config.outputPath), { recursive: true })
  fs.writeFileSync(config.outputPath, `${JSON.stringify(output, null, 2)}\n`)
  console.log(`Calibration rows: ${rows.length}`)
  console.log(`Recommended thresholds: ${JSON.stringify(recommendation.thresholds)}`)
  console.log(`Output: ${config.outputPath}`)
}

if (require.main === module) main()

module.exports = {
  collectCalibrationRows,
  percentile,
  recommendThresholds,
  resolveConfig,
}
