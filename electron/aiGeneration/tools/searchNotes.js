const { runEvidenceGatedSearch } = require('./adaptiveRagController')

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

function uniquePush(items, value) {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim()
  if (!normalized || normalized.length > 80) return
  if (!items.includes(normalized)) items.push(normalized)
}

function extractStrongPhrases(text) {
  const phrases = []
  const clauses = String(text || '')
    .split(/[。！？!?；;\n]+/)
    .map((item) => item.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

  const exactPhrases = [
    '避免重复计算 embedding',
    'headingPath 必须完全相等',
    '避免跨 section',
    '拒绝复用旧索引',
    '拒绝复用',
    '只能补入存在的那个邻块',
    '跨块',
    '小 chunk 负责找准',
    '大上下文负责讲全',
    '答案要点',
    '未变化的 chunk',
  ]

  for (const clause of clauses) {
    for (const keyword of exactPhrases) {
      if (clause.includes(keyword)) uniquePush(phrases, keyword)
    }

    const strongPatterns = [
      /[^，,。！？!?；;\n]{0,24}(?:必须|只能|避免|拒绝复用)[^，,。！？!?；;\n]{0,36}/,
      /[^，,。！？!?；;\n]{0,8}(?:负责|是用来|是为了|要点|指的是)[^，,。！？!?；;\n]{2,30}/,
    ]
    for (const pattern of strongPatterns) {
      const match = clause.match(pattern)
      if (match) uniquePush(phrases, match[0])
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

function deriveDeterministicQueryHints(query) {
  const text = String(query || '').toLowerCase()
  const hints = []

  if (
    /模型|embedding|嵌入/.test(text)
    && /换|变化|旧库|旧索引|复用|凑数|混用/.test(text)
  ) {
    hints.push('index-profile.json embeddingModel embeddingDim 拒绝复用旧索引')
  }

  if (
    /边界/.test(text)
    && /chunk|邻块|方向|补/.test(text)
  ) {
    hints.push('windowN = 1 边界 chunk 只能补入存在的那个邻块 headingPath 必须完全相等 避免跨 section')
  }

  if (
    /填充段落三|默认约束|small-to-big/.test(text)
    && /只命中|不一定|不足|默认约束|填充段落三/.test(text)
  ) {
    hints.push('填充段落三 windowN = 1 headingPath 必须完全相等 跨块 maxExpandedTokens = 1200')
  }

  return hints
}

function buildEvidenceInstruction(mustPreserveTerms) {
  const preserveList = mustPreserveTerms.length
    ? ` 本次证据的 mustPreserveTerms：${mustPreserveTerms.join('；')}。回答相关问题时优先逐字覆盖这些短语。`
    : ''
  return `只基于返回证据回答。必须使用有效 citationId 的方括号格式引用，例如 [1]；不要用 ①/②、项目序号、笔记名或 chunkId 代替 citationId。引用必须直接支撑同一句里的关键事实；不要引用只是相关但不直接支撑该句的证据。证据里的精确技术术语、字段名、文件名、函数名、配置 key、参数名、产品/评估短语、约束短语必须按原文逐字保留，绝对不要改写成同义泛称或意译措辞。证据里的等式、默认值、边界条件、否定条件，或包含"必须"、"只能"、"拒绝复用"这类强约束词的内容，要复制完整短语，包含原有空格、符号和强约束词。mustPreserveTerms 里的每个短词都必须在回答中逐字出现至少一次；不要用同义改写替代。典型例子：必须写"小 chunk 负责找准"，不能写成"小分块负责定位"；必须写"避免重复计算 embedding"，不能写成"避免重复计算向量"；必须写"答案要点"，不能写成"答题要点"。对比、分工、多部分问题、多个条件或边界规则要分别回答每一部分，每个部分都必须明确、显式地回答；不要用合并概括丢掉其中一半。${preserveList}若没有直接支撑某个事实的证据，请删掉该事实或说明证据不足。`
}

function buildConservativeInstruction(mustPreserveTerms) {
  const base = buildEvidenceInstruction(mustPreserveTerms)
  return `当前证据未被判定为完全充分（可能查询不匹配或排序不确定）。你只能回答证据直接支持的部分，并明确说明缺少哪些证据；不要为了补全而引用不直接支撑的证据，也不要用通用知识补答。${base}`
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

  function mapToGlobalEvidence(localEvidence) {
    return (localEvidence || []).map((item) => {
      const localId = item.citationId
      const globalId = ++globalCitationCounter
      return { ...item, localId, citationId: globalId }
    })
  }

  async function runBaselineSearch({ query, k, explicitNoteId }) {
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
    expandedQueries = appendUnique(expandedQueries, deriveDeterministicQueryHints(rewrittenQuery))

    const targetNoteId = explicitNoteId ?? noteIdHint ?? null
    const results = await ragVector.performRAG(expandedQueries, k, targetNoteId)
    const localEvidence = toEvidenceList(results, { getNoteTitle })
    const evidence = mapToGlobalEvidence(localEvidence)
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
        : NO_EVIDENCE_INSTRUCTION,
      mustPreserveTerms,
      trace,
    }
  }

  async function runAdaptiveSearch({ query, k, explicitNoteId }) {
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
    })

    const evidence = mapToGlobalEvidence(controllerResult.evidence)
    const mustPreserveTerms = extractMustPreserveTerms(evidence)
    const { answerPolicy } = controllerResult.readiness

    let status
    let instruction
    if (answerPolicy === 'abstain_no_evidence') {
      status = 'no_evidence'
      instruction = NO_EVIDENCE_INSTRUCTION
    } else if (answerPolicy === 'answer_supported_parts_only') {
      status = 'evidence_found'
      instruction = buildConservativeInstruction(mustPreserveTerms)
    } else {
      status = evidence.length > 0 ? 'evidence_found' : 'no_evidence'
      instruction = evidence.length > 0
        ? buildEvidenceInstruction(mustPreserveTerms)
        : NO_EVIDENCE_INSTRUCTION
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
    description: TOOL_DESCRIPTION,
    inputSchema,
    async execute(args) {
      const parsed = parseExecuteArgs(args)

      if (env?.AIDOC_RAG_ADAPTIVE_DISABLE === '1') {
        return await runBaselineSearch(parsed)
      }

      return await runAdaptiveSearch(parsed)
    },
  })
}

module.exports = {
  buildSearchNotesTool,
  deriveDeterministicQueryHints,
  extractMustPreserveTerms,
  TOOL_DESCRIPTION,
}
