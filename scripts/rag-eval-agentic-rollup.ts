#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'

import {
  discoverAgenticReportPaths,
  readAgenticReports,
  renderAgenticRollupMd,
  summarizeAgenticReports,
} from './rag-eval-agentic-rollup-lib'

function splitList(value: unknown): string[] {
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean)
}

function ensureParentDir(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
}

function resolveConfig(env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env): { reportPaths: string[]; outputPath: string } {
  const reportDir = env.AIDOC_AGENTIC_ROLLUP_DIR || 'docs/rag/eval'
  const reportPaths = splitList(env.AIDOC_AGENTIC_ROLLUP_REPORTS)
  return {
    reportPaths: reportPaths.length ? reportPaths : discoverAgenticReportPaths(reportDir),
    outputPath: env.AIDOC_AGENTIC_ROLLUP_OUTPUT || 'docs/rag/eval/latest-agentic-rollup.md',
  }
}

function main(): void {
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

export { resolveConfig }
