import { runEvidenceGatedSearch, type AdaptiveRagVector } from './adaptiveRagController'
import { budgetExceededResult } from './corpusAccessSession'
import { attachEvidenceState } from './assessmentEngine'
import type { EvidenceAttempt, EvidenceLedger } from './evidenceLedger'
import type { RetrievalTrace } from './evidenceReadiness'
import { KNOWLEDGE_TOOL_RESULT_SCHEMA_VERSION } from './evidenceContracts'
import {
  DEFAULT_EXPAND_COUNT,
  DEFAULT_MIN_EXPAND_LENGTH,
  type ExpandQuery,
  type Generate,
  type StandaloneQuery,
} from './prepareQueries'

type RecordValue = Record<string, unknown>
type Environment = Record<string, string | undefined>

interface SearchEvidence extends RecordValue {
  citationId?: unknown
  noteId?: unknown
  chunkId?: unknown
  noteTitle?: unknown
  source?: unknown
  headingLabel?: unknown
  headingPath?: unknown
  content?: unknown
  preview?: unknown
  text?: unknown
  pageContent?: unknown
}

interface SearchNotesArgs {
  query?: unknown
  k?: unknown
  noteId?: unknown
}

interface ParsedSearchNotesArgs {
  query: string
  k: number
  explicitNoteId: string | null
}

interface ContextRequirement {
  noteId: string
  noteTitle: string
  headingHint: string[]
  requiresRead: true
  reason: 'dominant_note_with_specifics_demand'
}

type ContextHandoffStatus = 'not_needed' | 'recommended' | 'required'

interface ContextHandoffTarget {
  noteId: string
  anchorChunkId?: string
  headingPath: string[]
  citationIds: number[]
}

interface ContextHandoff {
  status: ContextHandoffStatus
  reason: string
  toolName: string
  targets: ContextHandoffTarget[]
}

interface SearchNotesResult extends RecordValue {
  schemaVersion: number
  evidence: SearchEvidence[]
  rewrittenQuery: string
  expandedQueries: string[]
  noteIdHint: string | null
  count: number
  status: 'evidence_found' | 'no_evidence'
  instruction: string
  mustPreserveTerms: string[]
  trace: RetrievalTrace | null
  readiness?: RecordValue
  adaptiveTrace?: RecordValue
  contextHandoff?: ContextHandoff
}

interface ZodStringSchema {
  min(value: number): ZodStringSchema
  optional(): ZodStringSchema
  describe(value: string): ZodStringSchema
}

interface ZodNumberSchema {
  int(): ZodNumberSchema
  min(value: number): ZodNumberSchema
  max(value: number): ZodNumberSchema
  optional(): ZodNumberSchema
  describe(value: string): ZodNumberSchema
}

interface ZodLike {
  object(value: Record<string, unknown>): unknown
  string(): ZodStringSchema
  number(): ZodNumberSchema
}

interface SearchNotesToolDefinition {
  description: string
  inputSchema: unknown
  execute(args: SearchNotesArgs): Promise<RecordValue>
}

type ToolFactory = (definition: SearchNotesToolDefinition) => SearchNotesToolDefinition

