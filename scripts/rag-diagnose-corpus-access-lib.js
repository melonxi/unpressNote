const crypto = require('node:crypto')

const {
  dedupeOverlap,
  headingPathEqual,
  renderHeadingContext,
  stripHeadingPrefix,
} = require('../electron/rag/retrieval/contextExpander')
const { tokenize } = require('../electron/rag/retrieval/bigramTokenizer')
const { filterKeywordTokens } = require('../electron/rag/retrieval/keywordRetriever')

const DEFAULT_REPORT_PATH = 'docs/rag/eval/obbase-real-pipeline-report.normalized-baseline.json'
const DEFAULT_OUTPUT_JSON_PATH = 'docs/rag/eval/corpus-access-oracle-report.json'
const DEFAULT_OUTPUT_MD_PATH = 'docs/rag/eval/corpus-access-oracle-report.md'
const DEFAULT_B1B_CACHE_PATH = 'docs/rag/eval/corpus-access-b1b-cache.json'
const DEFAULT_MAX_CHARS = 6000
const DEFAULT_TOC_CHARS = 2000
const DEFAULT_MAX_FOLLOW_UPS = 2
const OBBASE_SOURCE_PREFIX = '[ObBase Eval] '

function normalizeForCoverage(value) {
  return String(value || '')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?]]/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_~#>|]/g, ' ')
    .replace(/[“”‘’"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function computeCoverage(answerPoints, evidenceText) {
  const points = Array.isArray(answerPoints)
    ? answerPoints.filter((point) => typeof point === 'string' && point.trim())
    : []
  const haystack = normalizeForCoverage(evidenceText)
  const found = []
  const missing = []
  for (const point of points) {
    if (haystack.includes(normalizeForCoverage(point))) found.push(point)
    else missing.push(point)
  }
  return {
    score: points.length > 0 ? found.length / points.length : null,
    found,
    missing,
  }
}

function normalizeHeadingPath(value) {
  if (value == null) return []
  if (Array.isArray(value)) return value.map(String)
  if (typeof value === 'string') return [value]
  if (typeof value[Symbol.iterator] !== 'function') return []
  return Array.from(value).map(String)
}

function normalizeIndexRows(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => ({
      noteId: String(row?.noteId ?? row?.noteid ?? ''),
      source: String(row?.source ?? row?.metadata?.source ?? ''),
      chunkIndex: Number(row?.chunkIndex ?? row?.chunkindex),
      chunkId: String(row?.chunkId ?? row?.chunkid ?? ''),
      headingPath: normalizeHeadingPath(row?.headingPath ?? row?.headingpath),
      blockType: String(row?.blockType ?? row?.blocktype ?? ''),
      contentHash: String(row?.contentHash ?? row?.contenthash ?? ''),
      text: String(row?.text ?? row?.pageContent ?? row?.content ?? ''),
    }))
    .filter((row) => row.noteId && Number.isFinite(row.chunkIndex) && row.chunkId && row.text)
    .sort((a, b) => a.chunkIndex - b.chunkIndex || a.chunkId.localeCompare(b.chunkId))
}

function sectionIdFor({ headingPath, firstChunkIndex, occurrence }) {
  const digest = crypto
    .createHash('sha1')
    .update(JSON.stringify([headingPath, firstChunkIndex, occurrence]))
    .digest('hex')
    .slice(0, 10)
  return `section-${firstChunkIndex}-${occurrence}-${digest}`
}

function renderDedupedGroup(group) {
  const bodies = group.map((row) => stripHeadingPrefix(row.text, row.headingPath))
  const deduped = dedupeOverlap(bodies)
  const heading = renderHeadingContext(group[0]?.headingPath || [])
  return group.map((row, index) => ({
    ...row,
    content: [index === 0 ? heading : '', deduped[index]].filter(Boolean).join('\n\n').trim(),
  }))
}

