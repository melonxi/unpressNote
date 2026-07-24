import { tokenize as defaultTokenize } from './bigramTokenizer'
import { mapRagSearchResultItem, normalizeHeadingPath } from '../../embedding/ragVectorIndex'
import { buildPreview, buildTraceId } from './vectorRetriever'
import type { KeywordDocument, KeywordIndex, KeywordIndexRow, RagCandidate, RagMetadata } from './types'

const DEFAULT_BM25_K1 = 1.2
const DEFAULT_BM25_B = 0.75
// Stopwords must match bigramTokenizer output (CJK multi-char → length-2 bigrams only).
// 3+ character CJK phrases (e.g. 为什么) never appear as tokens and are omitted.
const DEFAULT_STOPWORDS = new Set([
  '的', '了', '和', '与', '或', '在', '是', '我', '你', '他', '她', '它',
  '这', '那', '有', '把', '给', '从', '到', '里', '上', '下',
  '什么', '是什', '为什', '怎么', '如何', '哪些', '哪里', '多少',
  '当前', '现在', '这个', '那个', '一下', '帮我', '请问', '应该', '是否',
  '可以', '能否', '需要', '主要', '如果', '以及', '分别', '大约',
  '今天', '你好', '关于', '里面', '用的', '的是',
])

interface KeywordTable {
  toArray?(): Promise<KeywordIndexRow[]>
  countRows?(): Promise<number>
  query?(): { limit(limit: number): { toArray(): Promise<KeywordIndexRow[]> } }
}

interface Bm25Options { k1?: number; b?: number }

function hasCjk(token: string): boolean {
  return /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(token)
}

function normalizeToken(token: unknown): string {
  return String(token || '').trim().toLowerCase()
}

function unique(tokens: Iterable<string>): string[] {
  return [...new Set(tokens)]
}

/**
 * Filter tokens for BM25. Preserves multiplicity so document-side TF is real.
 * Query-side callers should pass through uniqueQueryTokens after this.
 */
function filterKeywordTokens(tokens: Iterable<unknown> | null | undefined, stopwords = DEFAULT_STOPWORDS): string[] {
  const filtered: string[] = []
  for (const raw of tokens || []) {
    const token = normalizeToken(raw)
    if (!token) continue
    if (stopwords.has(token)) continue
    if (hasCjk(token) && token.length <= 1) continue
    if (/^[\p{P}\p{S}\s]+$/u.test(token)) continue
    filtered.push(token)
  }
  return filtered
}

function uniqueQueryTokens(tokens: Iterable<string>): string[] {
  return unique(tokens)
}

function buildTermFrequency(tokens: Iterable<string>): Map<string, number> {
  const termFrequency = new Map<string, number>()
  for (const token of tokens) {
    termFrequency.set(token, (termFrequency.get(token) || 0) + 1)
  }
  return termFrequency
}

