type MetricValue = number | null | undefined

interface RetrieverMetrics {
  hitRateAtK?: MetricValue
  recallAtK?: MetricValue
  precisionAtK?: MetricValue
  ndcgAtK?: MetricValue
  mapAtK?: MetricValue
  mrr?: MetricValue
  answerReadiness?: { answerReadyRate?: MetricValue; pointCoverage?: MetricValue }
  latency?: { p50Ms?: MetricValue; p95Ms?: MetricValue }
}

interface CategoryMetrics {
  questionCount: number
  byRetriever?: Record<string, Pick<RetrieverMetrics, 'mrr'>>
  byRetrieverRewritten?: Record<string, Pick<RetrieverMetrics, 'mrr'>>
}

interface EvaluationExpectation {
  name: string
  metric: string
  met: boolean
  category?: string
  categories?: string[]
  winner?: string
  expectation?: string
  left: { retriever: string; variant?: string; value?: MetricValue }
  right: { retriever: string; variant?: string; value?: MetricValue }
  delta?: MetricValue
}

interface PerQuestionDelta {
  questionId: string
  category?: string
  direction: string
  from: string
  to: string
  delta?: {
    mrr?: MetricValue
    recallAtK?: MetricValue
    precisionAtK?: MetricValue
    ndcgAtK?: MetricValue
    averagePrecisionAtK?: MetricValue
  }
}

export interface RetrievalEvaluationSummary {
  questions?: number
  scoredQuestions?: number
  unscoredQuestions?: number
  byRetriever?: Record<string, RetrieverMetrics>
  byCategory?: Record<string, CategoryMetrics>
  expectations?: EvaluationExpectation[]
  topPerQuestionDeltas?: PerQuestionDelta[]
  [field: string]: unknown
}

function fmt(value: unknown, digits = 2): string {
  if (value == null) return 'n/a'
  return Number(value).toFixed(digits)
}

function fmtSigned(value: unknown, digits = 2): string {
  if (value == null) return 'n/a'
  const num = Number(value)
  const fixed = num.toFixed(digits)
  return num > 0 ? `+${fixed}` : fixed
}

function fmtLatency(p50: MetricValue, p95: MetricValue): string {
  if (p50 == null || p95 == null) return 'n/a'
  return `${Math.round(p50)} / ${Math.round(p95)}`
}

function tableRow(cells: unknown[]): string {
  return `| ${cells.join(' | ')} |`
}

function renderOverall(byRetriever: Record<string, RetrieverMetrics>): string {
  const names = Object.keys(byRetriever)
  if (names.length === 0) return ''
  const lines = []
  lines.push('## Overall')
  lines.push('')
  lines.push(tableRow(['retriever', 'hit@5', 'recall@5', 'precision@5', 'nDCG@5', 'MAP@5', 'MRR', 'AnsReady', 'PointCov', 'p50/p95 (ms)']))
  lines.push(tableRow(['---', '---', '---', '---', '---', '---', '---', '---', '---', '---']))
  for (const name of names) {
    const m = byRetriever[name]
    lines.push(tableRow([
      name,
      fmt(m.hitRateAtK),
      fmt(m.recallAtK),
      fmt(m.precisionAtK),
      fmt(m.ndcgAtK),
      fmt(m.mapAtK),
      fmt(m.mrr),
      fmt(m.answerReadiness?.answerReadyRate),
      fmt(m.answerReadiness?.pointCoverage),
      fmtLatency(m.latency?.p50Ms, m.latency?.p95Ms),
    ]))
  }
  return lines.join('\n')
}

