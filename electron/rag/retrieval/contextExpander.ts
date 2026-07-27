import { estimateTokens as estimateTokensShared } from '../tokenEstimate'
import type { RagCandidate } from './types'
import { decodeHeadingPathFromStorage } from '../headingPathStorage'

export const DEFAULT_WINDOW_N = 1
export const DEFAULT_MAX_EXPANDED_TOKENS = 1200
export const DEFAULT_OVERLAP_TOKENS = 60
export const DEFAULT_NOTE_LOCAL_MAX_ROWS = 2
export const DEFAULT_NOTE_LOCAL_MIN_SCORE = 4
export const DEFAULT_NOTE_LOCAL_MIN_MATCHES = 2
export const MIN_OVERLAP_CHARS = 24

const NOTE_LOCAL_STOP_TOKENS = new Set([
  '一个', '一下', '不会', '为什么', '为啥', '主要', '到底', '哪些', '哪个', '什么',
  '他们', '你们', '这个', '那个', '这些', '那些', '怎么', '怎样', '如何', '是否',
  '时候', '需要', '可以', '应该', '还是', '是不是', '有没有', '有什么', '多少',
  'the', 'and', 'for', 'how', 'what', 'why', 'when', 'where', 'which', 'with',
])
const NOTE_LOCAL_GENERIC_CJK_CHARS = new Set([
  '一', '个', '了', '么', '什', '哪', '些', '这', '那', '的', '是', '有', '没',
  '会', '不', '要', '需', '该', '能', '吗', '呢', '啊', '吧',
])

interface NoteChunkRow {
  noteId?: unknown
  noteid?: unknown
  chunkIndex?: unknown
  chunkindex?: unknown
  chunkId?: unknown
  chunkid?: unknown
  headingPath?: unknown
  headingpath?: unknown
  text?: unknown
  pageContent?: unknown
  [field: string]: unknown
}

interface NormalizedRow {
  noteId: string
  chunkIndex: number
  chunkId: string
  headingPath: string[]
  text: string
}

interface ContextExpansionOptions {
  windowN?: unknown
  maxExpandedTokens?: unknown
  overlapTokens?: unknown
  expandContext?: unknown
  noteLocalExpansion?: unknown
  noteLocalMaxRows?: unknown
  noteLocalMinScore?: unknown
  noteLocalMinMatches?: unknown
  query?: unknown
}

interface ExpansionTraceItem {
  chunkId: unknown
  expansionMode: string
  neighborChunkIds: string[]
  noteLocalChunkIds: string[]
  mergedTokenEstimate: number | null
  truncated: boolean
  expandFailed: boolean
  error?: string
}

export interface ContextExpansionTrace {
  enabled: boolean
  windowN: number
  maxExpandedTokens: number
  expansionMode: 'section'
  perHit: ExpansionTraceItem[]
}

function estimateTokens(text: unknown): number {
  return estimateTokensShared(text, { profile: 'generation' })
}