function asRecord(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {}
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export const TOOL_DESCRIPTION = [
  'Search the user’s personal notes (TipTap-stored).',
  'Call this tool whenever the question requires recalling, summarizing, comparing, or quoting',
  'something the user has actually written down. Examples: questions referencing "我之前的笔记",',
  '"我对 X 的总结", "上次记录的", or any concrete topic the user is likely to have notes on.',
  'Do NOT call this tool for chit-chat, generic programming questions, or general world knowledge',
  'unrelated to the user’s notes.',
  'The tool returns readiness fields after internal evidence diagnosis and at most one repair attempt.',
  'For multi-part / 多部分 questions in the same user message, cover all parts with one `searchNotes` call.',
  'Do not call it again to fix the same insufficient or off-topic result; only call again for a genuine',
  '新的子问题 from a later user request that was not covered by the previous tool output.',
].join(' ')

const CONTEXT_TOOL_DESCRIPTION = 'If contextHandoff is required or recommended, continue with the named context tool and pass the provided noteId and anchorChunkId.'

function uniquePush(items: string[], value: unknown): void {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim()
  if (!normalized || normalized.length > 80) return
  if (!items.includes(normalized)) items.push(normalized)
}

function extractStrongPhrases(text: unknown): string[] {
  // Generic online extraction only: no corpus-specific phrase whitelist.
  // Prefer structured anchors (fields, equations, filenames) over ordinary
  // Chinese prose; strong constraint patterns still surface local must-copy spans.
  const phrases: string[] = []
  const clauses = String(text || '')
    .split(/[。！？!?；;\n]+/)
    .map((item) => item.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

  const strongPatterns = [
    /[^，,。！？!?；;\n]{0,24}(?:必须|只能|避免|拒绝复用)[^，,。！？!?；;\n]{0,36}/g,
    /[^，,。！？!?；;\n]{0,8}(?:负责|是用来|是为了|要点|指的是)[^，,。！？!?；;\n]{2,30}/g,
  ]

  for (const clause of clauses) {
    for (const pattern of strongPatterns) {
      pattern.lastIndex = 0
      for (const match of clause.matchAll(pattern)) {
        uniquePush(phrases, match[0].trim())
      }
    }
  }

  return phrases
}

export function extractMustPreserveTerms(evidence: unknown = []): string[] {
  const terms: string[] = []
  for (const rawItem of (Array.isArray(evidence) ? evidence : [])) {
    const item = asRecord(rawItem)
    const text = [
      item?.content,
      item?.preview,
      item?.text,
      item?.pageContent,
    ].filter(Boolean).join('\n')

    for (const match of String(text).matchAll(/\b[A-Za-z][A-Za-z0-9_-]*\s*=\s*[A-Za-z0-9_.-]+\b/g)) {
      uniquePush(terms, match[0])
    }
    for (const match of String(text).matchAll(/\b[A-Za-z0-9_-]+\.json\b/g)) {
      uniquePush(terms, match[0])
    }
    for (const match of String(text).matchAll(/\b(?:[a-z]+[A-Z][A-Za-z0-9]*|[A-Za-z]+(?:Id|ID|Dim|Model|Hash|Path|Tokens|Chunks))\b/g)) {
      uniquePush(terms, match[0])
    }
    for (const phrase of extractStrongPhrases(text)) {
      uniquePush(terms, phrase)
    }
  }
  return terms.slice(0, 30)
}

function appendUnique(items: string[], additions: unknown): string[] {
  const seen = new Set(items.map((item) => String(item).trim()).filter(Boolean))
  const result = [...items]
  for (const addition of (Array.isArray(additions) ? additions : [])) {
    const value = String(addition || '').trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    result.push(value)
  }
  return result
}

function mapPublicEvidenceItem(item: SearchEvidence, localId: unknown, citationId: number): SearchEvidence {
  const mapped = { ...item, citationId }
  // Keep the host-only local id out of JSON sent back to the model. Otherwise
  // models can cite it as if it were the public citationId.
  Object.defineProperty(mapped, 'localId', {
    value: localId ?? null,
    enumerable: false,
    configurable: true,
  })
  return mapped
}

export function deriveDeterministicQueryHints(query: unknown): string[] {
  const text = String(query || '').replace(/\s+/g, ' ').trim()
  if (!text) return []

  const anchors: string[] = []
  const addAnchor = (value: unknown): void => {
    const normalized = String(value || '')
      .replace(/^[`'"“”‘’《》]+|[`'"“”‘’《》]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (normalized.length < 2 || normalized.length > 80) return
    if (!anchors.some((item) => item.toLowerCase() === normalized.toLowerCase())) {
      anchors.push(normalized)
    }
  }

  // Query hints may only copy literal anchors already visible in the query. They
  // must never invent corpus filenames, configuration keys, values, or answers.
  for (const match of text.matchAll(/`([^`]{2,80})`|“([^”]{2,80})”|《([^》]{2,80})》/g)) {
    addAnchor(match[1] || match[2] || match[3])
  }
  for (const match of text.matchAll(/[A-Za-z0-9_./-]+\.(?:md|json|ya?ml|toml|env|js|ts|vue|py)\b/gi)) {
    addAnchor(match[0])
  }
  for (const match of text.matchAll(/\b(?:[A-Za-z][A-Za-z0-9_]*[A-Z_][A-Za-z0-9_]*|[A-Za-z][A-Za-z0-9_-]*\.[A-Za-z0-9_.-]+|[A-Za-z_][A-Za-z0-9_]*\(\))\b/g)) {
    addAnchor(match[0])
  }
  for (const match of text.matchAll(/(?:<=|>=|<|>|=)?\s*\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?|%|x)?/gi)) {
    addAnchor(match[0])
  }

  const hint = anchors.slice(0, 8).join(' ')
  if (!hint || hint.toLowerCase() === text.toLowerCase()) return []
  return [hint]
}

function buildEvidenceInstruction(mustPreserveTerms: string[]): string {
  const preserveList = mustPreserveTerms.length
    ? ` 本次证据的 mustPreserveTerms：${mustPreserveTerms.join('；')}。其中的字段名、文件名、配置 key、等式、数字与强约束短语须在回答中逐字出现；不要用同义改写替代这些结构化锚点。`
    : ''
  return `只基于返回证据回答。必须使用有效 citationId 的方括号格式引用，例如 [1]；不要用 ①/②、项目序号、笔记名或 chunkId 代替 citationId。引用必须直接支撑同一句里的关键事实；不要引用只是相关但不直接支撑该句的证据。证据里的精确技术术语、字段名、文件名、函数名、配置 key、参数名、等式、默认值与数字必须按原文逐字保留，绝对不要改写成同义泛称或意译措辞。证据里包含"必须"、"只能"、"拒绝复用"这类强约束词的边界条件，要复制完整短语，包含原有空格、符号和强约束词。普通中文叙述结论允许自然改写，但不要丢掉证据中的具体事实。对比、分工、多部分问题、多个条件或边界规则要分别回答每一部分，每个部分都必须明确、显式地回答；不要用合并概括丢掉其中一半。${preserveList}若没有直接支撑某个事实的证据，请删掉该事实或说明证据不足。`
}

function buildConservativeInstruction(mustPreserveTerms: string[]): string {
  const base = buildEvidenceInstruction(mustPreserveTerms)
  return `当前证据未被判定为完全充分（可能查询不匹配或排序不确定）。你只能回答证据直接支持的部分，并明确说明缺少哪些证据；不要为了补全而引用不直接支撑的证据，也不要用通用知识补答。${base}`
}

function hintTerms(value: unknown): string[] {
  const text = String(value || '').toLowerCase()
  const terms = text.match(/[a-z][a-z0-9_.-]{1,}|\d+(?:\.\d+)?(?:\/\d+|%)?|[\u3400-\u9fff]{2,}/g) || []
  return [...new Set(terms.filter((term) => !/^(这个|那个|哪些|多少|怎么|如何|项目|系统|工具|笔记)$/.test(term)))]
}

function hintAlignmentScore(question: unknown, item: SearchEvidence): number {
  const headingPath = Array.isArray(item.headingPath) ? item.headingPath : []
  const haystack = [item.noteTitle, item.source, item.headingLabel, ...headingPath]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return hintTerms(question).reduce((score, term) => score + (haystack.includes(term) ? 1 : 0), 0)
}

export function deriveContextRequirement(
  question: unknown,
  evidence: unknown,
  { readiness = null, noteIdHint = null }: { readiness?: RecordValue | null; noteIdHint?: string | null } = {},
): ContextRequirement | null {
  const text = String(question || '')
  const specificsDemand = /多少|几个|哪些|哪.{0,4}(?:个|层|种|条|项|点|步|阶段)|[三四五六七八九十百]+(?:个|层|种|条|项|点|步|阶段)|从.{0,8}到|阈值|评分|清单|步骤|字段|分别|具体|顺序|流程/.test(text)
  if (!specificsDemand || !Array.isArray(evidence)) return null
  if (
    readiness?.finalLabel === 'no_evidence'
    || readiness?.label === 'no_evidence'
    || readiness?.answerPolicy === 'abstain_no_evidence'
  ) return null

  const stats = new Map<string, { noteId: string; count: number; firstRank: number; alignment: number; item: SearchEvidence }>()
  for (const [index, rawItem] of evidence.entries()) {
    const item = asRecord(rawItem) as SearchEvidence
    const noteId = String(item.noteId || '')
    if (!noteId) continue
    const current = stats.get(noteId) || {
      noteId,
      count: 0,
      firstRank: index,
      alignment: 0,
      item,
    }
    current.count += 1
    const alignment = hintAlignmentScore(question, item)
    if (alignment > current.alignment) {
      current.alignment = alignment
      current.item = item
    }
    stats.set(noteId, current)
  }
  const ranked = [...stats.values()].sort((a, b) => (
    b.alignment - a.alignment
    || b.count - a.count
    || a.firstRank - b.firstRank
    || a.noteId.localeCompare(b.noteId)
  ))
  const dominant = ranked[0]
  const minimumCount = dominant?.alignment >= 2 ? 2 : 3
  if (!dominant || dominant.count < minimumCount) return null
  if (noteIdHint && dominant.noteId !== String(noteIdHint)) return null
  if (ranked[1] && ranked[1].count === dominant.count && ranked[1].alignment === dominant.alignment) return null

  const hit = dominant.item
  return {
    noteId: dominant.noteId,
    noteTitle: String(hit.noteTitle || hit.source || 'Unknown Note'),
    headingHint: Array.isArray(hit.headingPath) ? hit.headingPath.map(String) : [],
    requiresRead: true,
    reason: 'dominant_note_with_specifics_demand',
  }
}

function evidenceTarget(
  evidence: SearchEvidence[],
  noteId: string | null = null,
  preferredHeadingPath: string[] = [],
): ContextHandoffTarget | null {
  const candidates = evidence.filter((item) => !noteId || String(item.noteId || '') === noteId)
  const preferred = preferredHeadingPath.length
    ? candidates.find((item) => (
      JSON.stringify(Array.isArray(item.headingPath) ? item.headingPath.map(String) : [])
      === JSON.stringify(preferredHeadingPath)
    ))
    : null
  const first = preferred || candidates[0]
  const targetNoteId = String(first?.noteId || '')
  if (!first || !targetNoteId) return null
  const headingPath = Array.isArray(first.headingPath) ? first.headingPath.map(String) : []
  const sameContext = candidates.filter((item) => {
    const itemPath = Array.isArray(item.headingPath) ? item.headingPath.map(String) : []
    return JSON.stringify(itemPath) === JSON.stringify(headingPath)
  })
  const citationIds = [...new Set(sameContext
    .map((item) => Number(item.citationId))
    .filter((value) => Number.isInteger(value) && value > 0))]
  const anchorChunkId = String(first.chunkId || '')
  return {
    noteId: targetNoteId,
    ...(anchorChunkId ? { anchorChunkId } : {}),
    headingPath,
    citationIds,
  }
}

function attachContextHandoff(
  result: SearchNotesResult,
  parsed: ParsedSearchNotesArgs,
  { available, toolName }: { available: boolean; toolName: string },
): SearchNotesResult {
  const evidenceState = asRecord(result.evidenceState)
  const answerPolicy = String(evidenceState.answerPolicy || result.readiness?.answerPolicy || '')
  const evidenceStatus = String(evidenceState.status || '')
  const requiredHint = deriveContextRequirement(parsed.query, result.evidence, {
    readiness: result.readiness,
    noteIdHint: result.noteIdHint,
  })
  const suggestedActions = Array.isArray(evidenceState.suggestedNextActions)
    ? evidenceState.suggestedNextActions.map(asRecord)
    : []
  const contextSuggested = suggestedActions.some((action) => (
    String(action.toolName || '') === 'getContext'
  ))

  let status: ContextHandoffStatus = 'not_needed'
  let reason = result.evidence.length
    ? '当前检索证据已足以直接进入回答或证据状态没有要求补读。'
    : '没有可用于定位上下文的检索证据，不应任意打开文档。'
  let target: ContextHandoffTarget | null = null

  if (available && requiredHint) {
    status = 'required'
    reason = '问题要求具体数字、列表、阈值、字段或完整流程，当前命中片段集中在同一篇笔记，需要围绕命中位置补读。'
    target = evidenceTarget(result.evidence, requiredHint.noteId, requiredHint.headingHint)
  } else if (
    available
    && result.evidence.length > 0
    && answerPolicy !== 'abstain_no_evidence'
    && (contextSuggested || evidenceStatus === 'partial')
  ) {
    status = 'recommended'
    reason = '当前证据只能支持部分回答，建议围绕最高相关命中补充上下文。'
    target = evidenceTarget(result.evidence)
  }

  if (!target) status = 'not_needed'
  const handoff: ContextHandoff = {
    status,
    reason,
    toolName,
    targets: target ? [target] : [],
  }
  const continuation = status === 'not_needed'
    ? ''
    : `\n上下文交接状态为 ${status}：调用 ${toolName}，传入 noteId=${target?.noteId}${target?.anchorChunkId ? `、anchorChunkId=${target.anchorChunkId}` : ''}。`
  return {
    ...result,
    contextHandoff: handoff,
    instruction: `${result.instruction}${continuation}`,
  }
}

export function buildSearchNotesTool({
  tool,
  z,
  ragVector,
  getHistory = () => [],
  generate,
  standaloneQuery,
  expandQuery,
  toEvidenceList,
  noteIdHint = null,
  getNoteTitle = () => 'Unknown Note',
  getLastTrace = null,
  env = process.env,
  session = null,
  contextToolAvailable = false,
  signal = null,
  toolName = 'searchNotes',
  toolDescription = TOOL_DESCRIPTION,
  allowAutoFallback = true,
}: {
  tool?: ToolFactory
  z?: ZodLike
  ragVector?: AdaptiveRagVector
  getHistory?: () => unknown
  generate?: Generate | null
  standaloneQuery?: StandaloneQuery | null
  expandQuery?: ExpandQuery | null
  toEvidenceList?: (results: unknown, options: { getNoteTitle: (noteId: unknown) => string }) => unknown[]
  noteIdHint?: string | null
  getNoteTitle?: (noteId: unknown) => string
  getLastTrace?: (() => RetrievalTrace | null) | null
  env?: Environment
  session?: EvidenceLedger | null
  contextToolAvailable?: boolean
  signal?: AbortSignal | null
  toolName?: string
  toolDescription?: string
  allowAutoFallback?: boolean
} = {}): SearchNotesToolDefinition {
  if (typeof tool !== 'function') {
    throw new Error('buildSearchNotesTool requires a `tool` factory from the ai package')
  }
  if (!z) {
    throw new Error('buildSearchNotesTool requires zod (`z`)')
  }
  if (!ragVector || typeof ragVector.performRAG !== 'function') {
    throw new Error('buildSearchNotesTool requires a ragVector with performRAG()')
  }
  if (typeof generate !== 'function') {
    throw new Error('buildSearchNotesTool requires a generate({ messages }) => { text } function')
  }
  if (typeof standaloneQuery !== 'function' || typeof expandQuery !== 'function') {
    throw new Error('buildSearchNotesTool requires standaloneQuery and expandQuery functions')
  }
  if (typeof toEvidenceList !== 'function') {
    throw new Error('buildSearchNotesTool requires toEvidenceList function')
  }

  const requiredRagVector = ragVector
  const requiredGenerate = generate
  const requiredStandaloneQuery = standaloneQuery
  const requiredExpandQuery = expandQuery
  const requiredToEvidenceList = toEvidenceList
  const inputSchema = z.object({
    query: z.string().min(1).describe('A standalone search query in the user’s language.'),
    k: z.number().int().min(1).max(10).optional().describe('How many evidence chunks to return. Default 5.'),
    noteId: z.string().optional().describe('Restrict search to a specific note by id. Usually omit.'),
  })

  let globalCitationCounter = 0

  const NO_EVIDENCE_INSTRUCTION = '没有在用户笔记里找到相关证据。若用户问"我的笔记里有没有/是否记录过/有没有写过"某个内容，请明确说明没有在笔记里找到相关记录，不要用通用知识补答，也不要猜测。'

  function buildNoEvidenceInstruction(mustPreserveTerms: string[] = []): string {
    if (!mustPreserveTerms.length) return NO_EVIDENCE_INSTRUCTION
    return `${NO_EVIDENCE_INSTRUCTION} 当前结果包含未验证的 mustPreserveTerms：${mustPreserveTerms.join('；')}；这些词不能作为已找到答案的依据。`
  }

  function parseExecuteArgs(args: SearchNotesArgs): ParsedSearchNotesArgs {
    return {
      query: typeof args?.query === 'string' ? args.query : '',
      k: typeof args?.k === 'number' && Number.isInteger(args.k) && args.k > 0 ? args.k : 5,
      explicitNoteId: typeof args?.noteId === 'string' && args.noteId ? args.noteId : null,
    }
  }

  function readTrace(): RetrievalTrace | null {
    if (typeof getLastTrace !== 'function') return null
    try {
      return getLastTrace() ?? null
    } catch (error) {
      console.warn('[searchNotes] getLastTrace failed:', errorMessage(error))
      return null
    }
  }

  function mapToGlobalEvidence(localEvidence: unknown, attemptId: string | null = null): SearchEvidence[] {
    if (session) return session.mapEvidence(localEvidence, { sourceTool: toolName, attemptId })
    return (Array.isArray(localEvidence) ? localEvidence : []).map((rawItem) => {
      const item = asRecord(rawItem) as SearchEvidence
      const localId = item.citationId
      const globalId = ++globalCitationCounter
      return mapPublicEvidenceItem(item, localId, globalId)
    })
  }

  async function runBaselineSearch({
    query,
    k,
    explicitNoteId,
    attemptId = null,
  }: ParsedSearchNotesArgs & { attemptId?: string | null }): Promise<SearchNotesResult> {
    let rewrittenQuery = query
    try {
      const standalone = await requiredStandaloneQuery({
        question: query,
        history: getHistory(),
        generate: requiredGenerate,
      })
      if (standalone && typeof standalone.rewritten === 'string' && standalone.rewritten.trim()) {
        rewrittenQuery = standalone.rewritten.trim()
      }
    } catch (error) {
      console.warn('[searchNotes] standaloneQuery failed, falling back to original query:', errorMessage(error))
    }

    let expandedQueries = [rewrittenQuery]
    try {
      const expansion = await requiredExpandQuery({
        question: rewrittenQuery,
        generate: requiredGenerate,
        count: DEFAULT_EXPAND_COUNT,
        minLength: DEFAULT_MIN_EXPAND_LENGTH,
      })
      if (
        expansion
        && Array.isArray(expansion.queries)
        && expansion.queries.length > 0
      ) {
        expandedQueries = expansion.queries.map(String)
      }
    } catch (error) {
      console.warn('[searchNotes] expandQuery failed, falling back to single-query:', errorMessage(error))
    }
    expandedQueries = appendUnique(expandedQueries, deriveDeterministicQueryHints(query))

    const targetNoteId = explicitNoteId ?? noteIdHint ?? null
    const results = await requiredRagVector.performRAG(expandedQueries, k, targetNoteId)
    const localEvidence = requiredToEvidenceList(results, { getNoteTitle })
    const evidence = mapToGlobalEvidence(localEvidence, attemptId)
    const mustPreserveTerms = extractMustPreserveTerms(evidence)

    const trace = readTrace()

    return {
      schemaVersion: KNOWLEDGE_TOOL_RESULT_SCHEMA_VERSION,
      evidence,
      rewrittenQuery,
      expandedQueries,
      noteIdHint: targetNoteId,
      count: evidence.length,
      status: evidence.length > 0 ? 'evidence_found' : 'no_evidence',
      instruction: evidence.length > 0
        ? buildEvidenceInstruction(mustPreserveTerms)
        : buildNoEvidenceInstruction(mustPreserveTerms),
      mustPreserveTerms,
      trace,
    }
  }

  async function runAdaptiveSearch({
    query,
    k,
    explicitNoteId,
    attemptId = null,
  }: ParsedSearchNotesArgs & { attemptId?: string | null }): Promise<SearchNotesResult> {
    const controllerResult = await runEvidenceGatedSearch({
      question: query,
      k,
      explicitNoteId,
      noteIdHint,
      ragVector: requiredRagVector,
      getHistory,
      generate: requiredGenerate,
      standaloneQuery: requiredStandaloneQuery,
      expandQuery: requiredExpandQuery,
      toEvidenceList: requiredToEvidenceList,
      getNoteTitle,
      getLastTrace,
      deterministicQueryHints: deriveDeterministicQueryHints(query),
      signal,
      allowFallback: allowAutoFallback,
    })

    const evidence = mapToGlobalEvidence(controllerResult.evidence, attemptId)
    const mustPreserveTerms = extractMustPreserveTerms(evidence)
    const { answerPolicy } = controllerResult.readiness

    let status: SearchNotesResult['status']
    let instruction: string
    if (answerPolicy === 'abstain_no_evidence') {
      status = 'no_evidence'
      instruction = buildNoEvidenceInstruction(mustPreserveTerms)
    } else if (answerPolicy === 'answer_supported_parts_only') {
      status = 'evidence_found'
      instruction = buildConservativeInstruction(mustPreserveTerms)
    } else {
      status = evidence.length > 0 ? 'evidence_found' : 'no_evidence'
      instruction = evidence.length > 0
        ? buildEvidenceInstruction(mustPreserveTerms)
        : buildNoEvidenceInstruction(mustPreserveTerms)
    }

    return {
      schemaVersion: KNOWLEDGE_TOOL_RESULT_SCHEMA_VERSION,
      evidence,
      rewrittenQuery: controllerResult.rewrittenQuery,
      expandedQueries: controllerResult.expandedQueries,
      noteIdHint: controllerResult.noteIdHint,
      count: evidence.length,
      status,
      instruction,
      mustPreserveTerms,
      trace: controllerResult.trace,
      readiness: controllerResult.readiness as RecordValue,
      adaptiveTrace: controllerResult.adaptiveTrace as RecordValue,
    }
  }

  return tool({
    description: [toolDescription, contextToolAvailable ? CONTEXT_TOOL_DESCRIPTION : ''].filter(Boolean).join(' '),
    inputSchema,
    async execute(args: SearchNotesArgs): Promise<RecordValue> {
      const parsed = parseExecuteArgs(args)
      let attempt: EvidenceAttempt | null = null
      if (session) {
        const access = session.consumeAccess({
          toolName: 'searchNotes',
          retrievalAttempts: 1,
        })
        if (!access.ok) return { ...budgetExceededResult(session) }
        // Keep the user's original question as the session intent. Tool query
        // rewrites may vary between attempts and must not rebind completeness.
        session.setQuestion(parsed.query, { overwrite: false })
        attempt = session.beginAttempt({
          toolName,
          strategy: env?.AIDOC_RAG_ADAPTIVE_DISABLE === '1'
            ? 'single-pass'
            : allowAutoFallback ? 'agent-search-legacy' : 'agent-search',
          query: parsed.query,
          filters: { noteId: parsed.explicitNoteId ?? noteIdHint ?? null, k: parsed.k },
        })
      }

      try {
        const raw = env?.AIDOC_RAG_ADAPTIVE_DISABLE === '1'
          ? await runBaselineSearch({ ...parsed, attemptId: attempt?.attemptId ?? null })
          : await runAdaptiveSearch({ ...parsed, attemptId: attempt?.attemptId ?? null })
        const withEvidenceState = session
          ? await attachEvidenceState(raw, {
            session,
            question: session.question || parsed.query,
            toolName,
            trace: raw.trace,
            readiness: raw.readiness,
            strategy: env?.AIDOC_RAG_ADAPTIVE_DISABLE === '1'
              ? 'single-pass'
              : allowAutoFallback ? 'agent-search-legacy' : 'agent-search',
            signal,
            attempt,
          })
          : raw
        const withContextHandoff = attachContextHandoff(
          withEvidenceState as SearchNotesResult,
          parsed,
          { available: contextToolAvailable, toolName: 'getContext' },
        )
        return session
          ? { ...withContextHandoff, followUpsUsed: session.followUpsUsed, maxFollowUps: session.maxFollowUps }
          : withContextHandoff
      } catch (error) {
        if (attempt && session) session.failAttempt(attempt.attemptId, error)
        throw error
      }
    },
  })
}