function prepareReadNoteModel(rawRows) {
  const rows = normalizeIndexRows(rawRows)
  const renderedRows = []
  const sections = []
  const occurrenceByPath = new Map()

  for (let start = 0; start < rows.length;) {
    let end = start + 1
    while (end < rows.length && headingPathEqual(rows[start].headingPath, rows[end].headingPath)) {
      end += 1
    }
    const group = renderDedupedGroup(rows.slice(start, end))
    const pathKey = JSON.stringify(rows[start].headingPath)
    const occurrence = (occurrenceByPath.get(pathKey) || 0) + 1
    occurrenceByPath.set(pathKey, occurrence)
    const sectionId = sectionIdFor({
      headingPath: rows[start].headingPath,
      firstChunkIndex: rows[start].chunkIndex,
      occurrence,
    })
    const sectionRows = group.map((row) => ({ ...row, sectionId }))
    renderedRows.push(...sectionRows)
    sections.push({
      sectionId,
      headingPath: [...rows[start].headingPath],
      headingLabel: rows[start].headingPath.filter(Boolean).join(' / ') || '(无标题)',
      firstChunkIndex: rows[start].chunkIndex,
      chunkCount: sectionRows.length,
      charCount: sectionRows.reduce((sum, row) => sum + row.content.length, 0),
      rows: sectionRows,
    })
    start = end
  }

  const tocItems = sections.map(({ rows: ignored, ...item }) => item)
  return {
    noteId: rows[0]?.noteId || '',
    source: rows[0]?.source || '',
    totalChunks: rows.length,
    totalChars: renderedRows.reduce((sum, row) => sum + row.content.length, 0),
    renderedRows,
    sections,
    tocItems,
    tocChars: JSON.stringify(tocItems).length,
  }
}

function paginateToc(tocItems, maxChars = DEFAULT_TOC_CHARS, startIndex = 0) {
  const items = []
  let usedChars = 2
  let index = Math.max(0, Number(startIndex) || 0)
  while (index < tocItems.length) {
    const item = tocItems[index]
    const itemChars = JSON.stringify(item).length + (items.length > 0 ? 1 : 0)
    if (items.length > 0 && usedChars + itemChars > maxChars) break
    if (items.length === 0 && itemChars > maxChars) {
      items.push(item)
      index += 1
      usedChars += itemChars
      break
    }
    items.push(item)
    index += 1
    usedChars += itemChars
  }
  return {
    items,
    usedChars,
    hasMore: index < tocItems.length,
    nextIndex: index < tocItems.length ? index : null,
  }
}

function paginateRenderedRows(rows, {
  maxChars = DEFAULT_MAX_CHARS,
  startIndex = 0,
  charOffset = 0,
} = {}) {
  const limit = Math.max(1, Number(maxChars) || DEFAULT_MAX_CHARS)
  const evidence = []
  let usedChars = 0
  let rowIndex = Math.max(0, Number(startIndex) || 0)
  let offset = Math.max(0, Number(charOffset) || 0)

  while (rowIndex < rows.length && usedChars < limit) {
    const row = rows[rowIndex]
    const content = String(row.content || '')
    if (offset >= content.length) {
      rowIndex += 1
      offset = 0
      continue
    }
    const remaining = limit - usedChars
    const excerpt = content.slice(offset, offset + remaining)
    evidence.push({
      noteId: row.noteId,
      source: row.source,
      chunkId: row.chunkId,
      chunkIndex: row.chunkIndex,
      headingPath: [...row.headingPath],
      blockType: row.blockType,
      contentHash: row.contentHash,
      sectionId: row.sectionId,
      excerptStart: offset,
      excerptEnd: offset + excerpt.length,
      content: excerpt,
    })
    usedChars += excerpt.length
    offset += excerpt.length
    if (offset >= content.length) {
      rowIndex += 1
      offset = 0
    }
  }

  return {
    evidence,
    usedChars,
    hasMore: rowIndex < rows.length,
    nextState: rowIndex < rows.length ? { startIndex: rowIndex, charOffset: offset } : null,
  }
}