function normalizeSearchText(value: unknown): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, '"')
    .replace(/[，。！？；：、（）【】《》]/g, ' ')
    .replace(/[^\p{L}\p{N}_./#-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokenizeSearchText(value: unknown): string[] {
  const normalized = normalizeSearchText(value)
  if (!normalized) return []
  const tokens = new Set<string>()
  const words = normalized.match(/[\p{L}\p{N}_./#-]+/gu) || []
  for (const word of words) {
    if (word.length >= 2 && !NOTE_LOCAL_STOP_TOKENS.has(word)) tokens.add(word)
    if (/[\u4e00-\u9fff]/.test(word)) {
      for (let size = 2; size <= 4; size += 1) {
        for (let index = 0; index <= word.length - size; index += 1) {
          const token = word.slice(index, index + size)
          if (NOTE_LOCAL_STOP_TOKENS.has(token)) continue
          if ([...token].some((character) => NOTE_LOCAL_GENERIC_CJK_CHARS.has(character))) continue
          tokens.add(token)
        }
      }
    }
  }
  return [...tokens]
}

function headingPrefix(level: unknown): string {
  return '#'.repeat(Math.max(1, Math.min(Number(level) || 1, 6)))
}

function normalizeHeadingPath(value: unknown): string[] {
  if (value == null) return []
  if (Array.isArray(value)) return decodeHeadingPathFromStorage(value).map(String)
  if (typeof value === 'string') return decodeHeadingPathFromStorage([value]).map(String)
  if (typeof (value as Iterable<unknown>)[Symbol.iterator] !== 'function') return []
  return decodeHeadingPathFromStorage(Array.from(value as Iterable<unknown>)).map(String)
}

function renderHeadingContext(headingPath: unknown): string {
  return normalizeHeadingPath(headingPath)
    .map((heading, index) => (heading ? `${headingPrefix(index + 1)} ${heading}` : null))
    .filter((heading): heading is string => Boolean(heading))
    .join('\n')
}

function stripHeadingPrefix(text: unknown, headingPath: unknown): string {
  const value = String(text || '')
  const prefix = renderHeadingContext(headingPath)
  if (!prefix) return value.trim()
  const fullPrefix = `${prefix}\n\n`
  if (value.startsWith(fullPrefix)) return value.slice(fullPrefix.length).trim()
  return value.trim()
}

function headingPathEqual(left: unknown, right: unknown): boolean {
  const a = normalizeHeadingPath(left)
  const b = normalizeHeadingPath(right)
  if (a.length !== b.length) return false
  return a.every((value, index) => value === b[index])
}

function headingPathStartsWith(value: unknown, prefix: unknown): boolean {
  const path = normalizeHeadingPath(value)
  const root = normalizeHeadingPath(prefix)
  if (!root.length || path.length < root.length) return false
  return root.every((part, index) => path[index] === part)
}

function parentHeadingPath(headingPath: unknown): string[] {
  const path = normalizeHeadingPath(headingPath)
  return path.length <= 1 ? path : path.slice(0, -1)
}

function longestSuffixPrefixOverlap(left: unknown, right: unknown, maxOverlapChars: number): number {
  const a = String(left || '')
  const b = String(right || '')
  const max = Math.min(a.length, b.length, maxOverlapChars)
  for (let length = max; length >= MIN_OVERLAP_CHARS; length -= 1) {
    if (a.slice(a.length - length) === b.slice(0, length)) return length
  }
  return 0
}

function dedupeOverlap(bodies: Iterable<unknown>, { overlapTokens = DEFAULT_OVERLAP_TOKENS }: { overlapTokens?: unknown } = {}): string[] {
  const maxOverlapChars = Math.max(MIN_OVERLAP_CHARS, Number(overlapTokens) * 4)
  const output: string[] = []
  for (const body of bodies) {
    const current = String(body || '')
    if (output.length === 0) {
      output.push(current)
      continue
    }
    const previous = output[output.length - 1]
    const overlap = longestSuffixPrefixOverlap(previous, current, maxOverlapChars)
    output.push(overlap > 0 ? current.slice(overlap) : current)
  }
  return output
}

function applyTokenBudget(bodies: string[], hitIndex: number, maxExpandedTokens: unknown): { body: string; keptIndexes: number[]; tokenEstimate: number; truncated: boolean } {
  const maxTokens = Math.max(1, Number(maxExpandedTokens) || DEFAULT_MAX_EXPANDED_TOKENS)
  const kept = new Set<number>([hitIndex])
  let total = estimateTokens(bodies[hitIndex])
  let truncated = bodies.length > 1 && total > maxTokens

  if (total <= maxTokens) {
    let leftBlocked = false
    let rightBlocked = false
    for (let distance = 1; distance < bodies.length; distance += 1) {
      const left = hitIndex - distance
      const right = hitIndex + distance
      if (!leftBlocked && left >= 0) {
        const tokens = estimateTokens(bodies[left])
        if (total + tokens <= maxTokens) {
          kept.add(left)
          total += tokens
        } else {
          truncated = true
          leftBlocked = true
        }
      } else if (left < 0) {
        leftBlocked = true
      }
      if (!rightBlocked && right < bodies.length) {
        const tokens = estimateTokens(bodies[right])
        if (total + tokens <= maxTokens) {
          kept.add(right)
          total += tokens
        } else {
          truncated = true
          rightBlocked = true
        }
      } else if (right >= bodies.length) {
        rightBlocked = true
      }
      if (leftBlocked && rightBlocked) break
    }
  }

  const keptIndexes = [...kept].sort((left, right) => left - right)
  return {
    body: keptIndexes.map((index) => bodies[index]).filter(Boolean).join('\n\n'),
    keptIndexes,
    tokenEstimate: estimateTokens(keptIndexes.map((index) => bodies[index]).join('\n\n')),
    truncated: truncated || keptIndexes.length < bodies.length,
  }
}

function makeTrace({ enabled, windowN, maxExpandedTokens }: { enabled: boolean; windowN: number; maxExpandedTokens: number }): ContextExpansionTrace {
  return { enabled, windowN, maxExpandedTokens, expansionMode: 'section', perHit: [] }
}

function makePerHit({
  hit,
  expansionMode = 'section',
  neighborChunkIds = [],
  noteLocalChunkIds = [],
  mergedTokenEstimate = null,
  truncated = false,
  expandFailed = false,
  error = null,
}: {
  hit: RagCandidate | null | undefined
  expansionMode?: string
  neighborChunkIds?: string[]
  noteLocalChunkIds?: string[]
  mergedTokenEstimate?: number | null
  truncated?: boolean
  expandFailed?: boolean
  error?: string | null
}): ExpansionTraceItem {
  const item: ExpansionTraceItem = {
    chunkId: hit?.metadata?.chunkId ?? null,
    expansionMode,
    neighborChunkIds,
    noteLocalChunkIds,
    mergedTokenEstimate,
    truncated,
    expandFailed,
  }
  if (error) item.error = error
  return item
}

function normalizeRows(rows: unknown): NormalizedRow[] {
  return (Array.isArray(rows) ? rows : [])
    .map((raw) => {
      const row = raw as NoteChunkRow
      return {
        noteId: String(row.noteId ?? row.noteid ?? ''),
        chunkIndex: Number(row.chunkIndex ?? row.chunkindex),
        chunkId: String(row.chunkId ?? row.chunkid ?? ''),
        headingPath: normalizeHeadingPath(row.headingPath ?? row.headingpath),
        text: String(row.text ?? row.pageContent ?? ''),
      }
    })
    .filter((row) => Number.isFinite(row.chunkIndex) && row.chunkId && row.text)
    .sort((left, right) => left.chunkIndex - right.chunkIndex)
}

function getCandidateHitRow(hit: RagCandidate | null | undefined, rowsByIndex: Map<number, NormalizedRow>): NormalizedRow | null {
  const index = Number(hit?.metadata?.chunkIndex)
  if (!Number.isFinite(index)) return null
  return rowsByIndex.get(index) || null
}

function selectWindowRows({ rowsByIndex, hitRow, hitHeadingPath, windowN }: { rowsByIndex: Map<number, NormalizedRow>; hitRow: NormalizedRow; hitHeadingPath: unknown; windowN: number }) {
  const left: NormalizedRow[] = []
  for (let index = hitRow.chunkIndex - 1; index >= hitRow.chunkIndex - windowN; index -= 1) {
    const neighbor = rowsByIndex.get(index)
    if (!neighbor || !headingPathEqual(neighbor.headingPath, hitHeadingPath)) break
    left.unshift(neighbor)
  }
  const right: NormalizedRow[] = []
  for (let index = hitRow.chunkIndex + 1; index <= hitRow.chunkIndex + windowN; index += 1) {
    const neighbor = rowsByIndex.get(index)
    if (!neighbor || !headingPathEqual(neighbor.headingPath, hitHeadingPath)) break
    right.push(neighbor)
  }
  return { expansionMode: 'window', windowRows: [...left, hitRow, ...right], hitIndex: left.length }
}

function selectSectionRows({ rows, rowsByIndex, hitRow, hitHeadingPath, windowN }: { rows: NormalizedRow[]; rowsByIndex: Map<number, NormalizedRow>; hitRow: NormalizedRow; hitHeadingPath: unknown; windowN: number }) {
  const rootPath = parentHeadingPath(hitHeadingPath)
  const sectionRows = rows.filter((item) => headingPathStartsWith(item.headingPath, rootPath))
  const sectionHitIndex = sectionRows.findIndex((item) => item.chunkId === hitRow.chunkId)
  if (sectionHitIndex >= 0) return { expansionMode: 'section', windowRows: sectionRows, hitIndex: sectionHitIndex }
  return selectWindowRows({ rowsByIndex, hitRow, hitHeadingPath, windowN })
}

function renderWindowBodies(windowRows: NormalizedRow[], hitHeadingPath: unknown): { bodies: string[]; heading: string } {
  const sameHeading = windowRows.every((item) => headingPathEqual(item.headingPath, hitHeadingPath))
  const bodies = sameHeading
    ? windowRows.map((item) => stripHeadingPrefix(item.text, item.headingPath))
    : windowRows.map((item) => String(item.text || '').trim())
  return { bodies, heading: sameHeading ? renderHeadingContext(hitHeadingPath) : '' }
}

function scoreNoteLocalRow(row: NormalizedRow | null | undefined, queryTokens: string[]): { score: number; matchedCount: number } {
  if (!row || !queryTokens.length) return { score: 0, matchedCount: 0 }
  const headingText = normalizeSearchText(renderHeadingContext(row.headingPath))
  const bodyText = normalizeSearchText(row.text)
  let score = 0
  const matched = new Set<string>()
  for (const token of queryTokens) {
    if (!token) continue
    let tokenScore = 0
    if (headingText.includes(token)) tokenScore += token.length >= 3 ? 3 : 2
    if (bodyText.includes(token)) tokenScore += 2
    if (tokenScore > 0) {
      score += tokenScore
      matched.add(token)
    }
  }
  return { score, matchedCount: matched.size }
}

function selectNoteLocalRows({
  rows,
  selectedRows,
  query,
  maxRows = DEFAULT_NOTE_LOCAL_MAX_ROWS,
  minScore = DEFAULT_NOTE_LOCAL_MIN_SCORE,
  minMatches = DEFAULT_NOTE_LOCAL_MIN_MATCHES,
}: {
  rows: NormalizedRow[]
  selectedRows: NormalizedRow[]
  query: unknown
  maxRows?: unknown
  minScore?: unknown
  minMatches?: unknown
}): NormalizedRow[] {
  const queryTokens = tokenizeSearchText(Array.isArray(query) ? query.join(' ') : query)
  const limit = Math.max(0, Number(maxRows) || 0)
  const scoreThreshold = Math.max(1, Number(minScore) || DEFAULT_NOTE_LOCAL_MIN_SCORE)
  const matchThreshold = Math.max(1, Number(minMatches) || DEFAULT_NOTE_LOCAL_MIN_MATCHES)
  if (!queryTokens.length || limit === 0) return []

  const selectedChunkIds = new Set(selectedRows.map((item) => item.chunkId))
  return rows
    .filter((item) => !selectedChunkIds.has(item.chunkId))
    .map((item) => ({ row: item, ...scoreNoteLocalRow(item, queryTokens) }))
    .filter((item) => item.score >= scoreThreshold && item.matchedCount >= matchThreshold)
    .sort((left, right) => right.score !== left.score ? right.score - left.score : left.row.chunkIndex - right.row.chunkIndex)
    .slice(0, limit)
    .map((item) => item.row)
    .sort((left, right) => left.chunkIndex - right.chunkIndex)
}

function appendNoteLocalBodies({ baseBody, noteLocalRows, maxExpandedTokens, currentTokenEstimate }: { baseBody: string; noteLocalRows: NormalizedRow[]; maxExpandedTokens: number; currentTokenEstimate: number | null }): { body: string; appendedRows: NormalizedRow[]; tokenEstimate: number; truncated: boolean } {
  const appended: Array<{ row: NormalizedRow; body: string }> = []
  let tokenEstimate = Number(currentTokenEstimate) || estimateTokens(baseBody)
  let truncated = false
  for (const row of noteLocalRows) {
    const body = String(row.text || '').trim()
    if (!body) continue
    const rowTokens = estimateTokens(body)
    if (tokenEstimate + rowTokens > maxExpandedTokens) {
      truncated = true
      continue
    }
    appended.push({ row, body })
    tokenEstimate += rowTokens
  }
  return {
    body: [baseBody, ...appended.map((item) => item.body)].filter(Boolean).join('\n\n'),
    appendedRows: appended.map((item) => item.row),
    tokenEstimate,
    truncated,
  }
}

async function expandCandidates({
  candidates,
  loadNoteChunks,
  options = {},
  env = process.env,
}: {
  candidates: unknown
  loadNoteChunks?: ((noteId: unknown) => Promise<unknown>) | null
  options?: ContextExpansionOptions
  env?: Record<string, string | undefined> | null
}): Promise<{ candidates: RagCandidate[]; expansionTrace: ContextExpansionTrace }> {
  const list = Array.isArray(candidates) ? candidates as RagCandidate[] : []
  const windowN = Math.max(0, Number(options.windowN ?? DEFAULT_WINDOW_N) || 0)
  const maxExpandedTokens = Math.max(1, Number(options.maxExpandedTokens ?? DEFAULT_MAX_EXPANDED_TOKENS) || DEFAULT_MAX_EXPANDED_TOKENS)
  const disabled = options.expandContext === false || env?.RAG_CONTEXT_EXPANSION_DISABLE === '1'
  const noteLocalEnabled = options.noteLocalExpansion === true || env?.RAG_NOTE_LOCAL_EXPANSION_ENABLE === '1'
  const noteLocalMaxRows = Math.max(0, Number(options.noteLocalMaxRows ?? env?.RAG_NOTE_LOCAL_MAX_ROWS ?? DEFAULT_NOTE_LOCAL_MAX_ROWS) || 0)
  const noteLocalMinScore = Math.max(1, Number(options.noteLocalMinScore ?? env?.RAG_NOTE_LOCAL_MIN_SCORE ?? DEFAULT_NOTE_LOCAL_MIN_SCORE) || DEFAULT_NOTE_LOCAL_MIN_SCORE)
  const noteLocalMinMatches = Math.max(1, Number(options.noteLocalMinMatches ?? env?.RAG_NOTE_LOCAL_MIN_MATCHES ?? DEFAULT_NOTE_LOCAL_MIN_MATCHES) || DEFAULT_NOTE_LOCAL_MIN_MATCHES)
  const expansionTrace = makeTrace({ enabled: !disabled, windowN, maxExpandedTokens })

  if (disabled || list.length === 0) return { candidates: list, expansionTrace }
  if (typeof loadNoteChunks !== 'function') throw new Error('expandCandidates requires loadNoteChunks(noteId)')

  const noteCache = new Map<unknown, NormalizedRow[]>()
  const output: RagCandidate[] = []
  for (const hit of list) {
    const noteId = hit?.metadata?.noteId
    try {
      if (!noteId) {
        expansionTrace.perHit.push(makePerHit({ hit, expandFailed: true, error: 'missing noteId' }))
        output.push(hit)
        continue
      }
      if (!noteCache.has(noteId)) noteCache.set(noteId, normalizeRows(await loadNoteChunks(noteId)))
      const rows = noteCache.get(noteId) || []
      if (!rows.length) {
        expansionTrace.perHit.push(makePerHit({ hit, expandFailed: true, error: 'no rows for note' }))
        output.push(hit)
        continue
      }

      const rowsByIndex = new Map(rows.map((item) => [item.chunkIndex, item]))
      const hitRow = getCandidateHitRow(hit, rowsByIndex)
      if (!hitRow) {
        expansionTrace.perHit.push(makePerHit({ hit, expandFailed: false }))
        output.push(hit)
        continue
      }

      const hitHeadingPath = normalizeHeadingPath(hit.metadata?.headingPath)
      const { expansionMode, windowRows, hitIndex } = selectSectionRows({ rows, rowsByIndex, hitRow, hitHeadingPath, windowN })
      const rendered = renderWindowBodies(windowRows, hitHeadingPath)
      const bodies = dedupeOverlap(rendered.bodies, { overlapTokens: options.overlapTokens ?? DEFAULT_OVERLAP_TOKENS })
      const budgeted = applyTokenBudget(bodies, hitIndex, maxExpandedTokens)
      const keptRows = budgeted.keptIndexes.map((index) => windowRows[index])
      const noteLocalRows = noteLocalEnabled
        ? selectNoteLocalRows({ rows, selectedRows: keptRows, query: options.query, maxRows: noteLocalMaxRows, minScore: noteLocalMinScore, minMatches: noteLocalMinMatches })
        : []
      const noteLocal = appendNoteLocalBodies({
        baseBody: budgeted.body,
        noteLocalRows,
        maxExpandedTokens,
        currentTokenEstimate: budgeted.tokenEstimate,
      })
      const neighborChunkIds = keptRows.filter((item) => item.chunkId !== hitRow.chunkId).map((item) => item.chunkId)
      const noteLocalChunkIds = noteLocal.appendedRows.map((item) => item.chunkId)
      const truncated = budgeted.truncated || noteLocal.truncated
      const expanded: RagCandidate = {
        ...hit,
        pageContent: [rendered.heading, noteLocal.body].filter(Boolean).join('\n\n'),
        metadata: {
          ...(hit.metadata || {}),
          expandedFrom: hit.metadata?.chunkId,
          expansionMode,
          neighborChunkIds,
          noteLocalExpansion: noteLocalEnabled,
          noteLocalChunkIds,
          expansionTruncated: truncated,
        },
      }
      output.push(expanded)
      expansionTrace.perHit.push(makePerHit({
        hit: expanded,
        expansionMode,
        neighborChunkIds,
        noteLocalChunkIds,
        mergedTokenEstimate: noteLocal.tokenEstimate,
        truncated,
        expandFailed: false,
      }))
    } catch (error) {
      expansionTrace.perHit.push(makePerHit({
        hit,
        expandFailed: true,
        error: error instanceof Error ? error.message : String(error),
      }))
      output.push(hit)
    }
  }
  return { candidates: output, expansionTrace }
}

export {
  applyTokenBudget,
  dedupeOverlap,
  estimateTokens,
  expandCandidates,
  headingPathEqual,
  headingPathStartsWith,
  normalizeRows,
  normalizeSearchText,
  parentHeadingPath,
  renderHeadingContext,
  selectNoteLocalRows,
  stripHeadingPrefix,
  tokenizeSearchText,
}
