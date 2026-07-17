const { tokenize: defaultTokenize } = require('./bigramTokenizer')
const { mapRagSearchResultItem, normalizeHeadingPath } = require('../../embedding/ragVectorIndex')
const { buildPreview, buildTraceId } = require('./vectorRetriever')

const DEFAULT_BM25_K1 = 1.2
const DEFAULT_BM25_B = 0.75
const DEFAULT_STOPWORDS = new Set([
  '的', '了', '和', '与', '或', '在', '是', '我', '你', '他', '她', '它',
  '这', '那', '有', '把', '给', '从', '到', '里', '上', '下',
  '什么', '是什', '为什', '为什么', '怎么', '如何', '哪些', '哪里', '多少',
  '当前', '现在', '这个', '那个', '一下', '帮我', '请问', '应该', '是否',
  '可以', '能否', '需要', '主要', '如果', '以及', '分别', '大约',
  '今天', '你好', '关于', '里面', '用的', '的是',
])

function hasCjk(token) {
  return /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(token)
}

function normalizeToken(token) {
  return String(token || '').trim().toLowerCase()
}

function unique(tokens) {
  return [...new Set(tokens)]
}

function filterKeywordTokens(tokens, stopwords = DEFAULT_STOPWORDS) {
  const filtered = []
  for (const raw of tokens || []) {
    const token = normalizeToken(raw)
    if (!token) continue
    if (stopwords.has(token)) continue
    if (hasCjk(token) && token.length <= 1) continue
    if (/^[\p{P}\p{S}\s]+$/u.test(token)) continue
    filtered.push(token)
  }
  return unique(filtered)
}

function buildTermFrequency(tokens) {
  const termFrequency = new Map()
  for (const token of tokens) {
    termFrequency.set(token, (termFrequency.get(token) || 0) + 1)
  }
  return termFrequency
}

function computeBm25Score({ queryTokens, doc, docFrequency, docCount, avgDocLength, k1, b }) {
  let score = 0
  let matchedTokenCount = 0
  for (const token of queryTokens) {
    const tf = doc.termFrequency.get(token) || 0
    if (tf === 0) continue
    matchedTokenCount += 1
    const df = docFrequency.get(token) || 0
    const idf = Math.log(1 + (docCount - df + 0.5) / (df + 0.5))
    const denominator = tf + k1 * (1 - b + b * (doc.length / avgDocLength))
    score += idf * ((tf * (k1 + 1)) / denominator)
  }
  return { score, matchedTokenCount }
}

function normalizeHeadingText(value) {
  if (Array.isArray(value)) return value.join(' ')
  if (value && typeof value[Symbol.iterator] === 'function') return Array.from(value).join(' ')
  return ''
}

function buildKeywordDocumentText(row, { includeSourceMetadata = false } = {}) {
  const metadataParts = includeSourceMetadata ? [
    row?.source,
    normalizeHeadingText(row?.headingpath),
  ] : [
    normalizeHeadingText(row?.headingpath),
  ]
  return [
    ...metadataParts,
    row?.text,
  ].filter(Boolean).join('\n')
}

async function buildKeywordIndex({
  table,
  tokenizer = defaultTokenize,
  tokenFilter = filterKeywordTokens,
  includeSourceMetadata = process.env.RAG_SOURCE_METADATA_RETRIEVAL_ENABLE === '1',
  bm25 = {},
  now = () => Date.now(),
}) {
  const idToRow = new Map()
  const documents = new Map()
  const docFrequency = new Map()
  let chunkCount = 0

  const rows = typeof table.toArray === 'function'
    ? await table.toArray()
    : await (async () => {
        const rowCount = await table.countRows()
        return rowCount > 0 ? table.query().limit(rowCount).toArray() : []
      })()
  for (const row of rows) {
    const id = row?.chunkid
    if (typeof id !== 'string' || id.length === 0) continue
    idToRow.set(id, row)
    const tokens = tokenFilter(tokenizer(buildKeywordDocumentText(row, { includeSourceMetadata })))
    if (tokens.length > 0) {
      const termFrequency = buildTermFrequency(tokens)
      documents.set(id, {
        id,
        length: tokens.length,
        termFrequency,
      })
      for (const token of termFrequency.keys()) {
        docFrequency.set(token, (docFrequency.get(token) || 0) + 1)
      }
      chunkCount += 1
    }
  }

  const totalLength = [...documents.values()].reduce((sum, doc) => sum + doc.length, 0)
  const avgDocLength = documents.size > 0 ? totalLength / documents.size : 0

  return {
    index: { type: 'bm25' },
    idToRow,
    chunkCount,
    builtAtMs: now(),
    tokenizer,
    tokenFilter,
    bm25: {
      documents,
      docFrequency,
      avgDocLength,
      k1: bm25.k1 ?? DEFAULT_BM25_K1,
      b: bm25.b ?? DEFAULT_BM25_B,
    },
  }
}