function renderInitialRead(model, {
  maxChars = DEFAULT_MAX_CHARS,
  tocMaxChars = DEFAULT_TOC_CHARS,
} = {}) {
  const toc = paginateToc(model.tocItems, Math.min(tocMaxChars, Math.max(1, maxChars - 1)))
  const bodyBudget = Math.max(1, maxChars - toc.usedChars)
  const body = paginateRenderedRows(model.renderedRows, { maxChars: bodyBudget })
  return { toc, body, totalUsedChars: toc.usedChars + body.usedChars }
}

function pageText(page) {
  return (page?.evidence || []).map((item) => item.content).join('\n')
}

function makePageAction(kind, label, rows, state, maxChars) {
  if (!state || state.startIndex >= rows.length) return null
  const page = paginateRenderedRows(rows, { ...state, maxChars })
  return {
    kind,
    label,
    rows,
    page,
    text: pageText(page),
  }
}

function nextAction(action, maxChars) {
  if (!action?.page?.nextState) return null
  return makePageAction(action.kind, `${action.label}:next`, action.rows, action.page.nextState, maxChars)
}

function simulateReadNoteOracle(answerPoints, rawRows, {
  maxChars = DEFAULT_MAX_CHARS,
  tocMaxChars = DEFAULT_TOC_CHARS,
  maxFollowUps = DEFAULT_MAX_FOLLOW_UPS,
} = {}) {
  const model = prepareReadNoteModel(rawRows)
  const allIndexedText = normalizeIndexRows(rawRows).map((row) => row.text).join('\n')
  const oracleA0 = computeCoverage(answerPoints, allIndexedText)
  if (model.renderedRows.length === 0) {
    return {
      model,
      oracleA0,
      oracleA1: computeCoverage(answerPoints, ''),
      actions: [],
      initial: null,
    }
  }

  const initial = renderInitialRead(model, { maxChars, tocMaxChars })
  const initialText = pageText(initial.body)
  let best = {
    coverage: computeCoverage(answerPoints, initialText),
    text: initialText,
    actions: ['initial'],
  }
  if (maxFollowUps <= 0) {
    return { model, oracleA0, oracleA1: best.coverage, actions: best.actions, initial }
  }

  const firstActions = []
  if (initial.body.nextState) {
    const action = makePageAction('global', 'continue-note', model.renderedRows, initial.body.nextState, maxChars)
    if (action) firstActions.push(action)
  }
  for (const section of model.sections) {
    const action = makePageAction('section', section.sectionId, section.rows, { startIndex: 0, charOffset: 0 }, maxChars)
    if (action) firstActions.push(action)
  }

  for (const first of firstActions) {
    const firstText = `${initialText}\n${first.text}`
    const firstCoverage = computeCoverage(answerPoints, firstText)
    if ((firstCoverage.score ?? -1) > (best.coverage.score ?? -1)) {
      best = { coverage: firstCoverage, text: firstText, actions: ['initial', first.label] }
    }
    if (maxFollowUps < 2) continue

    const secondActions = []
    const continuation = nextAction(first, maxChars)
    if (continuation) secondActions.push(continuation)
    for (const section of model.sections) {
      const action = makePageAction('section', section.sectionId, section.rows, { startIndex: 0, charOffset: 0 }, maxChars)
      if (action && action.label !== first.label) secondActions.push(action)
    }

    for (const second of secondActions) {
      const combinedText = `${firstText}\n${second.text}`
      const coverage = computeCoverage(answerPoints, combinedText)
      if ((coverage.score ?? -1) > (best.coverage.score ?? -1)) {
        best = {
          coverage,
          text: combinedText,
          actions: ['initial', first.label, second.label],
        }
      }
    }
  }

  return {
    model,
    oracleA0,
    oracleA1: best.coverage,
    actions: best.actions,
    initial,
  }
}

function selectNonFullRecords(report) {
  if (!report || !Array.isArray(report.records)) {
    throw new Error('normalized baseline report must contain records[]')
  }
  return report.records.filter((record) => Number(record?.cov) < 1)
}

