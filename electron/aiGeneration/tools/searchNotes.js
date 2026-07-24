const { runEvidenceGatedSearch } = require('./adaptiveRagController')
const { budgetExceededResult } = require('./corpusAccessSession')
const { attachEvidenceState } = require('./assessmentEngine')

const TOOL_DESCRIPTION = [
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

const READ_NOTE_DESCRIPTION = 'If the result includes readHint.requiresRead=true, call the separate readNote tool with that noteId before answering.'

function uniquePush(items, value) {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim()
  if (!normalized || normalized.length > 80) return
  if (!items.includes(normalized)) items.push(normalized)
}

function extractStrongPhrases(text) {
  // Generic online extraction only: no corpus-specific phrase whitelist.
  // Prefer structured anchors (fields, equations, filenames) over ordinary
  // Chinese prose; strong constraint patterns still surface local must-copy spans.
  const phrases = []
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

function extractMustPreserveTerms(evidence = []) {
  const terms = []
  for (const item of evidence || []) {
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

function appendUnique(items, additions) {
  const seen = new Set(items.map((item) => String(item).trim()).filter(Boolean))
  const result = [...items]
  for (const addition of additions) {
    const value = String(addition || '').trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    result.push(value)
  }
  return result
}

function mapPublicEvidenceItem(item, localId, citationId) {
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

function deriveDeterministicQueryHints(query) {
  const text = String(query || '').replace(/\s+/g, ' ').trim()
  if (!text) return []

  const anchors = []
  const addAnchor = (value) => {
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

function buildEvidenceInstruction(mustPreserveTerms) {
  const preserveList = mustPreserveTerms.length
    ? ` 本次证据的 mustPreserveTerms：${mustPreserveTerms.join('；')}。其中的字段名、文件名、配置 key、等式、数字与强约束短语须在回答中逐字出现；不要用同义改写替代这些结构化锚点。`
    : ''
  return `只基于返回证据回答。必须使用有效 citationId 的方括号格式引用，例如 [1]；不要用 ①/②、项目序号、笔记名或 chunkId 代替 citationId。引用必须直接支撑同一句里的关键事实；不要引用只是相关但不直接支撑该句的证据。证据里的精确技术术语、字段名、文件名、函数名、配置 key、参数名、等式、默认值与数字必须按原文逐字保留，绝对不要改写成同义泛称或意译措辞。证据里包含"必须"、"只能"、"拒绝复用"这类强约束词的边界条件，要复制完整短语，包含原有空格、符号和强约束词。普通中文叙述结论允许自然改写，但不要丢掉证据中的具体事实。对比、分工、多部分问题、多个条件或边界规则要分别回答每一部分，每个部分都必须明确、显式地回答；不要用合并概括丢掉其中一半。${preserveList}若没有直接支撑某个事实的证据，请删掉该事实或说明证据不足。`
}

function buildConservativeInstruction(mustPreserveTerms) {
  const base = buildEvidenceInstruction(mustPreserveTerms)
  return `当前证据未被判定为完全充分（可能查询不匹配或排序不确定）。你只能回答证据直接支持的部分，并明确说明缺少哪些证据；不要为了补全而引用不直接支撑的证据，也不要用通用知识补答。${base}`
}

function hintTerms(value) {
  const text = String(value || '').toLowerCase()
  const terms = text.match(/[a-z][a-z0-9_.-]{1,}|\d+(?:\.\d+)?(?:\/\d+|%)?|[\u3400-\u9fff]{2,}/g) || []
  return [...new Set(terms.filter((term) => !/^(这个|那个|哪些|多少|怎么|如何|项目|系统|工具|笔记)$/.test(term)))]
}

function hintAlignmentScore(question, item) {
  const haystack = [item?.noteTitle, item?.source, item?.headingLabel, ...(item?.headingPath || [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return hintTerms(question).reduce((score, term) => score + (haystack.includes(term) ? 1 : 0), 0)
}

function deriveReadHint(question, evidence, { readiness = null, noteIdHint = null } = {}) {
  const text = String(question || '')
  const specificsDemand = /多少|几个|哪些|哪.{0,4}(?:个|层|种|条|项|点|步|阶段)|[三四五六七八九十百]+(?:个|层|种|条|项|点|步|阶段)|从.{0,8}到|阈值|评分|清单|步骤|字段|分别|具体|顺序|流程/.test(text)
  if (!specificsDemand || !Array.isArray(evidence)) return null
  if (
    readiness?.finalLabel === 'no_evidence'
    || readiness?.label === 'no_evidence'
    || readiness?.answerPolicy === 'abstain_no_evidence'
  ) return null

  const stats = new Map()
  for (const [index, item] of evidence.entries()) {
    const noteId = String(item?.noteId || '')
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
    noteTitle: hit?.noteTitle || hit?.source || 'Unknown Note',
    headingHint: Array.isArray(hit?.headingPath) ? hit.headingPath : [],
    requiresRead: true,
    reason: 'dominant_note_with_specifics_demand',
  }
}

function attachReadHint(result, parsed) {
  const hint = deriveReadHint(parsed.query, result.evidence, {
    readiness: result.readiness,
    noteIdHint: result.noteIdHint,
  })
  if (!hint) return result
  return {
    ...result,
    readHint: hint,
    instruction: `${result.instruction}\n检测到问题要求具体数字、列表、阈值、判断或字段，且证据集中在《${hint.noteTitle}》。回答前必须先调用 readNote 读取 noteId=${hint.noteId}；不要仅凭当前片段猜测。`,
  }
}

function buildSearchNotesTool({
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
  readNoteAvailable = false,
  signal = null,
  toolName = 'searchNotes',
  toolDescription = TOOL_DESCRIPTION,
  allowAutoFallback = true,
}) {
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

  const inputSchema = z.object({
    query: z.string().min(1).describe('A standalone search query in the user’s language.'),
    k: z.number().int().min(1).max(10).optional().describe('How many evidence chunks to return. Default 5.'),
    noteId: z.string().optional().describe('Restrict search to a specific note by id. Usually omit.'),
  })

  let globalCitationCounter = 0

  const NO_EVIDENCE_INSTRUCTION = '没有在用户笔记里找到相关证据。若用户问"我的笔记里有没有/是否记录过/有没有写过"某个内容，请明确说明没有在笔记里找到相关记录，不要用通用知识补答，也不要猜测。'

  function buildNoEvidenceInstruction(mustPreserveTerms = []) {
    if (!mustPreserveTerms.length) return NO_EVIDENCE_INSTRUCTION
    return `${NO_EVIDENCE_INSTRUCTION} 当前结果包含未验证的 mustPreserveTerms：${mustPreserveTerms.join('；')}；这些词不能作为已找到答案的依据。`
  }

  function parseExecuteArgs(args) {
    return {
      query: args?.query,
      k: Number.isInteger(args?.k) && args.k > 0 ? args.k : 5,
      explicitNoteId: typeof args?.noteId === 'string' && args.noteId ? args.noteId : null,
    }
  }

  function readTrace() {
    if (typeof getLastTrace !== 'function') return null
    try {
      return getLastTrace() ?? null
    } catch (error) {
      console.warn('[searchNotes] getLastTrace failed:', error?.message)
      return null
    }
  }

  function mapToGlobalEvidence(localEvidence, attemptId = null) {
    if (session) return session.mapEvidence(localEvidence, { sourceTool: toolName, attemptId })
    return (localEvidence || []).map((item) => {
      const localId = item.citationId
      const globalId = ++globalCitationCounter
      return mapPublicEvidenceItem(item, localId, globalId)
    })
  }

  async function runBaselineSearch({ query, k, explicitNoteId, attemptId = null }) {
    let rewrittenQuery = query
    try {
      const standalone = await standaloneQuery({
        question: query,
        history: getHistory(),
        generate,
      })
      if (standalone && typeof standalone.rewritten === 'string' && standalone.rewritten.trim()) {
        rewrittenQuery = standalone.rewritten.trim()
      }
    } catch (error) {
      console.warn('[searchNotes] standaloneQuery failed, falling back to original query:', error?.message)
    }

    let expandedQueries = [rewrittenQuery]
    try {
      const expansion = await expandQuery({ question: rewrittenQuery, generate })
      if (
        expansion
        && Array.isArray(expansion.queries)
        && expansion.queries.length > 0
      ) {
        expandedQueries = expansion.queries
      }
    } catch (error) {
      console.warn('[searchNotes] expandQuery failed, falling back to single-query:', error?.message)
    }
    expandedQueries = appendUnique(expandedQueries, deriveDeterministicQueryHints(query))

    const targetNoteId = explicitNoteId ?? noteIdHint ?? null
    const results = await ragVector.performRAG(expandedQueries, k, targetNoteId)
    const localEvidence = toEvidenceList(results, { getNoteTitle })
    const evidence = mapToGlobalEvidence(localEvidence, attemptId)
    const mustPreserveTerms = extractMustPreserveTerms(evidence)

    const trace = readTrace()

    return {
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

  async function runAdaptiveSearch({ query, k, explicitNoteId, attemptId = null }) {
    const controllerResult = await runEvidenceGatedSearch({
      question: query,
      k,
      explicitNoteId,
      noteIdHint,
      ragVector,
      getHistory,
      generate,
      standaloneQuery,
      expandQuery,
      toEvidenceList,
      getNoteTitle,
      getLastTrace,
      deterministicQueryHints: deriveDeterministicQueryHints(query),
      signal,
      allowFallback: allowAutoFallback,
    })

    const evidence = mapToGlobalEvidence(controllerResult.evidence, attemptId)
    const mustPreserveTerms = extractMustPreserveTerms(evidence)
    const { answerPolicy } = controllerResult.readiness

    let status
    let instruction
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
      evidence,
      rewrittenQuery: controllerResult.rewrittenQuery,
      expandedQueries: controllerResult.expandedQueries,
      noteIdHint: controllerResult.noteIdHint,
      count: evidence.length,
      status,
      instruction,
      mustPreserveTerms,
      trace: controllerResult.trace,
      readiness: controllerResult.readiness,
      adaptiveTrace: controllerResult.adaptiveTrace,
    }
  }

  return tool({
    description: [toolDescription, readNoteAvailable ? READ_NOTE_DESCRIPTION : ''].filter(Boolean).join(' '),
    inputSchema,
    async execute(args) {
      const parsed = parseExecuteArgs(args)
      let attempt = null
      if (session) {
        const access = session.consumeAccess()
        if (!access.ok) return budgetExceededResult(session)
        // Keep the user's original question as the session intent. Tool query
        // rewrites may vary between attempts and must not rebind completeness.
        session.setQuestion?.(parsed.query, { overwrite: false })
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
        const result = readNoteAvailable ? attachReadHint(raw, parsed) : raw
        const withEvidenceState = session
          ? await attachEvidenceState(result, {
            session,
            question: session.question || parsed.query,
            toolName,
            trace: result.trace,
            readiness: result.readiness,
            strategy: env?.AIDOC_RAG_ADAPTIVE_DISABLE === '1'
              ? 'single-pass'
              : allowAutoFallback ? 'agent-search-legacy' : 'agent-search',
            signal,
            attempt,
          })
          : result
        return session
          ? { ...withEvidenceState, followUpsUsed: session.followUpsUsed, maxFollowUps: session.maxFollowUps }
          : withEvidenceState
      } catch (error) {
        if (attempt) session.failAttempt(attempt.attemptId, error)
        throw error
      }
    },
  })
}

module.exports = {
  buildSearchNotesTool,
  deriveDeterministicQueryHints,
  extractMustPreserveTerms,
  deriveReadHint,
  TOOL_DESCRIPTION,
}