async function retrieveKeywordCandidates({
  query,
  k = 5,
  noteId = null,
  pathPrefix = null,
  maxPerNote = null,
  keywordIndex,
  tokenizer = defaultTokenize,
  questionId = null,
  now = () => Date.now(),
}) {
  const t0 = now()
  const tokenFilter = keywordIndex.tokenFilter || filterKeywordTokens
  const tokens = tokenFilter(tokenizer(query || ''))
  const tTok = now()

  const staleIds = []
  const scored = []

  const bm25 = keywordIndex.bm25 || {}
  const documents = bm25.documents || new Map()
  const docFrequency = bm25.docFrequency || new Map()
  const docCount = documents.size
  if (tokens.length > 0 && docCount > 0) {
    for (const doc of documents.values()) {
      const { score, matchedTokenCount } = computeBm25Score({
        queryTokens: tokens,
        doc,
        docFrequency,
        docCount,
        avgDocLength: bm25.avgDocLength || 1,
        k1: bm25.k1 ?? DEFAULT_BM25_K1,
        b: bm25.b ?? DEFAULT_BM25_B,
      })
      if (score > 0) {
        scored.push({ id: doc.id, score, matchedTokenCount })
      }
    }
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      if (b.matchedTokenCount !== a.matchedTokenCount) return b.matchedTokenCount - a.matchedTokenCount
      return a.id.localeCompare(b.id)
    })
  }
  const tSearch = now()

  const candidates = []
  const noteCounts = new Map()
  const normalizedPathPrefix = String(pathPrefix || '').trim()
  const perNoteLimit = Number.isInteger(maxPerNote) && maxPerNote > 0 ? maxPerNote : null
  for (const entry of scored) {
    const { id, score, matchedTokenCount } = entry
    const row = keywordIndex.idToRow.get(id)
    if (!row) {
      staleIds.push(id)
      continue
    }
    const [document] = mapRagSearchResultItem(row)
    if (noteId && document.metadata.noteId !== noteId) continue
    if (normalizedPathPrefix) {
      const source = String(document.metadata.source || '')
      const sourceWithoutEvalPrefix = source.replace(/^\[ObBase Eval\]\s*/, '')
      if (!source.startsWith(normalizedPathPrefix) && !sourceWithoutEvalPrefix.startsWith(normalizedPathPrefix)) continue
    }
    const candidateNoteId = String(document.metadata.noteId || '')
    const noteCount = noteCounts.get(candidateNoteId) || 0
    if (perNoteLimit && noteCount >= perNoteLimit) continue
    noteCounts.set(candidateNoteId, noteCount + 1)
    candidates.push({
      rank: candidates.length + 1,
      distance: null,
      displaySimilarity: null,
      keywordScore: score,
      keywordMatchedTokenCount: matchedTokenCount,
      pageContent: document.pageContent,
      metadata: {
        ...document.metadata,
        headingPath: normalizeHeadingPath(document.metadata.headingPath),
      },
    })
    if (candidates.length >= k) break
  }

  const tEnd = now()

  const trace = {
    traceId: buildTraceId({ questionId, timestamp: tEnd }),
    retriever: 'keyword',
    searchModel: 'bm25',
    query,
    k,
    noteId,
    pathPrefix: normalizedPathPrefix || null,
    maxPerNote: perNoteLimit,
    tokenCount: tokens.length,
    staleIds,
    timings: {
      tokenizeMs: tTok - t0,
      searchMs: tSearch - tTok,
      totalMs: tEnd - t0,
    },
    candidates: candidates.map((c) => ({
      rank: c.rank,
      noteId: c.metadata.noteId,
      chunkId: c.metadata.chunkId,
      headingPath: c.metadata.headingPath,
      blockType: c.metadata.blockType,
      distance: null,
      displaySimilarity: null,
      keywordScore: c.keywordScore,
      keywordMatchedTokenCount: c.keywordMatchedTokenCount,
      contentHash: c.metadata.contentHash,
      preview: buildPreview(c.pageContent),
    })),
  }

  return { candidates, trace }
}

module.exports = {
  buildKeywordIndex,
  buildKeywordDocumentText,
  filterKeywordTokens,
  retrieveKeywordCandidates,
}
