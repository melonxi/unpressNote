#!/usr/bin/env node

export {}

const fs = require('node:fs')
const path = require('node:path')

const {
  aggregateAgenticGates,
  renderAgenticSummaryMd,
} = require('./rag-eval-agentic-lib.ts')
const {
  aggregateAgentTrace,
  renderAgentTraceSummaryMd,
} = require('./rag-eval-agentic-trace.ts')

type RecordValue = Record<string, unknown>

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

function write(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, content)
}

function main(): void {
  const reportPaths = required('AIDOC_AGENTIC_SHARD_REPORTS')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  if (reportPaths.length < 2) throw new Error('At least two shard reports are required')
  const reports = reportPaths.map((filePath) => JSON.parse(fs.readFileSync(filePath, 'utf8')) as RecordValue)
  const perQuestion = reports.flatMap((report) => (
    Array.isArray(report.perQuestion) ? report.perQuestion as RecordValue[] : []
  ))
  const ids = perQuestion.map((entry) => String(entry.id || ''))
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length) {
    throw new Error('Shard reports contain missing or duplicate question ids')
  }
  perQuestion.sort((left, right) => String(left.id).localeCompare(String(right.id)))
  const generatedAt = new Date().toISOString()
  const summary = aggregateAgenticGates(perQuestion)
  const traceSummary = aggregateAgentTrace(perQuestion)
  const outputReport = required('AIDOC_AGENTIC_MERGED_REPORT')
  const outputSummary = required('AIDOC_AGENTIC_MERGED_SUMMARY')
  const merged = {
    generatedAt,
    shardReports: reportPaths.map((filePath, index) => ({
      shardIndex: index,
      path: path.resolve(filePath),
      questionCount: Array.isArray(reports[index].perQuestion)
        ? (reports[index].perQuestion as unknown[]).length
        : 0,
      config: reports[index].config || null,
      runManifest: reports[index].runManifest || null,
    })),
    perQuestion,
    summary,
    traceSummary,
  }
  write(outputReport, `${JSON.stringify(merged, null, 2)}\n`)
  write(outputSummary, `${[
    renderAgenticSummaryMd({ generatedAt, perQuestion, summary }),
    renderAgentTraceSummaryMd(traceSummary),
  ].join('\n')}\n`)
  console.log(`merged ${perQuestion.length} questions from ${reportPaths.length} shards`)
  console.log(`report: ${path.resolve(outputReport)}`)
  console.log(`summary: ${path.resolve(outputSummary)}`)
}

main()
