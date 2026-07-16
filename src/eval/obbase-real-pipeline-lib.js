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

export function makeImportedTitle(relPath) {
  return `[ObBase Eval] ${relPath}`
}

export function resultsToEvidenceText(results) {
  return (Array.isArray(results) ? results : [])
    .map((item) => {
      const doc = Array.isArray(item) ? item[0] : item
      return doc?.pageContent || doc?.content || ''
    })
    .join('\n')
}

export function computeCoverageFromResults(answerPoints, results) {
  const evidence = normalizeForCoverage(resultsToEvidenceText(results))
  const points = Array.isArray(answerPoints) ? answerPoints : []
  const found = []
  const missing = []
  for (const point of points) {
    if (evidence.includes(normalizeForCoverage(point))) found.push(point)
    else missing.push(point)
  }
  return {
    score: points.length ? found.length / points.length : 0,
    found,
    missing,
  }
}

function compactQueryText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

function stripMarkdownExtension(value) {
  return String(value || '').replace(/\.md$/i, '')
}

function relToQueryTerms(sourceRel) {
  const rel = stripMarkdownExtension(sourceRel)
  const terms = []
  for (const part of rel
    .split(/[\\/]+/)
    .map((part) => compactQueryText(part))
    .filter(Boolean)) {
    if (/^\d+$/.test(part)) continue
    terms.push(part)
    const spaced = compactQueryText(part.replace(/[_-]+/g, ' '))
    if (spaced && spaced !== part) terms.push(spaced)
  }
  return [...new Set(terms)]
}

function answerPointToHint(point) {
  const text = compactQueryText(point)
  if (!text) return ''
  return text
    .replace(/^[-*]\s*/, '')
    .replace(/^[0-9]+[.、]\s*/, '')
    .slice(0, 80)
}

function appendUniqueQuery(queries, value, maxQueries) {
  const query = compactQueryText(value)
  if (!query) return
  if (query.length > 180) return
  if (queries.includes(query)) return
  if (queries.length >= maxQueries) return
  queries.push(query)
}