function stripObbaseSourcePrefix(value) {
  const source = String(value || '')
  return source.startsWith(OBBASE_SOURCE_PREFIX) ? source.slice(OBBASE_SOURCE_PREFIX.length) : source
}

function groupRowsBySource(rows) {
  const map = new Map()
  for (const row of normalizeIndexRows(rows)) {
    const sourceRel = stripObbaseSourcePrefix(row.source)
    const list = map.get(sourceRel) || []
    list.push(row)
    map.set(sourceRel, list)
  }
  return map
}

function corpusPreflight({ rows, report }) {
  const normalized = normalizeIndexRows(rows)
  const sources = new Set(normalized.map((row) => stripObbaseSourcePrefix(row.source)).filter(Boolean))
  const expectedCorpusNotes = Number(report?.config?.corpusNotes) || null
  const requiredSources = [...new Set((report?.records || []).map((record) => record?.sourceRel).filter(Boolean))]
  const missingRequiredSources = requiredSources.filter((source) => !sources.has(source))
  const complete = missingRequiredSources.length === 0
    && (expectedCorpusNotes == null || sources.size >= expectedCorpusNotes)
  return {
    complete,
    rowCount: normalized.length,
    sourceCount: sources.size,
    expectedCorpusNotes,
    requiredSourceCount: requiredSources.length,
    missingRequiredSources,
  }
}

function extractLexicalAnchors(text) {
  const value = String(text || '')
  const anchors = []
  const push = (item) => {
    const normalized = String(item || '').trim()
    if (normalized && !anchors.includes(normalized)) anchors.push(normalized)
  }
  for (const match of value.matchAll(/[`"“”「」『』]([^`"“”「」『』]{2,60})[`"“”「」『』]/g)) push(match[1])
  for (const match of value.matchAll(/\b[A-Za-z][A-Za-z0-9_.-]{2,}\b/g)) push(match[0])
  for (const match of value.matchAll(/(?:Phase|阶段)\s*\d+/gi)) push(match[0])
  for (const match of value.matchAll(/(?:<=|>=|<|>|≤|≥)?\s*\d+(?:\.\d+)?(?:\/\d+|%|倍)?/g)) push(match[0])
  for (const match of value.matchAll(/(?:阈值|子阶段|字段|配置|文件名|评分|清单|权限|模式|步骤|版本)/g)) push(match[0])
  return anchors
}