function computeBm25Score({
  queryTokens,
  doc,
  docFrequency,
  docCount,
  avgDocLength,
  k1,
  b,
}: {
  queryTokens: Iterable<string>
  doc: KeywordDocument
  docFrequency: Map<string, number>
  docCount: number
  avgDocLength: number
  k1: number
  b: number
}): { score: number; matchedTokenCount: number } {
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

function normalizeHeadingText(value: unknown): string {
  if (Array.isArray(value)) return value.join(' ')
  if (value && typeof (value as Iterable<unknown>)[Symbol.iterator] === 'function') return Array.from(value as Iterable<unknown>).join(' ')
  return ''
}

function buildKeywordDocumentText(row: KeywordIndexRow | null | undefined, { includeSourceMetadata = false }: { includeSourceMetadata?: boolean } = {}): string {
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

/** Drop heavy vector payload; keyword search only needs text + metadata. */
function slimRowForKeywordIndex(row: KeywordIndexRow | null | undefined): KeywordIndexRow | null | undefined {
  if (!row || typeof row !== 'object') return row
  return {
    text: row.text,
    noteid: row.noteid,
    source: row.source,
    timestamp: row.timestamp,
    chunkindex: row.chunkindex,
    chunkid: row.chunkid,
    headingpath: row.headingpath,
    blocktype: row.blocktype,
    tokenestimate: row.tokenestimate,
    contenthash: row.contenthash,
  }
}

function addToInvertedIndex(invertedIndex: Map<string, Set<string>>, token: string, docId: string): void {
  let postings = invertedIndex.get(token)
  if (!postings) {
    postings = new Set<string>()
    invertedIndex.set(token, postings)
  }
  postings.add(docId)
}

async function readKeywordRows(table: KeywordTable): Promise<KeywordIndexRow[]> {
  if (typeof table.toArray === 'function') return table.toArray()
  const rowCount = await table.countRows!()
  return rowCount > 0 ? table.query!().limit(rowCount).toArray() : []
}

async function buildKeywordIndex({
  table,
  tokenizer = defaultTokenize,
  tokenFilter = filterKeywordTokens,
  includeSourceMetadata = process.env.RAG_SOURCE_METADATA_RETRIEVAL_ENABLE === '1',
  bm25 = {},
  now = () => Date.now(),
}: {
  table: KeywordTable
  tokenizer?: (text: string) => string[]
  tokenFilter?: (tokens: Iterable<unknown> | null | undefined) => string[]
  includeSourceMetadata?: boolean
  bm25?: Bm25Options
  now?: () => number
}): Promise<KeywordIndex> {
  const idToRow = new Map<string, KeywordIndexRow>()
  const documents = new Map<string, KeywordDocument>()
  const docFrequency = new Map<string, number>()
  const invertedIndex = new Map<string, Set<string>>()
  let chunkCount = 0

  const rows = await readKeywordRows(table)
  for (const row of rows) {
    const id = row?.chunkid
    if (typeof id !== 'string' || id.length === 0) continue
    idToRow.set(id, slimRowForKeywordIndex(row) ?? row)
    const tokens = tokenFilter(tokenizer(buildKeywordDocumentText(row, { includeSourceMetadata })))
    if (tokens.length > 0) {
      const termFrequency = buildTermFrequency(tokens)
      documents.set(id, { id, length: tokens.length, termFrequency })
      for (const token of termFrequency.keys()) {
        docFrequency.set(token, (docFrequency.get(token) || 0) + 1)
        addToInvertedIndex(invertedIndex, token, id)
      }
      chunkCount += 1
    }
  }

  const totalLength = [...documents.values()].reduce((sum, doc) => sum + doc.length, 0)
  const avgDocLength = documents.size > 0 ? totalLength / documents.size : 0

  return {
    index: { type: 'bm25', inverted: true },
    idToRow,
    chunkCount,
    builtAtMs: now(),
    tokenizer,
    tokenFilter,
    bm25: {
      documents,
      docFrequency,
      invertedIndex,
      avgDocLength,
      k1: bm25.k1 ?? DEFAULT_BM25_K1,
      b: bm25.b ?? DEFAULT_BM25_B,
    },
  }
}

function collectCandidateDocIds(tokens: Iterable<string>, invertedIndex: Map<string, Set<string>> | null | undefined, documents: Map<string, KeywordDocument>): Iterable<string> {
  // Backward compat: indexes built before inverted postings lack the field entirely.
  if (!invertedIndex) {
    // Match the historical full scan: iterate document values (may throw if stubbed broken).
    const ids: string[] = []
    for (const doc of documents.values()) {
      if (doc?.id != null) ids.push(doc.id)
    }
    return ids
  }
  const ids = new Set<string>()
  for (const token of tokens) {
    const postings = invertedIndex.get(token)
    if (!postings) continue
    for (const id of postings) ids.add(id)
  }
  return ids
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
}: {
  query: string
  k?: number
  noteId?: string | null
  pathPrefix?: string | null
  maxPerNote?: number | null
  keywordIndex: KeywordIndex
  tokenizer?: (text: string) => string[]
  questionId?: string | null
  now?: () => number
}): Promise<{ candidates: RagCandidate[]; trace: Record<string, unknown> }> {
  const t0 = now()
  const tokenFilter = keywordIndex.tokenFilter || filterKeywordTokens
  // Dedup belongs on the query side only; document TF keeps multiplicity.
  const tokens = uniqueQueryTokens(tokenFilter(tokenizer(query || '')))
  const tTok = now()

  const staleIds: string[] = []
  const scored: Array<{ id: string; score: number; matchedTokenCount: number }> = []

  const bm25 = keywordIndex.bm25 || {}
  const documents = bm25.documents || new Map<string, KeywordDocument>()
  const docFrequency = bm25.docFrequency || new Map<string, number>()
  const invertedIndex = bm25.invertedIndex || null
  const docCount = documents.size
  if (tokens.length > 0 && docCount > 0) {
    for (const id of collectCandidateDocIds(tokens, invertedIndex, documents)) {
      const doc = documents.get(id)
      if (!doc) continue
      const { score, matchedTokenCount } = computeBm25Score({
        queryTokens: tokens,
        doc,
        docFrequency,
        docCount,
        avgDocLength: bm25.avgDocLength || 1,
        k1: bm25.k1 ?? DEFAULT_BM25_K1,
        b: bm25.b ?? DEFAULT_BM25_B,
      })
      if (score > 0) scored.push({ id: doc.id, score, matchedTokenCount })
    }
    scored.sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score
      if (right.matchedTokenCount !== left.matchedTokenCount) return right.matchedTokenCount - left.matchedTokenCount
      return left.id.localeCompare(right.id)
    })
  }
  const tSearch = now()

  const candidates: RagCandidate[] = []
  const noteCounts = new Map<string, number>()
  const normalizedPathPrefix = String(pathPrefix || '').trim()
  const perNoteLimit = Number.isInteger(maxPerNote) && maxPerNote! > 0 ? maxPerNote : null
  for (const entry of scored) {
    const { id, score, matchedTokenCount } = entry
    const row = keywordIndex.idToRow.get(id)
    if (!row) {
      staleIds.push(id)
      continue
    }
    const [document] = mapRagSearchResultItem(row as Parameters<typeof mapRagSearchResultItem>[0])
    const metadata = document.metadata as RagMetadata
    if (noteId && metadata.noteId !== noteId) continue
    if (normalizedPathPrefix) {
      const source = String(metadata.source || '')
      const sourceWithoutEvalPrefix = source.replace(/^\[ObBase Eval\]\s*/, '')
      if (!source.startsWith(normalizedPathPrefix) && !sourceWithoutEvalPrefix.startsWith(normalizedPathPrefix)) continue
    }
    const candidateNoteId = String(metadata.noteId || '')
    const noteCount = noteCounts.get(candidateNoteId) || 0
    if (perNoteLimit && noteCount >= perNoteLimit) continue
    noteCounts.set(candidateNoteId, noteCount + 1)
    candidates.push({
      rank: candidates.length + 1,
      distance: null,
      displaySimilarity: null,
      keywordScore: score,
      keywordMatchedTokenCount: matchedTokenCount,
      pageContent: typeof document.pageContent === 'string' ? document.pageContent : String(document.pageContent ?? ''),
      metadata: { ...metadata, headingPath: normalizeHeadingPath(metadata.headingPath) as string[] },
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
    timings: { tokenizeMs: tTok - t0, searchMs: tSearch - tTok, totalMs: tEnd - t0 },
    candidates: candidates.map((candidate) => ({
      rank: candidate.rank,
      noteId: candidate.metadata?.noteId,
      chunkId: candidate.metadata?.chunkId,
      headingPath: candidate.metadata?.headingPath,
      blockType: candidate.metadata?.blockType,
      distance: null,
      displaySimilarity: null,
      keywordScore: candidate.keywordScore,
      keywordMatchedTokenCount: candidate.keywordMatchedTokenCount,
      contentHash: candidate.metadata?.contentHash,
      preview: buildPreview(candidate.pageContent),
    })),
  }

  return { candidates, trace }
}

export {
  buildKeywordIndex,
  buildKeywordDocumentText,
  filterKeywordTokens,
  uniqueQueryTokens,
  slimRowForKeywordIndex,
  retrieveKeywordCandidates,
}