function normalizeQueryTerms(value) {
  return compactQueryText(
    String(value || '')
      .replace(/[？?！!。；;，,、：:（）()[\]{}"'“”‘’]/g, ' ')
      .replace(/\s+/g, ' '),
  )
}

function removeConversationalFillers(value) {
  return normalizeQueryTerms(value)
    .replace(/\b(please|pls)\b/gi, ' ')
    .replace(/这个|那个|到底|请问|我看|好像|比如|的话|一下|啊|呀|呢|吗|么|？/g, ' ')
    .replace(/怎么(才能)?|为什么|是什么|有哪些|多少|如何/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractCodeLikeTerms(value) {
  return [...String(value || '').matchAll(/[A-Za-z][A-Za-z0-9_.-]{2,}(?:\(\))?/g)]
    .map((match) => match[0])
    .filter((term) => !/^(the|and|for|with)$/i.test(term))
}

function extractChineseKeyPhrases(value) {
  const cleaned = removeConversationalFillers(value)
  return cleaned
    .split(/\s+|[？?！!。；;，,、：:（）()[\]{}"'“”‘’]/)
    .map((part) => compactQueryText(part))
    .filter((part) => /[\u4e00-\u9fff]/.test(part) && part.length >= 4)
    .slice(0, 4)
}

const CATALOG_STOPWORDS = new Set([
  '的', '了', '和', '与', '或', '是', '在', '有', '用', '把', '给',
  '这个', '那个', '什么', '怎么', '如何', '哪些', '为什么', '怎么办',
  '什么时', '么时候', '什么时候', '么时', '时候', '怎么样', '怎样',
  '是怎', '是怎么', '怎办', '是否', '到底', '好像', '需要', '应该',
  '做了', '底做', '到底做', '底做了', '做了什', '做了什么',
  '核心', '流程', '方式', '问题', '处理', '方案', '记录', '总结',
  'the', 'and', 'for', 'with', 'from', 'this', 'that', 'agent', 'ai',
])

const CATALOG_ALIAS_GROUPS = [
  ['rag', 'retrieval', 'recall', '检索', '召回'],
  ['rerank', 'reranker', '重排'],
  ['embedding', 'embed', 'vector', '向量'],
  ['index', 'lancedb', '索引'],
  ['agent', 'agentic', '智能体'],
  ['tool', 'tools', '工具'],
  ['permission', 'approval', 'sandbox', '权限'],
  ['context', 'overflow', 'compact', 'compress', '压缩', '溢出', '上下文'],
]

const GENERIC_LATIN_STRUCTURE_TOKENS = new Set([
  'agent', 'agents', 'tool', 'tools', 'phase', 'plan', 'state', 'prompt',
  'project', 'app', 'application', 'llm', 'ai', 'token',
])

const GENERIC_CJK_STRUCTURE_TOKENS = new Set([
  '项目', '应用', '工具', '阶段', '模块', '文件', '系统', '搜索',
  '结果', '网页', '方式', '问题', '处理', '内容', '核心', '整体',
  '区别', '实现',
])

const CJK_QUESTION_PHRASES = [
  '有什么区别',
  '有啥区别',
  '什么区别',
  '怎么实现',
  '如何实现',
  '怎么处理',
  '怎么办',
  '是什么',
  '有哪些',
  '为什么',
  '怎么开始',
  '怎么学习',
  '怎么学',
  '怎么设置',
  '怎么修',
]

function normalizeCatalogText(value) {
  return compactQueryText(
    stripMarkdownExtension(value)
      .toLowerCase()
      .replace(/[`*_>#~|]/g, ' ')
      .replace(/[[\]{}"'“”‘’]/g, ' ')
      .replace(/[？?！!。；;，,、：:（）()<>]/g, ' ')
      .replace(/[\\/]+/g, ' ')
      .replace(/[_-]+/g, ' '),
  )
}

function normalizeCatalogToken(token) {
  return String(token || '')
    .replace(/\(\)$/g, '')
    .replace(/^[._-]+|[._-]+$/g, '')
    .toLowerCase()
    .trim()
}

function addToken(tokens, token) {
  const normalized = normalizeCatalogToken(token)
  if (!normalized) return
  if (CATALOG_STOPWORDS.has(normalized)) return
  if (/^\d+$/.test(normalized)) return
  if (/^[\p{P}\p{S}\s]+$/u.test(normalized)) return
  tokens.push(normalized)
}

function addChineseNgrams(tokens, segment) {
  const text = String(segment || '').trim()
  if (text.length < 2) return
  if (text.length <= 8) addToken(tokens, text)
  for (const size of [2, 3, 4]) {
    if (text.length < size) continue
    for (let i = 0; i <= text.length - size; i++) {
      addToken(tokens, text.slice(i, i + size))
    }
  }
}

function codeLikeTerms(value) {
  return [...String(value || '').matchAll(/[A-Za-z][A-Za-z0-9_.-]{1,}(?:\(\))?/g)]
    .map((match) => match[0])
    .filter((term) => !/^(the|and|for|with)$/i.test(term))
}

function addChineseNumericTokens(tokens, value) {
  const text = String(value || '').replace(/[_-]+/g, ' ')
  for (const match of text.matchAll(/([\u4e00-\u9fff]{1,8})\s*([0-9]+)/g)) {
    const prefix = match[1]
    const number = match[2]
    const maxLen = Math.min(4, prefix.length)
    for (let len = 2; len <= maxLen; len++) {
      addToken(tokens, `${prefix.slice(-len)}${number}`)
    }
  }
}

function addLatinNumericTokens(tokens, value) {
  const text = String(value || '').replace(/[_-]+/g, ' ')
  for (const match of text.matchAll(/\b([A-Za-z][A-Za-z0-9]{1,24})\s+([0-9]+)\b/g)) {
    addToken(tokens, `${match[1]}${match[2]}`)
  }
}

function tokenizeCatalogText(value, { includeAliases = false } = {}) {
  const tokens = []
  const raw = String(value || '')
  addChineseNumericTokens(tokens, raw)
  addLatinNumericTokens(tokens, raw)
  for (const term of codeLikeTerms(raw)) {
    addToken(tokens, term)
    for (const part of term.replace(/\(\)$/g, '').split(/[._-]+/)) {
      if (part.length >= 2) addToken(tokens, part)
    }
  }

  const normalized = normalizeCatalogText(raw)
  for (const word of normalized.split(/\s+/)) {
    if (!word) continue
    if (/[\u4e00-\u9fff]/.test(word)) {
      for (const segment of word.split(/[^\u4e00-\u9fff]+/)) {
        addChineseNgrams(tokens, segment)
      }
    } else if (word.length >= 2) {
      addToken(tokens, word)
    }
  }

  if (includeAliases) {
    const existing = new Set(tokens)
    const compact = normalized.replace(/\s+/g, '')
    for (const group of CATALOG_ALIAS_GROUPS) {
      const matched = group.some((alias) => existing.has(alias) || compact.includes(alias))
      if (!matched) continue
      for (const alias of group) addToken(tokens, alias)
    }
  }

  return [...new Set(tokens)]
}

function cleanCatalogTerm(value) {
  return compactQueryText(
    stripMarkdownExtension(value)
      .replace(/^[0-9]+[_\s-]+/, '')
      .replace(/[_-]+/g, ' ')
      .replace(/[`*_>#~|]/g, ' '),
  )
}

function stripMarkdownInline(value) {
  return compactQueryText(
    String(value || '')
      .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
      .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?]]/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/[*_~#>]/g, ' '),
  )
}

function extractMarkdownHeadings(rawMarkdown) {
  const headings = []
  for (const line of String(rawMarkdown || '').split(/\r?\n/)) {
    const match = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (!match) continue
    const text = stripMarkdownInline(match[2])
    if (text) headings.push(text)
  }
  return headings
}

function addCatalogEntry(entries, seen, entry) {
  const term = cleanCatalogTerm(entry.term)
  if (!term || term.length > 120) return
  const tokens = tokenizeCatalogText(term)
  if (tokens.length === 0) return
  const key = `${entry.rel || ''}\u0000${entry.sourceType || ''}\u0000${term.toLowerCase()}`
  if (seen.has(key)) return
  seen.add(key)
  entries.push({
    term,
    queryText: cleanCatalogTerm(entry.queryText || term),
    rel: entry.rel || null,
    noteId: entry.noteId || null,
    sourceType: entry.sourceType || 'metadata',
    weight: Number(entry.weight || 1),
    tokens,
    normalizedTerm: normalizeCatalogText(term),
  })
}

export function buildObbaseMetadataCatalog({
  corpus = [],
  imported = [],
} = {}) {
  const noteIdByRel = new Map((Array.isArray(imported) ? imported : [])
    .map((item) => [item.rel, item.noteId]))
  const entries = []
  const seen = new Set()
  const safeCorpus = Array.isArray(corpus) ? corpus : []

  for (const note of safeCorpus) {
    const rel = String(note?.rel || '')
    if (!rel) continue
    const noteId = noteIdByRel.get(rel) || null
    const parts = rel.split(/[\\/]+/).map(cleanCatalogTerm).filter(Boolean)
    const leaf = parts[parts.length - 1]
    const parents = parts.slice(0, -1)

    if (leaf) {
      addCatalogEntry(entries, seen, {
        term: leaf,
        rel,
        noteId,
        sourceType: 'title',
        weight: 5,
      })
    }
    for (const parent of parents) {
      addCatalogEntry(entries, seen, {
        term: parent,
        rel,
        noteId,
        sourceType: 'path',
        weight: 2,
      })
    }
    const pathTail = parts.slice(-3).join(' ')
    if (pathTail && pathTail !== leaf) {
      addCatalogEntry(entries, seen, {
        term: pathTail,
        queryText: [parents.slice(-1)[0], leaf].filter(Boolean).join(' '),
        rel,
        noteId,
        sourceType: 'path-tail',
        weight: 3,
      })
    }

    const headings = extractMarkdownHeadings(note.rawMarkdown)
    for (const heading of headings.slice(0, 80)) {
      addCatalogEntry(entries, seen, {
        term: heading,
        rel,
        noteId,
        sourceType: 'heading',
        weight: 5,
      })
      if (leaf && normalizeCatalogText(heading) !== normalizeCatalogText(leaf)) {
        addCatalogEntry(entries, seen, {
          term: `${leaf} ${heading}`,
          queryText: `${leaf} ${heading}`,
          rel,
          noteId,
          sourceType: 'title-heading',
          weight: 6,
        })
      }
    }

    for (const term of [...new Set(codeLikeTerms(note.rawMarkdown))].slice(0, 80)) {
      addCatalogEntry(entries, seen, {
        term,
        rel,
        noteId,
        sourceType: 'code',
        weight: 4,
      })
    }
  }

  const tokenDocumentFrequency = new Map()
  for (const entry of entries) {
    for (const token of new Set(entry.tokens)) {
      tokenDocumentFrequency.set(token, (tokenDocumentFrequency.get(token) || 0) + 1)
    }
  }

  return {
    entries,
    tokenDocumentFrequency,
    stats: {
      noteCount: safeCorpus.length,
      entryCount: entries.length,
      tokenCount: tokenDocumentFrequency.size,
    },
  }
}

export function searchObbaseMetadataCatalog({
  catalog,
  query,
  maxEntries = 5,
  minScore = 1.25,
} = {}) {
  const entries = Array.isArray(catalog?.entries) ? catalog.entries : []
  const queryTokens = tokenizeCatalogText(query, { includeAliases: true })
  const queryTokenSet = new Set(queryTokens)
  const normalizedQuery = normalizeCatalogText(query)
  const compactQuery = normalizedQuery.replace(/\s+/g, '')
  const docFrequency = catalog?.tokenDocumentFrequency || new Map()
  const entryCount = Math.max(1, entries.length)
  const scored = []

  for (const entry of entries) {
    const entryTokens = Array.isArray(entry.tokens) ? entry.tokens : []
    if (entryTokens.length === 0) continue
    const entryTokenSet = new Set(entryTokens)
    const matchedTokens = []
    let tokenScore = 0
    for (const token of queryTokenSet) {
      if (!entryTokenSet.has(token)) continue
      matchedTokens.push(token)
      const df = docFrequency.get(token) || 1
      const idf = Math.log(1 + entryCount / df)
      const lengthBoost = token.length >= 4 ? 1.4 : 1
      const structureNumberBoost = /[\u4e00-\u9fff]{1,8}[0-9]+$/.test(token) ? 8 : 1
      tokenScore += idf * lengthBoost * structureNumberBoost
    }

    const normalizedTerm = entry.normalizedTerm || normalizeCatalogText(entry.term)
    const compactTerm = normalizedTerm.replace(/\s+/g, '')
    let phraseScore = 0
    if (normalizedTerm && normalizedQuery.includes(normalizedTerm)) phraseScore += 4
    if (compactTerm && compactQuery.includes(compactTerm)) phraseScore += 4
    if (compactTerm && compactQuery && compactTerm.includes(compactQuery) && compactQuery.length >= 4) {
      phraseScore += 2
    }

    if (matchedTokens.length === 0 && phraseScore === 0) continue
    const coverage = matchedTokens.length / Math.max(1, Math.min(queryTokens.length, entryTokens.length))
    const score = tokenScore + phraseScore + coverage + (Number(entry.weight || 1) * 0.15)
    if (score < minScore) continue
    scored.push({
      term: entry.term,
      queryText: entry.queryText || entry.term,
      rel: entry.rel,
      noteId: entry.noteId,
      sourceType: entry.sourceType,
      score,
      matchedTokens,
    })
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (b.matchedTokens.length !== a.matchedTokens.length) {
      return b.matchedTokens.length - a.matchedTokens.length
    }
    return `${a.rel || ''}/${a.term}`.localeCompare(`${b.rel || ''}/${b.term}`, 'zh-Hans-CN')
  })

  return scored.slice(0, maxEntries)
}

function isChineseNumberedStructureToken(token) {
  return /[\u4e00-\u9fff]{1,8}[0-9]+$/.test(token)
}

function isLatinNumberedStructureToken(token) {
  return /^[a-z][a-z0-9]{1,24}[0-9]+$/.test(token)
}

function isSpecificLatinStructureToken(token) {
  return /[a-z]/i.test(token)
    && token.length >= 5
    && !GENERIC_LATIN_STRUCTURE_TOKENS.has(token)
}

function isQuestionPhraseChineseToken(token) {
  const normalized = normalizeCatalogToken(token)
  if (!/[\u4e00-\u9fff]/.test(normalized)) return false
  return CJK_QUESTION_PHRASES.some((phrase) => (
    phrase.includes(normalized) || normalized.includes(phrase)
  ))
}

function isSpecificChineseStructureToken(token) {
  return /[\u4e00-\u9fff]/.test(token)
    && token.length >= 3
    && !CATALOG_STOPWORDS.has(token)
    && !GENERIC_CJK_STRUCTURE_TOKENS.has(token)
    && !isQuestionPhraseChineseToken(token)
}

function hasStrongMetadataSignal(query, match) {
  const queryTokens = new Set(tokenizeCatalogText(query))
  return (Array.isArray(match?.matchedTokens) ? match.matchedTokens : [])
    .some((token) => queryTokens.has(token)
      && (isChineseNumberedStructureToken(token)
        || isLatinNumberedStructureToken(token)
        || isSpecificLatinStructureToken(token)))
}

function classifyMetadataSignal(query, match) {
  const queryTokens = new Set(tokenizeCatalogText(query))
  const matchedTokens = (Array.isArray(match?.matchedTokens) ? match.matchedTokens : [])
    .filter((token) => queryTokens.has(token))
  if (matchedTokens.some((token) => isChineseNumberedStructureToken(token)
    || isLatinNumberedStructureToken(token)
    || isSpecificLatinStructureToken(token))) {
    return { strength: 'strong', confidence: 1 }
  }

  const specificChineseTokens = matchedTokens.filter(isSpecificChineseStructureToken)
  const structuralSource = ['title', 'path-tail', 'heading', 'title-heading', 'code'].includes(match?.sourceType)
  if (structuralSource && Number(match?.score || 0) >= 24 && specificChineseTokens.length >= 2) {
    return { strength: 'medium', confidence: 0.55 }
  }

  return { strength: 'none', confidence: 0 }
}

function mergeUniqueTokens(existing, incoming) {
  return [...new Set([...(existing || []), ...(incoming || [])])]
}

export function deriveObbaseMetadataPrior({
  query,
  catalog,
  maxMatches = 8,
} = {}) {
  const inspectedMatches = searchObbaseMetadataCatalog({
    catalog,
    query,
    maxEntries: Math.max(maxMatches * 5, 40),
  })
  const matches = inspectedMatches.slice(0, maxMatches)
  const usedMatches = []
  const notePriors = new Map()

  for (const match of inspectedMatches) {
    if (usedMatches.length >= maxMatches) break
    if (!match?.noteId) continue
    const signal = classifyMetadataSignal(query, match)
    if (signal.strength === 'none') continue
    const usedMatch = { ...match, signalStrength: signal.strength, confidence: signal.confidence }
    usedMatches.push(usedMatch)

    const existing = notePriors.get(match.noteId) || {
      noteId: match.noteId,
      rel: match.rel,
      confidence: 0,
      rawScore: 0,
      matchedTokens: [],
      terms: [],
      matches: [],
    }
    existing.confidence = Math.max(existing.confidence, signal.confidence)
    existing.rawScore = Math.max(existing.rawScore, Number(match.score || 0))
    existing.matchedTokens = mergeUniqueTokens(existing.matchedTokens, match.matchedTokens)
    existing.terms = mergeUniqueTokens(existing.terms, [match.queryText || match.term])
    existing.matches.push(usedMatch)
    notePriors.set(match.noteId, existing)
  }

  return { matches, usedMatches, notePriors }
}

export function deriveObbaseMetadataCatalogQueries({
  query,
  catalog,
  maxQueries = 2,
  maxMatches = 5,
} = {}) {
  const matches = searchObbaseMetadataCatalog({ catalog, query, maxEntries: maxMatches })
  const queries = []
  appendUniqueQuery(queries, query, maxQueries)

  const usedMatches = matches.filter((match) => hasStrongMetadataSignal(query, match))
  const matchedTerms = usedMatches
    .map((match) => cleanCatalogTerm(match.queryText || match.term))
    .filter(Boolean)

  for (const term of matchedTerms) {
    appendUniqueQuery(queries, `${query} ${term.slice(0, 90)}`, maxQueries)
  }

  return { queries, matches, usedMatches }
}

function candidateDocument(candidate) {
  return Array.isArray(candidate) ? candidate[0] : candidate
}

function candidateScore(candidate) {
  return Array.isArray(candidate) ? candidate[1] : null
}

function candidateMetadata(candidate) {
  const doc = candidateDocument(candidate)
  return doc?.metadata || candidate?.metadata || {}
}

function candidateContent(candidate) {
  const doc = candidateDocument(candidate)
  return doc?.pageContent || doc?.content || candidate?.pageContent || candidate?.content || ''
}

function candidateHeadingText(candidate) {
  const metadata = candidateMetadata(candidate)
  return Array.isArray(metadata.headingPath) ? metadata.headingPath.join(' ') : ''
}

function cloneCandidateWithMetadataPrior(candidate, metadataPrior, newRank) {
  if (Array.isArray(candidate)) {
    const [doc, score] = candidate
    return [
      {
        ...(doc || {}),
        metadata: {
          ...(doc?.metadata || {}),
          metadataPrior,
        },
      },
      score,
    ]
  }
  return {
    ...(candidate || {}),
    rank: newRank,
    metadataPrior,
  }
}

function countTokenOverlap(tokens, text) {
  if (!tokens?.length || !text) return 0
  const textTokens = new Set(tokenizeCatalogText(text))
  return tokens.filter((token) => textTokens.has(token)).length
}

function scoreCandidateMetadataPrior(candidate, priorInfo, originalRank) {
  if (!priorInfo) {
    return {
      applied: false,
      originalRank,
      adjustedRank: originalRank,
      boost: 0,
      noteBoost: 0,
      headingBoost: 0,
      contentBoost: 0,
    }
  }

  const confidence = Number(priorInfo.confidence || 0)
  const matchedTokens = Array.isArray(priorInfo.matchedTokens) ? priorInfo.matchedTokens : []
  const noteBoost = 5 * confidence
  const headingOverlap = countTokenOverlap(matchedTokens, candidateHeadingText(candidate))
  const contentOverlap = countTokenOverlap(matchedTokens, candidateContent(candidate).slice(0, 800))
  const headingBoost = Math.min(4, headingOverlap * 2) * confidence
  const contentBoost = Math.min(2, contentOverlap * 0.5) * confidence
  const boost = noteBoost + headingBoost + contentBoost
  return {
    applied: boost > 0,
    originalRank,
    adjustedRank: originalRank - boost,
    boost,
    noteBoost,
    headingBoost,
    contentBoost,
    rel: priorInfo.rel,
    matchedTokens,
    terms: priorInfo.terms || [],
  }
}

export function rerankCandidatesWithObbaseMetadataPrior({
  candidates = [],
  prior,
} = {}) {
  const safeCandidates = Array.isArray(candidates) ? candidates : []
  const notePriors = prior?.notePriors instanceof Map ? prior.notePriors : new Map()
  const ranked = safeCandidates.map((candidate, index) => {
    const metadata = candidateMetadata(candidate)
    const noteId = metadata.noteId || null
    const originalRank = Number(candidateDocument(candidate)?.rank || candidate?.rank || index + 1)
    const metadataPrior = scoreCandidateMetadataPrior(candidate, notePriors.get(noteId), originalRank)
    return { candidate, originalRank, metadataPrior }
  })

  ranked.sort((a, b) => {
    if (a.metadataPrior.adjustedRank !== b.metadataPrior.adjustedRank) {
      return a.metadataPrior.adjustedRank - b.metadataPrior.adjustedRank
    }
    return a.originalRank - b.originalRank
  })

  return ranked.map((item, index) => cloneCandidateWithMetadataPrior(
    item.candidate,
    item.metadataPrior,
    index + 1,
  ))
}

export function deriveObbaseQueryOnlyDeterministicQueries({
  query,
  maxQueries = 5,
} = {}) {
  const queries = []
  appendUniqueQuery(queries, query, maxQueries)

  const normalized = normalizeQueryTerms(query)
  appendUniqueQuery(queries, normalized, maxQueries)

  const withoutFillers = removeConversationalFillers(query)
  appendUniqueQuery(queries, withoutFillers, maxQueries)

  const codeTerms = extractCodeLikeTerms(query)
  if (codeTerms.length) appendUniqueQuery(queries, codeTerms.join(' '), maxQueries)

  const chinesePhrases = extractChineseKeyPhrases(query)
  if (chinesePhrases.length) appendUniqueQuery(queries, chinesePhrases.join(' '), maxQueries)

  return queries
}

export function deriveObbaseDeterministicQueries({
  query,
  sourceRel = '',
  answerPoints = [],
  maxQueries = 5,
} = {}) {
  const queries = []
  appendUniqueQuery(queries, query, maxQueries)

  const relTerms = relToQueryTerms(sourceRel)
  const leaf = relTerms[relTerms.length - 1]
  if (leaf) appendUniqueQuery(queries, `${query} ${leaf}`, maxQueries)

  const pathTail = relTerms.slice(-3).join(' ')
  if (pathTail) appendUniqueQuery(queries, pathTail, maxQueries)

  const usefulAnswerPoints = (Array.isArray(answerPoints) ? answerPoints : [])
    .map(answerPointToHint)
    .filter((point) => point && point.length >= 2)
  if (usefulAnswerPoints.length) {
    appendUniqueQuery(queries, `${query} ${usefulAnswerPoints.slice(0, 3).join(' ')}`, maxQueries)
    for (const point of usefulAnswerPoints) {
      appendUniqueQuery(queries, point, maxQueries)
    }
  }

  return queries
}

function normalizeKValues(kValues) {
  const values = (Array.isArray(kValues) ? kValues : [kValues])
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0)
  return [...new Set(values)].sort((a, b) => a - b)
}

function resultToDocument(result) {
  return Array.isArray(result) ? result[0] : result
}

function resultToScore(result) {
  return Array.isArray(result) ? result[1] : null
}

function candidateToResult(candidate) {
  if (Array.isArray(candidate)) return candidate
  if (!candidate || typeof candidate !== 'object') return [{ pageContent: '', metadata: {} }, null]
  return [
    {
      pageContent: candidate.pageContent || candidate.content || '',
      metadata: candidate.metadata || {},
    },
    candidate.distance ?? candidate.keywordScore ?? candidate.rerank?.score ?? null,
  ]
}

function relForDocument(doc, relByNoteId) {
  const noteId = doc?.metadata?.noteId
  return relByNoteId?.get?.(noteId) || noteId || 'unknown'
}

function previewText(text, maxChars = 220) {
  const compact = String(text || '').replace(/\s+/g, ' ').trim()
  return compact.length > maxChars ? `${compact.slice(0, maxChars)}...` : compact
}

export function buildRetrievalDiagnostics({
  answerPoints,
  results,
  sourceRel,
  relByNoteId = new Map(),
  kValues = [5, 10, 20],
}) {
  const normalizedKValues = normalizeKValues(kValues)
  const safeResults = Array.isArray(results) ? results : []
  const maxK = normalizedKValues.length ? Math.max(...normalizedKValues) : safeResults.length
  const topChunks = safeResults.slice(0, maxK).map((result, index) => {
    const doc = resultToDocument(result)
    const metadata = doc?.metadata || {}
    return {
      rank: index + 1,
      rel: relForDocument(doc, relByNoteId),
      noteId: metadata.noteId || null,
      chunkId: metadata.chunkId || null,
      headingPath: Array.isArray(metadata.headingPath) ? metadata.headingPath : [],
      blockType: metadata.blockType || null,
      contentHash: metadata.contentHash || null,
      score: resultToScore(result),
      preview: previewText(doc?.pageContent || doc?.content || ''),
    }
  })

  const coverageByK = {}
  const sourceHitByK = {}
  const topRelsByK = {}
  for (const k of normalizedKValues) {
    const subset = safeResults.slice(0, k)
    const topRels = subset.map((result) => relForDocument(resultToDocument(result), relByNoteId))
    coverageByK[String(k)] = computeCoverageFromResults(answerPoints, subset)
    sourceHitByK[String(k)] = sourceRel ? topRels.includes(sourceRel) : false
    topRelsByK[String(k)] = topRels
  }

  return {
    kValues: normalizedKValues,
    coverageByK,
    sourceHitByK,
    topRelsByK,
    topChunks,
  }
}

export function buildStageRetrievalDiagnostics({
  answerPoints,
  stages = {},
  sourceRel,
  relByNoteId = new Map(),
  kValues = [5, 10, 20],
}) {
  const out = {}
  for (const [stageName, candidates] of Object.entries(stages || {})) {
    out[stageName] = buildRetrievalDiagnostics({
      answerPoints,
      results: (Array.isArray(candidates) ? candidates : []).map(candidateToResult),
      sourceRel,
      relByNoteId,
      kValues,
    })
  }
  return out
}

export function summarizeKDiagnostics(records, kValues = [5, 10, 20]) {
  const summary = {}
  for (const k of normalizeKValues(kValues)) {
    const key = String(k)
    const covs = records
      .map((record) => Number(record.diagnostics?.coverageByK?.[key]?.score))
      .filter((value) => Number.isFinite(value))
    const count = covs.length
    const full = covs.filter((value) => value >= 1).length
    const partial = covs.filter((value) => value > 0 && value < 1).length
    const miss = covs.filter((value) => value === 0).length
    const mean = count ? covs.reduce((sum, value) => sum + value, 0) / count : 0
    const sourceHit = records.filter((record) => record.diagnostics?.sourceHitByK?.[key] === true).length
    summary[key] = {
      count,
      full,
      partial,
      miss,
      mean,
      fullRate: count ? full / count : 0,
      sourceHit,
      sourceHitRate: count ? sourceHit / count : 0,
    }
  }
  return summary
}

function summarizeDiagnosticsForRecords(records, getDiagnostics, kValues = [5, 10, 20]) {
  const summary = {}
  for (const k of normalizeKValues(kValues)) {
    const key = String(k)
    const covs = records
      .map((record) => Number(getDiagnostics(record)?.coverageByK?.[key]?.score))
      .filter((value) => Number.isFinite(value))
    const count = covs.length
    const full = covs.filter((value) => value >= 1).length
    const partial = covs.filter((value) => value > 0 && value < 1).length
    const miss = covs.filter((value) => value === 0).length
    const mean = count ? covs.reduce((sum, value) => sum + value, 0) / count : 0
    const sourceHit = records.filter((record) => getDiagnostics(record)?.sourceHitByK?.[key] === true).length
    summary[key] = {
      count,
      full,
      partial,
      miss,
      mean,
      fullRate: count ? full / count : 0,
      sourceHit,
      sourceHitRate: count ? sourceHit / count : 0,
    }
  }
  return summary
}

export function summarizeStageDiagnostics(records, stageNames = [], kValues = [5, 10, 20]) {
  const names = stageNames.length
    ? stageNames
    : [...new Set(records.flatMap((record) => Object.keys(record.stageDiagnostics || {})))]
  const summary = {}
  for (const stageName of names) {
    summary[stageName] = summarizeDiagnosticsForRecords(
      records,
      (record) => record.stageDiagnostics?.[stageName],
      kValues,
    )
  }
  return summary
}

export function summarizeRealPipelineRecall(records, { phase1Summary = null } = {}) {
  const covs = records.map((r) => Number(r.cov)).filter((n) => Number.isFinite(n))
  const count = covs.length
  const full = covs.filter((n) => n >= 1).length
  const partial = covs.filter((n) => n > 0 && n < 1).length
  const miss = covs.filter((n) => n === 0).length
  const mean = count ? covs.reduce((sum, n) => sum + n, 0) / count : 0
  const fullRate = count ? full / count : 0
  const deltaFullRate = phase1Summary ? fullRate - Number(phase1Summary.fullRate || 0) : null

  let verdict = 'Real pipeline roughly matches the vector lower bound.'
  if (deltaFullRate != null && deltaFullRate >= 0.1) {
    verdict = 'Real pipeline materially improves over the vector lower bound; hybrid/rerank is closing a meaningful gap.'
  } else if (deltaFullRate != null && deltaFullRate <= -0.05) {
    verdict = 'Real pipeline underperforms the lower bound; investigate import fidelity, indexing, or retrieval config before judging fallback.'
  } else if (fullRate >= 0.9) {
    verdict = 'Real pipeline also covers almost all queries; fallback remains hard to justify for this corpus.'
  }

  return { count, full, partial, miss, mean, fullRate, deltaFullRate, verdict }
}

export function renderRealPipelineReportMd(report) {
  const summary = report.summary
  const records = Array.isArray(report.records) ? report.records : []
  const kDiagnostics = report.kDiagnostics || null
  const stageDiagnostics = report.stageDiagnostics || null
  const kRows = kDiagnostics
    ? Object.entries(kDiagnostics)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([k, stats]) => `| ${k} | ${(stats.fullRate * 100).toFixed(1)}% | ${stats.mean.toFixed(3)} | ${(stats.sourceHitRate * 100).toFixed(1)}% | ${stats.full || 0} | ${stats.partial || 0} | ${stats.miss || 0} |`)
    : []
  const diagnosticColumns = kRows.length
    ? [
      '',
      '## K Sweep Diagnostics',
      '',
      '| k | fullRate | mean cov | sourceHit@k | full | partial | miss |',
      '| ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
      ...kRows,
    ]
    : []
  const stageRows = stageDiagnostics
    ? Object.entries(stageDiagnostics)
      .flatMap(([stage, byK]) => Object.entries(byK || {})
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([k, stats]) => `| ${stage} | ${k} | ${(stats.fullRate * 100).toFixed(1)}% | ${stats.mean.toFixed(3)} | ${(stats.sourceHitRate * 100).toFixed(1)}% | ${stats.full || 0} | ${stats.partial || 0} | ${stats.miss || 0} |`))
    : []
  const stageDiagnosticColumns = stageRows.length
    ? [
      '',
      '## Stage Diagnostics',
      '',
      '| stage | k | fullRate | mean cov | sourceHit@k | full | partial | miss |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
      ...stageRows,
    ]
    : []
  return [
    '# ObBase Real Pipeline Validation',
    '',
    `Generated: ${report.generatedAt}`,
    `Corpus: ${report.config.corpusNotes} notes; imported: ${report.config.importedNotes}; top-k=${report.config.topK}`,
    '',
    '## Verdict',
    '',
    summary.verdict,
    '',
    '## Distribution',
    '',
    `- full coverage (cov=1): ${summary.full}/${summary.count} (${(summary.fullRate * 100).toFixed(1)}%)`,
    `- partial (0<cov<1): ${summary.partial}`,
    `- miss (cov=0): ${summary.miss}`,
    `- mean cov: ${summary.mean.toFixed(3)}`,
    summary.deltaFullRate == null ? '- delta fullRate vs phase1: n/a' : `- delta fullRate vs phase1: ${summary.deltaFullRate.toFixed(3)}`,
    ...diagnosticColumns,
    ...stageDiagnosticColumns,
    '',
    '## Partial / Miss Queries',
    '',
    '| cov | sourceHit@5 | sourceHit@10 | sourceHit@20 | query | source note | answer points |',
    '| ---: | ---: | ---: | ---: | --- | --- | --- |',
    ...records.filter((r) => r.cov < 1).sort((a, b) => a.cov - b.cov)
      .map((r) => {
        const sourceHit = r.diagnostics?.sourceHitByK || {}
        const hit5 = sourceHit['5'] == null ? 'n/a' : String(sourceHit['5'])
        const hit10 = sourceHit['10'] == null ? 'n/a' : String(sourceHit['10'])
        const hit20 = sourceHit['20'] == null ? 'n/a' : String(sourceHit['20'])
        return `| ${r.cov.toFixed(2)} | ${hit5} | ${hit10} | ${hit20} | ${r.query.replace(/\|/g, '/')} | ${r.sourceRel} | ${r.answerPoints.join(', ').replace(/\|/g, '/')} |`
      }),
    '',
  ].join('\n')
}
