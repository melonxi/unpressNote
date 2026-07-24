#!/usr/bin/env node

/* eslint-disable no-console */

const fs = require('node:fs')
const path = require('node:path')
const {
  buildReadinessConfigFingerprint,
  calibrationFingerprintEnvKey,
  normalizeStrategyName,
  resolveReadinessThresholds,
} = require('../electron/aiGeneration/tools/readinessThresholds')

function combinedTermSignal(candidate) {
  const signals = candidate?.rerankSignals || {}
  return Number(signals.tokenOverlap || 0)
    + Number(signals.headingOverlap || 0)
    + Number(signals.exactPhrase || 0)
}

function inferStrategyFromRetrieverName(retriever) {
  return normalizeStrategyName(retriever)
}

/**
 * Collect calibration rows from a retrieval report.
 * Includes both answer-ready and not-ready so holdout can check false-positive rate.
 */
function collectCalibrationRows(report, { retriever = 'multi-query', answerReadyOnly = false } = {}) {
  const rows = []
  for (const result of report?.results || []) {
    const entry = result?.byRetriever?.[retriever]
    if (!entry) continue
    const answerReady = entry?.answerReadiness?.answerReady === true
    if (answerReadyOnly && !answerReady) continue
    const candidates = entry?.trace?.candidates || []
    if (!candidates[0] || !Number.isFinite(candidates[0].rerankScore)) continue
    const topScore = candidates[0].rerankScore
    const secondScore = Number.isFinite(candidates[1]?.rerankScore) ? candidates[1].rerankScore : topScore
    rows.push({
      id: result.id,
      retriever,
      strategy: inferStrategyFromRetrieverName(entry?.trace?.retriever || retriever),
      answerReady,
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

function splitTrainHoldout(rows, { holdoutRatio = 0.2, seed = 42 } = {}) {
  if (!rows.length) return { train: [], holdout: [] }
  // Deterministic shuffle by id hash for stable splits across runs.
  const ranked = [...rows].sort((a, b) => {
    const ha = hashString(`${seed}:${a.id}`)
    const hb = hashString(`${seed}:${b.id}`)
    return ha - hb || String(a.id).localeCompare(String(b.id))
  })
  const holdoutCount = Math.max(1, Math.floor(ranked.length * holdoutRatio))
  if (ranked.length < 5) {
    return { train: ranked, holdout: ranked.slice(-Math.min(1, ranked.length)) }
  }
  const holdout = ranked.slice(0, holdoutCount)
  const train = ranked.slice(holdoutCount)
  return { train, holdout }
}

function hashString(text) {
  let h = 0
  for (let i = 0; i < text.length; i += 1) {
    h = ((h << 5) - h) + text.charCodeAt(i)
    h |= 0
  }
  return h
}

function passesThresholds(row, thresholds) {
  return row.topScore >= thresholds.CONFIDENT_SCORE_THRESHOLD
    && row.scoreMargin >= thresholds.CONFIDENT_MARGIN_THRESHOLD
    && row.combinedTermSignal >= thresholds.CONFIDENT_TERM_SIGNAL_THRESHOLD
}

function evaluateThresholdRows(rows, thresholds) {
  const ready = rows.filter((row) => row.answerReady)
  const notReady = rows.filter((row) => !row.answerReady)
  const readyMisses = ready.filter((row) => !passesThresholds(row, thresholds)).length
  const falseConfident = notReady.filter((row) => passesThresholds(row, thresholds)).length
  return {
    answerReadyMissRate: ready.length ? readyMisses / ready.length : null,
    notReadyFalseConfidentRate: notReady.length ? falseConfident / notReady.length : null,
  }
}

function thresholdCandidates(values, floor) {
  const sorted = [...new Set(values.filter(Number.isFinite).filter((value) => value >= floor))]
    .sort((a, b) => a - b)
  if (sorted.length <= 32) return sorted
  return [...new Set(Array.from({ length: 21 }, (_, i) => percentile(sorted, i / 20)))]
}

function recommendThresholds(rows, { maxNotReadyFalseConfidentRate = 0.1 } = {}) {
  const ready = rows.filter((row) => row.answerReady)
  const notReady = rows.filter((row) => !row.answerReady)
  const source = ready.length ? ready : rows
  const scores = source.map((row) => row.topScore).filter(Number.isFinite)
  const margins = source.map((row) => row.scoreMargin).filter(Number.isFinite)
  const termSignals = source.map((row) => row.combinedTermSignal).filter(Number.isFinite)
  const baseline = {
    CONFIDENT_SCORE_THRESHOLD: percentile(scores, 0.1),
    CONFIDENT_MARGIN_THRESHOLD: percentile(margins, 0.1),
    CONFIDENT_TERM_SIGNAL_THRESHOLD: percentile(termSignals, 0.1),
  }
  let thresholds = baseline

  // Never loosen the positive lower-tail gates. When negatives exist, search stricter
  // combinations and keep the one with best ready recall under the false-confident cap.
  if (ready.length > 0 && notReady.length > 0 && Object.values(baseline).every(Number.isFinite)) {
    const scoreCandidates = thresholdCandidates(rows.map((row) => row.topScore), baseline.CONFIDENT_SCORE_THRESHOLD)
    const marginCandidates = thresholdCandidates(rows.map((row) => row.scoreMargin), baseline.CONFIDENT_MARGIN_THRESHOLD)
    const termCandidates = thresholdCandidates(rows.map((row) => row.combinedTermSignal), baseline.CONFIDENT_TERM_SIGNAL_THRESHOLD)
    let best = null
    for (const score of scoreCandidates) {
      for (const margin of marginCandidates) {
        for (const termSignal of termCandidates) {
          const candidate = {
            CONFIDENT_SCORE_THRESHOLD: score,
            CONFIDENT_MARGIN_THRESHOLD: margin,
            CONFIDENT_TERM_SIGNAL_THRESHOLD: termSignal,
          }
          const metrics = evaluateThresholdRows(rows, candidate)
          if (metrics.notReadyFalseConfidentRate > maxNotReadyFalseConfidentRate) continue
          if (
            !best
            || metrics.answerReadyMissRate < best.metrics.answerReadyMissRate
            || (
              metrics.answerReadyMissRate === best.metrics.answerReadyMissRate
              && metrics.notReadyFalseConfidentRate < best.metrics.notReadyFalseConfidentRate
            )
          ) {
            best = { thresholds: candidate, metrics }
          }
        }
      }
    }
    if (best) thresholds = best.thresholds
  }

  return {
    count: source.length,
    answerReadyCount: ready.length,
    notReadyCount: rows.length - ready.length,
    distributions: {
      topScore: { p10: percentile(scores, 0.1), p25: percentile(scores, 0.25), p50: percentile(scores, 0.5) },
      scoreMargin: { p10: percentile(margins, 0.1), p25: percentile(margins, 0.25), p50: percentile(margins, 0.5) },
      combinedTermSignal: { p10: percentile(termSignals, 0.1), p25: percentile(termSignals, 0.25), p50: percentile(termSignals, 0.5) },
    },
    thresholds,
    trainingEval: evaluateThresholdRows(rows, thresholds),
    optimizedWithNegatives: ready.length > 0 && notReady.length > 0,
  }
}

/**
 * Holdout check: how many answerReady rows fall below recommended gates (miss rate),
 * and how many not-ready rows would still pass all three gates (false confident rate).
 */
function evaluateHoldout(holdoutRows, thresholds) {
  if (!thresholds || !holdoutRows.length) {
    return { holdoutCount: holdoutRows.length, answerReadyMissRate: null, notReadyFalseConfidentRate: null }
  }
  const ready = holdoutRows.filter((r) => r.answerReady)
  const notReady = holdoutRows.filter((r) => !r.answerReady)
  const passes = (row) => passesThresholds(row, thresholds)
  const readyMisses = ready.filter((r) => !passes(r)).length
  const notReadyFalse = notReady.filter((r) => passes(r)).length
  return {
    holdoutCount: holdoutRows.length,
    answerReadyCount: ready.length,
    notReadyCount: notReady.length,
    answerReadyMissRate: ready.length ? readyMisses / ready.length : null,
    notReadyFalseConfidentRate: notReady.length ? notReadyFalse / notReady.length : null,
  }
}

function calibrateForRetriever(report, retriever, {
  holdoutRatio,
  seed,
  maxNotReadyFalseConfidentRate = 0.1,
  maxAnswerReadyMissRate = 0.25,
} = {}) {
  const rows = collectCalibrationRows(report, { retriever, answerReadyOnly: false })
  const strategy = normalizeStrategyName(retriever)
  const { train, holdout } = splitTrainHoldout(rows, { holdoutRatio, seed })
  const recommendation = recommendThresholds(train, { maxNotReadyFalseConfidentRate })
  const holdoutEval = evaluateHoldout(holdout, recommendation.thresholds)
  const adoptable = (
    (holdoutEval.notReadyFalseConfidentRate == null
      || holdoutEval.notReadyFalseConfidentRate <= maxNotReadyFalseConfidentRate)
    && (holdoutEval.answerReadyMissRate == null
      || holdoutEval.answerReadyMissRate <= maxAnswerReadyMissRate)
  )
  const mergedThresholds = {
    ...resolveReadinessThresholds({ strategy }),
    ...Object.fromEntries(
      Object.entries(recommendation.thresholds).filter(([, v]) => v != null),
    ),
    strategy,
  }
  const fingerprint = buildReadinessConfigFingerprint({
    strategy,
    thresholds: mergedThresholds,
  })
  return {
    retriever,
    strategy,
    rows,
    trainIds: train.map((r) => r.id),
    holdoutIds: holdout.map((r) => r.id),
    recommendation,
    holdoutEval,
    adoptable,
    fingerprint,
    adoption: adoptable ? {
      envKey: calibrationFingerprintEnvKey(strategy),
      fingerprintHash: fingerprint.hash,
    } : null,
    note: recommendation.answerReadyCount === 0
      ? 'No answer-ready rows; recommendation used all rows and may be unreliable.'
      : null,
  }
}

function resolveConfig(env = process.env) {
  const retrieversRaw = env.AIDOC_READINESS_CALIBRATION_RETRIEVERS
    || env.AIDOC_READINESS_CALIBRATION_RETRIEVER
    || 'multi-query'
  const retrievers = String(retrieversRaw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return {
    reportPath: env.AIDOC_READINESS_CALIBRATION_REPORT || 'docs/rag/eval/latest-report.json',
    outputPath: env.AIDOC_READINESS_CALIBRATION_OUTPUT || 'docs/rag/eval/latest-readiness-threshold-calibration.json',
    retrievers,
    // keep single-retriever alias for older callers/tests
    retriever: retrievers[0],
    holdoutRatio: Number(env.AIDOC_READINESS_CALIBRATION_HOLDOUT_RATIO || 0.2),
    seed: Number(env.AIDOC_READINESS_CALIBRATION_SEED || 42),
    maxNotReadyFalseConfidentRate: Number(env.AIDOC_READINESS_MAX_FALSE_CONFIDENT_RATE || 0.1),
    maxAnswerReadyMissRate: Number(env.AIDOC_READINESS_MAX_READY_MISS_RATE || 0.25),
  }
}

function main() {
  const config = resolveConfig(process.env)
  const report = JSON.parse(fs.readFileSync(config.reportPath, 'utf8'))
  const byRetriever = {}
  for (const retriever of config.retrievers) {
    byRetriever[retriever] = calibrateForRetriever(report, retriever, {
      holdoutRatio: config.holdoutRatio,
      seed: config.seed,
      maxNotReadyFalseConfidentRate: config.maxNotReadyFalseConfidentRate,
      maxAnswerReadyMissRate: config.maxAnswerReadyMissRate,
    })
  }
  // Back-compat top-level fields for the primary retriever.
  const primary = byRetriever[config.retriever]
  const output = {
    config,
    calibratedAt: new Date().toISOString(),
    byRetriever,
    // legacy single-retriever shape
    rows: primary?.rows || [],
    recommendation: primary?.recommendation || null,
    holdoutEval: primary?.holdoutEval || null,
    fingerprint: primary?.fingerprint || null,
    warning: [
      'Absolute score thresholds are strategy-specific.',
      'Do not copy heuristic CONFIDENT_SCORE_THRESHOLD onto cross-encoder runs.',
      'After changing rerank weights, RRF params, models, or feature flags, re-run this script',
      'and update STRATEGY_SCORE_THRESHOLDS in readinessThresholds.js when adopting new values.',
    ].join(' '),
  }
  fs.mkdirSync(path.dirname(config.outputPath), { recursive: true })
  fs.writeFileSync(config.outputPath, `${JSON.stringify(output, null, 2)}\n`)
  console.log(`Retrievers: ${config.retrievers.join(', ')}`)
  for (const [name, block] of Object.entries(byRetriever)) {
    console.log(
      `[${name}/${block.strategy}] trainReady≈${block.recommendation.answerReadyCount} `
      + `thresholds=${JSON.stringify(block.recommendation.thresholds)} `
      + `holdoutMiss=${block.holdoutEval.answerReadyMissRate} `
      + `fp=${block.fingerprint.hash}`,
    )
  }
  console.log(`Output: ${config.outputPath}`)
}

if (require.main === module) main()

module.exports = {
  collectCalibrationRows,
  percentile,
  recommendThresholds,
  resolveConfig,
  splitTrainHoldout,
  evaluateHoldout,
  evaluateThresholdRows,
  passesThresholds,
  calibrateForRetriever,
  inferStrategyFromRetrieverName,
}
