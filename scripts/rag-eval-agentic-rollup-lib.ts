const fs = require('node:fs')
const path = require('node:path')

const { aggregateAgenticGates } = require('./rag-eval-agentic-lib.ts')

type NumericMetric = number | null | undefined

interface LlmJudgeMetrics {
  scored: number
  passRate: NumericMetric
  correctness: NumericMetric
  faithfulness: NumericMetric
  citationSupport: NumericMetric
}

interface PositiveMetrics {
  count: number
  hitRate: NumericMetric
}

interface NegativeMetrics {
  count: number
  toolCallRate: NumericMetric
}

interface RouterMetrics {
  scored: number
  searchDecisionAccuracy: NumericMetric
  noteAnswerDecisionAccuracy: NumericMetric
  abstentionAccuracy: NumericMetric
}

interface AnswerQualityMetrics {
  scored: number
  deterministicPassRate: NumericMetric
  assertionCoverage: NumericMetric
  citationSupportPassRate: NumericMetric
  llmJudge: LlmJudgeMetrics
}

interface ModeSummary {
  positive: PositiveMetrics
  negative: NegativeMetrics
  router: RouterMetrics
  answerQuality: AnswerQualityMetrics
}

interface AgenticGateSummary {
  byMode?: Record<string, Partial<ModeSummary>>
}

interface AgenticConfig {
  evalObjectives?: unknown
  judgeMode?: unknown
  evalSplit?: unknown
  skipModes?: unknown
  reportPath?: unknown
}

interface AgenticReport {
  generatedAt?: unknown
  config?: AgenticConfig
  perQuestion?: unknown
}

export interface AgenticReportInput {
  file?: string
  report: AgenticReport
}

interface AgenticReportSummary {
  file: string
  path: string | null
  generatedAt: string | null
  fixtureCount: number
  kind: string
  split: string
  objectives: string[]
  judgeMode: string
  skipModes: unknown[]
  agentic: ModeSummary
  forcedRag: ModeSummary
  summary: AgenticGateSummary
}

interface CurrentSignals {
  fullRun: AgenticReportSummary | null
  router: AgenticReportSummary | null
  abstention: AgenticReportSummary | null
  answerQuality: AgenticReportSummary | null
  llmJudge: AgenticReportSummary | null
}

export interface AgenticRollup {
  reports: AgenticReportSummary[]
  currentSignals: CurrentSignals
}

function fmtRate(value: NumericMetric): string {
  return value === null || value === undefined ? 'n/a' : `${(value * 100).toFixed(1)}%`
}

function fmtNumber(value: unknown): string {
  if (value === null || value === undefined) return 'n/a'
  if (!Number.isFinite(Number(value))) return String(value)
  return Number(value).toFixed(3).replace(/\.?0+$/, '')
}

function tableRow(cells: unknown[]): string {
  return `| ${cells.map((cell) => String(cell ?? 'n/a')).join(' | ')} |`
}

function basename(file: unknown): string {
  return path.basename(String(file || 'unknown'))
}

function objectiveList(config: AgenticConfig = {}): string[] {
  return Array.isArray(config.evalObjectives)
    ? config.evalObjectives.filter((item): item is string => typeof item === 'string')
    : []
}

function classifyReport(config: AgenticConfig = {}): string {
  const objectives = objectiveList(config)
  const hasRouter = objectives.includes('router') || objectives.includes('abstention')
  const hasAnswerQuality = objectives.includes('answer-quality') || objectives.includes('citation-support')
  const hasLlmJudge = typeof config.judgeMode === 'string' && ['llm', 'both'].includes(config.judgeMode)

  if (hasRouter) return 'router / abstention'
  if (hasAnswerQuality && hasLlmJudge) return 'answer-quality + LLM judge'
  if (hasAnswerQuality) return 'answer-quality deterministic'
  if (objectives.length === 0) return 'full agentic'
  return objectives.join(', ')
}

function modeSummary(summary: AgenticGateSummary, mode: string): ModeSummary {
  const modeBlock = summary.byMode?.[mode] || {}
  return {
    positive: { count: 0, hitRate: null, ...modeBlock.positive },
    negative: { count: 0, toolCallRate: null, ...modeBlock.negative },
    router: { scored: 0, searchDecisionAccuracy: null, noteAnswerDecisionAccuracy: null, abstentionAccuracy: null, ...modeBlock.router },
    answerQuality: {
      scored: 0,
      deterministicPassRate: null,
      assertionCoverage: null,
      citationSupportPassRate: null,
      llmJudge: { scored: 0, passRate: null, correctness: null, faithfulness: null, citationSupport: null },
      ...modeBlock.answerQuality,
    },
  }
}

