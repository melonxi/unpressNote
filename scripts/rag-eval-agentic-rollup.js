#!/usr/bin/env node

/* eslint-disable no-console */

const fs = require('node:fs')
const path = require('node:path')

const {
  discoverAgenticReportPaths,
  readAgenticReports,
  renderAgenticRollupMd,
  summarizeAgenticReports,
} = require('./rag-eval-agentic-rollup-lib')

function splitList(value) {
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean)
}

function ensureParentDir(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
}

function resolveConfig(env = process.env) {
  const reportDir = env.AIDOC_AGENTIC_ROLLUP_DIR || 'docs/rag/eval'
  const reportPaths = splitList(env.AIDOC_AGENTIC_ROLLUP_REPORTS)
  return {
    reportPaths: reportPaths.length ? reportPaths : discoverAgenticReportPaths(reportDir),
    outputPath: env.AIDOC_AGENTIC_ROLLUP_OUTPUT || 'docs/rag/eval/latest-agentic-rollup.md',
  }
}

function main() {
  const config = resolveConfig(process.env)
  const reports = readAgenticReports(config.reportPaths)
  const rollup = summarizeAgenticReports(reports)
  const markdown = renderAgenticRollupMd({
    generatedAt: new Date().toISOString(),
    rollup,
  })

  ensureParentDir(config.outputPath)
  fs.writeFileSync(config.outputPath, `${markdown}\n`)
  console.log(`Wrote ${config.outputPath}`)
  console.log(`Reports: ${rollup.reports.length}`)
}

if (require.main === module) {
  main()
}

module.exports = {
  resolveConfig,
}
