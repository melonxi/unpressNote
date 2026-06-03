#!/usr/bin/env node

/* eslint-disable no-console */

const fs = require('node:fs')
const path = require('node:path')
const {
  buildAdaptiveOutcomeComparison,
} = require('./rag-eval-agentic-lib')

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`)
}

function resolveConfig(env = process.env) {
  const adaptivePath = env.AIDOC_AGENTIC_COMPARE_ADAPTIVE_REPORT
  const baselinePath = env.AIDOC_AGENTIC_COMPARE_BASELINE_REPORT
  const outputPath = env.AIDOC_AGENTIC_COMPARE_OUTPUT || 'docs/rag/eval/latest-agentic-adaptive-comparison.json'
  if (!adaptivePath) throw new Error('AIDOC_AGENTIC_COMPARE_ADAPTIVE_REPORT is required')
  if (!baselinePath) throw new Error('AIDOC_AGENTIC_COMPARE_BASELINE_REPORT is required')
  return { adaptivePath, baselinePath, outputPath }
}

function main() {
  const config = resolveConfig(process.env)
  const comparison = buildAdaptiveOutcomeComparison({
    adaptiveReport: readJson(config.adaptivePath),
    baselineReport: readJson(config.baselinePath),
  })
  writeJson(config.outputPath, comparison)
  console.log(`Joined questions: ${comparison.joinedCount}`)
  console.log(`Deterministic pass delta: ${comparison.summary.deterministicPassDelta}`)
  console.log(`Assertion coverage delta: ${comparison.summary.assertionCoverageDelta}`)
  console.log(`Comparison: ${config.outputPath}`)
}

if (require.main === module) {
  main()
}

module.exports = { resolveConfig }