export function summarizeAgenticReport({ file, report }: AgenticReportInput): AgenticReportSummary {
  if (!report || typeof report !== 'object') {
    throw new Error(`Invalid agentic report for ${file || 'unknown file'}`)
  }
  const config = report.config || {}
  const perQuestion = Array.isArray(report.perQuestion) ? report.perQuestion : []
  const summary = aggregateAgenticGates(perQuestion) as AgenticGateSummary
  const objectives = objectiveList(config)

  return {
    file: basename(file || config.reportPath),
    path: file || (typeof config.reportPath === 'string' ? config.reportPath : null),
    generatedAt: typeof report.generatedAt === 'string' ? report.generatedAt : null,
    fixtureCount: perQuestion.length,
    kind: classifyReport(config),
    split: typeof config.evalSplit === 'string' ? config.evalSplit : 'all',
    objectives,
    judgeMode: typeof config.judgeMode === 'string' ? config.judgeMode : 'deterministic',
    skipModes: Array.isArray(config.skipModes) ? config.skipModes : [],
    agentic: modeSummary(summary, 'agentic'),
    forcedRag: modeSummary(summary, 'forced-rag'),
    summary,
  }
}

function timestampMs(reportSummary: AgenticReportSummary | null | undefined): number {
  const value = Date.parse(reportSummary?.generatedAt || '')
  return Number.isFinite(value) ? value : 0
}

function latestReport(reports: AgenticReportSummary[], predicate: (report: AgenticReportSummary) => boolean): AgenticReportSummary | null {
  return reports
    .filter(predicate)
    .sort((a, b) => timestampMs(b) - timestampMs(a))[0] || null
}

function reportIdentity(report: AgenticReportSummary): string {
  const judge = report.agentic.answerQuality.llmJudge
  return [
    report.generatedAt,
    report.kind,
    report.split,
    report.objectives.join(','),
    report.judgeMode,
    report.fixtureCount,
    report.agentic.positive.count,
    report.agentic.negative.count,
    report.agentic.router.searchDecisionAccuracy,
    report.agentic.router.abstentionAccuracy,
    report.agentic.answerQuality.deterministicPassRate,
    judge.scored,
    judge.passRate,
  ].join('|')
}

function reportSpecificity(report: AgenticReportSummary): number {
  return report.file === 'latest-agentic-report.json' ? 0 : 1
}

function dedupeReports(reports: AgenticReportSummary[]): AgenticReportSummary[] {
  const byIdentity = new Map<string, AgenticReportSummary>()
  for (const report of reports) {
    const key = reportIdentity(report)
    const existing = byIdentity.get(key)
    if (!existing || reportSpecificity(report) > reportSpecificity(existing)) {
      byIdentity.set(key, report)
    }
  }
  return [...byIdentity.values()]
}

function hasRate(value: NumericMetric): boolean {
  return value !== null && value !== undefined
}

export function summarizeAgenticReports(reportInputs: AgenticReportInput[] = []): AgenticRollup {
  const reports = dedupeReports(reportInputs.map(summarizeAgenticReport))
    .sort((a, b) => timestampMs(b) - timestampMs(a) || a.file.localeCompare(b.file))

  return {
    reports,
    currentSignals: {
      fullRun: latestReport(reports, (report) => report.kind === 'full agentic'),
      router: latestReport(reports, (report) => {
        return report.kind === 'router / abstention'
          && report.agentic.router.scored > 0
          && (hasRate(report.agentic.router.searchDecisionAccuracy)
            || hasRate(report.agentic.router.noteAnswerDecisionAccuracy))
      }),
      abstention: latestReport(reports, (report) => {
        return report.kind === 'router / abstention'
          && hasRate(report.agentic.router.abstentionAccuracy)
      }),
      answerQuality: latestReport(reports, (report) => hasRate(report.agentic.answerQuality.deterministicPassRate)),
      llmJudge: latestReport(reports, (report) => report.agentic.answerQuality.llmJudge.scored > 0),
    },
  }
}