function extractMechanicalKeywordQueries(question) {
  const compact = String(question || '')
    .replace(/^(?:请问|帮我|我想知道|你知道)/, '')
    .replace(/(?:到底|具体)?(?:是怎么定的|怎么实现的|是什么|有哪些|有啥|怎么办|如何处理)[？?]?$/u, '')
    .replace(/[？?！!。；;，,、：:（）()[\]{}"“”‘’]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const tokens = filterKeywordTokens(tokenize(compact))
  const anchors = extractLexicalAnchors(question)
  const queries = []
  const push = (query) => {
    const normalized = String(query || '').replace(/\s+/g, ' ').trim()
    if (normalized && !queries.includes(normalized)) queries.push(normalized)
  }
  push(tokens.join(' '))
  push(anchors.join(' '))
  return queries.slice(0, 2)
}

function keywordDecisionEligibility({ readinessLabel, question, evidence = [] }) {
  if (readinessLabel === 'enough') return { eligible: false, reason: 'readiness enough' }
  const evidenceText = evidence.map((item) => item?.content || item?.preview || '').join('\n')
  const anchors = extractLexicalAnchors(`${question}\n${evidenceText}`)
  return anchors.length > 0
    ? { eligible: true, reason: 'non-enough evidence with lexical anchor', anchors }
    : { eligible: false, reason: 'no lexical anchor', anchors: [] }
}

function buildB1bPrompt({ question, searchResult }) {
  return [
    '你在为本地 BM25 关键词检索选择最多两组探测词。只输出 JSON。',
    '你只能看到用户问题和下面真实 searchNotes 工具结果；禁止参考标准答案、目标笔记内容或目标 source。',
    '每组 terms 应是空格分隔的判别性字面词，优先精确术语、数字、配置 key、文件名、阶段名；不要复述整句问题。',
    'JSON schema: {"queries":[{"terms":"string"}]}，queries 长度 1 到 2。',
    `问题: ${String(question || '')}`,
    `searchNotes 结果: ${JSON.stringify(searchResult)}`,
  ].join('\n')
}

function parseB1bResponse(text) {
  const cleaned = String(text || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
  const parsed = JSON.parse(cleaned)
  if (!parsed || !Array.isArray(parsed.queries)) throw new Error('B1b response must contain queries[]')
  const queries = []
  for (const item of parsed.queries.slice(0, 2)) {
    const terms = typeof item === 'string' ? item : item?.terms
    const normalized = String(terms || '').replace(/\s+/g, ' ').trim()
    if (normalized && !queries.includes(normalized)) queries.push(normalized)
  }
  if (queries.length === 0) throw new Error('B1b response contains no usable terms')
  return queries
}

function hashPrompt({ model, prompt }) {
  return crypto.createHash('sha256').update(`${model}\n${prompt}`).digest('hex')
}

async function retrieveKeywordWithPolicy({
  query,
  k = 8,
  noteId = null,
  pathPrefix = null,
  maxPerNote = 2,
  keywordIndex,
  retrieveKeywordCandidates,
}) {
  const allK = Math.max(1, keywordIndex?.bm25?.documents?.size || keywordIndex?.idToRow?.size || k)
  const { candidates, trace } = await retrieveKeywordCandidates({
    query,
    k: allK,
    noteId: null,
    keywordIndex,
  })
  const counts = new Map()
  const filtered = []
  for (const candidate of candidates) {
    const candidateNoteId = String(candidate?.metadata?.noteId || '')
    const sourceRel = stripObbaseSourcePrefix(candidate?.metadata?.source)
    if (noteId && candidateNoteId !== noteId) continue
    if (pathPrefix && !sourceRel.startsWith(pathPrefix)) continue
    const count = counts.get(candidateNoteId) || 0
    if (count >= maxPerNote) continue
    counts.set(candidateNoteId, count + 1)
    filtered.push({ ...candidate, rank: filtered.length + 1 })
    if (filtered.length >= k) break
  }
  return {
    candidates: filtered,
    trace: {
      ...trace,
      k,
      pathPrefix,
      maxPerNote,
      candidates: filtered.map((candidate) => ({
        rank: candidate.rank,
        noteId: candidate.metadata?.noteId || null,
        source: candidate.metadata?.source || null,
        chunkId: candidate.metadata?.chunkId || null,
        keywordScore: candidate.keywordScore,
      })),
    },
  }
}

function sourceRank(candidates, sourceRel) {
  const index = (Array.isArray(candidates) ? candidates : [])
    .findIndex((candidate) => stripObbaseSourcePrefix(candidate?.metadata?.source) === sourceRel)
  return index >= 0 ? index + 1 : null
}

function parsePositiveInt(env, key, fallback) {
  const value = Number(env[key] || fallback)
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${key} must be a positive integer`)
  return value
}

function resolveCorpusAccessConfig(env = process.env) {
  return {
    vectorStoreDirectory: env.AIDOC_RAG_VECTOR_STORE || null,
    reportPath: env.AIDOC_CORPUS_ACCESS_BASELINE || DEFAULT_REPORT_PATH,
    outputJsonPath: env.AIDOC_CORPUS_ACCESS_REPORT_JSON || DEFAULT_OUTPUT_JSON_PATH,
    outputMdPath: env.AIDOC_CORPUS_ACCESS_REPORT_MD || DEFAULT_OUTPUT_MD_PATH,
    b1bCachePath: env.AIDOC_CORPUS_ACCESS_B1B_CACHE || DEFAULT_B1B_CACHE_PATH,
    maxChars: parsePositiveInt(env, 'AIDOC_CORPUS_ACCESS_MAX_CHARS', String(DEFAULT_MAX_CHARS)),
    tocMaxChars: parsePositiveInt(env, 'AIDOC_CORPUS_ACCESS_TOC_CHARS', String(DEFAULT_TOC_CHARS)),
    maxFollowUps: parsePositiveInt(env, 'AIDOC_CORPUS_ACCESS_MAX_FOLLOWUPS', String(DEFAULT_MAX_FOLLOW_UPS)),
    chat: env.AIDOC_AGENTIC_MODEL ? {
      profileType: env.AIDOC_AGENTIC_PROFILE_TYPE || 'openaiCompatible',
      baseUrl: env.AIDOC_AGENTIC_BASE_URL,
      apiKey: env.AIDOC_AGENTIC_API_KEY,
      model: env.AIDOC_AGENTIC_MODEL,
    } : null,
  }
}

function formatPct(value) {
  return value == null ? 'n/a' : `${(Number(value) * 100).toFixed(1)}%`
}

function renderCorpusAccessReport(report) {
  const lines = [
    '# Corpus Access Oracle Report',
    '',
    `Generated: ${report.generatedAt}`,
    `Baseline: ${report.config.baselinePath}`,
    `Vector store: ${report.config.vectorStoreDirectory}`,
    `LLM probes: ${report.config.llmProbesEnabled ? `enabled (${report.config.model})` : 'disabled'}`,
    '',
    '## Gate',
    '',
    `- Slice 1 / readNote: ${report.gates.slice1 ? 'PASS' : 'FAIL'} (${report.summary.oracleA1EligiblePasses}/${report.summary.oracleA1Eligible})`,
    `- Slice 2 / keyword: ${report.gates.slice2 ? 'PASS' : 'FAIL'} (${report.summary.keywordReachablePasses} end-to-end reachable hits)`,
    '',
    '## Results',
    '',
    '| question | baseline | source@5 | A0 | A1 | readiness | B0 | B1a rank | B1b rank | B2 rank |',
    '| --- | ---: | --- | ---: | ---: | --- | --- | ---: | ---: | ---: |',
  ]
  for (const item of report.results) {
    lines.push(`| ${String(item.question).replace(/\|/g, '\\|')} | ${formatPct(item.baselineCoverage)} | ${item.sourceHitAt5 ? 'yes' : 'no'} | ${formatPct(item.oracleA0.score)} | ${formatPct(item.oracleA1.score)} | ${item.readiness.label} | ${item.keywordDecision.eligible ? 'yes' : 'no'} | ${item.keywordB1a.bestSourceRank ?? '—'} | ${item.keywordB1b.bestSourceRank ?? '—'} | ${item.keywordB2.sourceRank ?? '—'} |`)
  }
  lines.push('', '## Length distribution', '')
  lines.push(`- Notes: ${report.lengthDistribution.noteCount}`)
  lines.push(`- Notes > ${report.config.maxChars} chars: ${report.lengthDistribution.notesOverLimit}`)
  lines.push(`- Sections > ${report.config.maxChars} chars: ${report.lengthDistribution.sectionsOverLimit}`)
  lines.push(`- TOCs > ${report.config.tocMaxChars} chars: ${report.lengthDistribution.tocsOverLimit}`)
  lines.push('')
  return `${lines.join('\n')}\n`
}

module.exports = {
  DEFAULT_MAX_CHARS,
  DEFAULT_TOC_CHARS,
  OBBASE_SOURCE_PREFIX,
  buildB1bPrompt,
  computeCoverage,
  corpusPreflight,
  extractLexicalAnchors,
  extractMechanicalKeywordQueries,
  formatPct,
  groupRowsBySource,
  hashPrompt,
  keywordDecisionEligibility,
  normalizeForCoverage,
  normalizeIndexRows,
  paginateRenderedRows,
  paginateToc,
  parseB1bResponse,
  prepareReadNoteModel,
  renderCorpusAccessReport,
  renderInitialRead,
  resolveCorpusAccessConfig,
  retrieveKeywordWithPolicy,
  sectionIdFor,
  selectNonFullRecords,
  simulateReadNoteOracle,
  sourceRank,
  stripObbaseSourcePrefix,
}