function renderCategoryMatrix(byCategory: Record<string, CategoryMetrics> | undefined, retrievers: string[]): string {
  if (!byCategory || Object.keys(byCategory).length === 0) return ''
  const lines = []
  lines.push('## By category (MRR)')
  lines.push('')
  lines.push(tableRow(['category (n)', ...retrievers]))
  lines.push(tableRow(['---', ...retrievers.map(() => '---')]))
  for (const cat of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'X', '?']) {
    const entry = byCategory[cat]
    if (!entry) continue
    if (cat === 'G' && entry.byRetrieverRewritten) {
      lines.push(tableRow([
        `G (${entry.questionCount})`,
        ...retrievers.map(() => 'original vs rewritten'),
      ]))
      lines.push(tableRow([
        'G original',
        ...retrievers.map((r) => fmt(entry.byRetriever?.[r]?.mrr)),
      ]))
      lines.push(tableRow([
        'G rewritten',
        ...retrievers.map((r) => fmt(entry.byRetrieverRewritten?.[r]?.mrr)),
      ]))
    } else {
      lines.push(tableRow([
        `${cat} (${entry.questionCount})`,
        ...retrievers.map((r) => fmt(entry.byRetriever?.[r]?.mrr)),
      ]))
    }
  }
  return lines.join('\n')
}

function renderExpectations(expectations: EvaluationExpectation[] | undefined): string {
  if (!Array.isArray(expectations) || expectations.length === 0) return ''
  const lines = []
  lines.push('## A1 / A2 / A3 / A4 expectations')
  lines.push('')
  for (const exp of expectations) {
    const ok = exp.met ? '✅' : '❌'
    lines.push(`### ${exp.name}`)
    lines.push('')
    const leftLabel = exp.left.variant
      ? `${exp.left.retriever} (${exp.left.variant})`
      : exp.left.retriever
    const rightLabel = exp.right.variant
      ? `${exp.right.retriever} (${exp.right.variant})`
      : exp.right.retriever
    lines.push(tableRow([leftLabel, rightLabel, `Δ ${exp.metric}`, 'met?']))
    lines.push(tableRow(['---', '---', '---', '---']))
    lines.push(tableRow([
      fmt(exp.left.value),
      fmt(exp.right.value),
      `**${fmtSigned(exp.delta)}**`,
      ok,
    ]))
    lines.push('')
  }
  return lines.join('\n')
}

function renderTopPerQuestion(topPerQuestionDeltas: PerQuestionDelta[] | undefined): string {
  const lines = []
  lines.push('## Top per-question wins / losses')
  lines.push('')
  if (!Array.isArray(topPerQuestionDeltas) || topPerQuestionDeltas.length === 0) {
    lines.push('_No non-zero per-question deltas._')
    return lines.join('\n')
  }
  lines.push(tableRow(['id', 'cat', 'direction', 'ΔMRR', 'ΔPrecision', 'ΔnDCG', 'ΔMAP', 'pair']))
  lines.push(tableRow(['---', '---', '---', '---', '---', '---', '---', '---']))
  for (const row of topPerQuestionDeltas) {
    lines.push(tableRow([
      row.questionId,
      row.category || '?',
      row.direction,
      fmtSigned(row.delta?.mrr),
      fmtSigned(row.delta?.precisionAtK),
      fmtSigned(row.delta?.ndcgAtK),
      fmtSigned(row.delta?.averagePrecisionAtK),
      `${row.from} -> ${row.to}`,
    ]))
  }
  return lines.join('\n')
}

export function renderMarkdownSummary({
  generatedAt,
  summary,
}: {
  generatedAt?: string
  summary: RetrievalEvaluationSummary
}): string {
  const lines = []
  lines.push('# RAG Eval Summary')
  lines.push('')
  lines.push(`> Generated by \`npm run eval:rag:retrieval\` on ${generatedAt || '<unknown>'}.`)
  lines.push(`> Fixture: ${summary.questions ?? '?'} questions${summary.scoredQuestions != null ? ` (${summary.scoredQuestions} scored, ${summary.unscoredQuestions ?? 0} unscored)` : ''}.`)
  lines.push('')

  const overall = renderOverall(summary.byRetriever || {})
  if (overall) { lines.push(overall); lines.push('') }

  const retrieverNames = Object.keys(summary.byRetriever || {})
  const matrix = renderCategoryMatrix(summary.byCategory, retrieverNames)
  if (matrix) { lines.push(matrix); lines.push('') }

  const exp = renderExpectations(summary.expectations)
  if (exp) { lines.push(exp); lines.push('') }

  lines.push(renderTopPerQuestion(summary.topPerQuestionDeltas))
  lines.push('')

  return lines.join('\n')
}