function currentSignalRows(currentSignals: CurrentSignals): unknown[][] {
  const rows: unknown[][] = []
  const full = currentSignals.fullRun
  rows.push([
    'full agentic',
    full?.file || 'n/a',
    full?.generatedAt || 'n/a',
    full ? `${full.fixtureCount} questions` : 'n/a',
    full ? `positive hit ${fmtRate(full.agentic.positive.hitRate)}, deterministic ${fmtRate(full.agentic.answerQuality.deterministicPassRate)}` : 'n/a',
  ])

  const router = currentSignals.router
  rows.push([
    'router',
    router?.file || 'n/a',
    router?.generatedAt || 'n/a',
    router ? `${router.agentic.router.scored} scored` : 'n/a',
    router ? `search ${fmtRate(router.agentic.router.searchDecisionAccuracy)}, note answer ${fmtRate(router.agentic.router.noteAnswerDecisionAccuracy)}` : 'n/a',
  ])

  const abstention = currentSignals.abstention
  rows.push([
    'abstention',
    abstention?.file || 'n/a',
    abstention?.generatedAt || 'n/a',
    abstention ? `${abstention.agentic.router.scored} router scored` : 'n/a',
    abstention ? `abstention ${fmtRate(abstention.agentic.router.abstentionAccuracy)}, negative tool ${fmtRate(abstention.agentic.negative.toolCallRate)}` : 'n/a',
  ])

  const answerQuality = currentSignals.answerQuality
  rows.push([
    'deterministic answer',
    answerQuality?.file || 'n/a',
    answerQuality?.generatedAt || 'n/a',
    answerQuality ? `${answerQuality.agentic.answerQuality.scored} scored` : 'n/a',
    answerQuality ? `pass ${fmtRate(answerQuality.agentic.answerQuality.deterministicPassRate)}, coverage ${fmtNumber(answerQuality.agentic.answerQuality.assertionCoverage)}, citations ${fmtRate(answerQuality.agentic.answerQuality.citationSupportPassRate)}` : 'n/a',
  ])

  const llmJudge = currentSignals.llmJudge
  const judge = llmJudge?.agentic.answerQuality.llmJudge
  rows.push([
    'LLM judge',
    llmJudge?.file || 'n/a',
    llmJudge?.generatedAt || 'n/a',
    judge ? `${judge.scored} scored` : 'n/a',
    judge ? `LLM pass ${fmtRate(judge.passRate)}, correctness ${fmtNumber(judge.correctness)}, faithfulness ${fmtNumber(judge.faithfulness)}, citation support ${fmtNumber(judge.citationSupport)}` : 'n/a',
  ])

  return rows
}

function renderReportMatrix(reports: AgenticReportSummary[] = []): string[] {
  const lines: string[] = []
  lines.push(tableRow([
    'report',
    'kind',
    'generated',
    'split',
    'objectives',
    'judge',
    'fixture',
    'agentic +/-',
    'search',
    'abstain',
    'det pass',
    'LLM scored',
    'LLM pass',
  ]))
  lines.push(tableRow(['---', '---', '---', '---', '---', '---', '---', '---', '---', '---', '---', '---', '---']))

  for (const report of reports) {
    const judge = report.agentic.answerQuality.llmJudge
    lines.push(tableRow([
      report.file,
      report.kind,
      report.generatedAt || 'n/a',
      report.split,
      report.objectives.length ? report.objectives.join(', ') : 'all',
      report.judgeMode,
      report.fixtureCount,
      `${report.agentic.positive.count || 0}/${report.agentic.negative.count || 0}`,
      fmtRate(report.agentic.router.searchDecisionAccuracy),
      fmtRate(report.agentic.router.abstentionAccuracy),
      fmtRate(report.agentic.answerQuality.deterministicPassRate),
      fmtNumber(judge.scored),
      fmtRate(judge.passRate),
    ]))
  }
  return lines
}

export function renderAgenticRollupMd({ generatedAt, rollup }: { generatedAt?: string; rollup?: AgenticRollup } = {}): string {
  const data = rollup || summarizeAgenticReports([])
  const lines = []
  lines.push('# RAG Agentic Eval Rollup')
  lines.push('')
  if (generatedAt) lines.push(`> Generated on ${generatedAt}.`)
  lines.push(`> Reports: ${data.reports.length}.`)
  lines.push('')

  lines.push('## Current Signals')
  lines.push('')
  lines.push(tableRow(['signal', 'source', 'generated', 'coverage', 'value']))
  lines.push(tableRow(['---', '---', '---', '---', '---']))
  for (const row of currentSignalRows(data.currentSignals)) lines.push(tableRow(row))
  lines.push('')

  lines.push('## Report Matrix')
  lines.push('')
  if (data.reports.length) {
    lines.push(...renderReportMatrix(data.reports))
  } else {
    lines.push('_No agentic report JSON files found._')
  }
  lines.push('')

  return lines.join('\n')
}

export function discoverAgenticReportPaths(reportDir = 'docs/rag/eval'): string[] {
  return fs.readdirSync(reportDir, { encoding: 'utf8' })
    .filter((file: string) => file.startsWith('latest-agentic-report') && file.endsWith('.json'))
    .map((file: string) => path.join(reportDir, file))
    .sort()
}

export function readAgenticReports(reportPaths: string[]): AgenticReportInput[] {
  return reportPaths.map((reportPath) => ({
    file: reportPath,
    report: JSON.parse(fs.readFileSync(reportPath, 'utf8')),
  }))
}

export { classifyReport }
