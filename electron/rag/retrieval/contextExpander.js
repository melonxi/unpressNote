const { estimateTokens: estimateTokensShared } = require('../tokenEstimate')

const DEFAULT_WINDOW_N = 1
const DEFAULT_MAX_EXPANDED_TOKENS = 1200
const DEFAULT_OVERLAP_TOKENS = 60
const DEFAULT_NOTE_LOCAL_MAX_ROWS = 2
const DEFAULT_NOTE_LOCAL_MIN_SCORE = 4
const DEFAULT_NOTE_LOCAL_MIN_MATCHES = 2
const MIN_OVERLAP_CHARS = 24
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

function estimateTokens(text) {
  return estimateTokensShared(text, { profile: 'generation' })
}

function normalizeSearchText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, '"')
    .replace(/[，。！？；：、（）【】《》]/g, ' ')
    .replace(/[^\p{L}\p{N}_./#-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokenizeSearchText(value) {
  const normalized = normalizeSearchText(value)
  if (!normalized) return []

  const tokens = new Set()
  const words = normalized.match(/[\p{L}\p{N}_./#-]+/gu) || []
  for (const word of words) {
    if (word.length >= 2 && !NOTE_LOCAL_STOP_TOKENS.has(word)) tokens.add(word)
    if (/[\u4e00-\u9fff]/.test(word)) {
      for (let size = 2; size <= 4; size += 1) {
        for (let index = 0; index <= word.length - size; index += 1) {
          const token = word.slice(index, index + size)
          if (NOTE_LOCAL_STOP_TOKENS.has(token)) continue
          if ([...token].some((char) => NOTE_LOCAL_GENERIC_CJK_CHARS.has(char))) continue
          tokens.add(token)
        }
      }
    }
  }
  return [...tokens]
}

function headingPrefix(level) {
  return '#'.repeat(Math.max(1, Math.min(Number(level) || 1, 6)))
}

function normalizeHeadingPath(value) {
  if (value == null) return []
  if (Array.isArray(value)) return value.map(String)
  if (typeof value === 'string') return [value]
  if (typeof value[Symbol.iterator] !== 'function') return []
  return Array.from(value).map(String)
}

function renderHeadingContext(headingPath) {
  return normalizeHeadingPath(headingPath)
    .map((heading, index) => (heading ? `${headingPrefix(index + 1)} ${heading}` : null))
    .filter(Boolean)
    .join('\n')
}

function stripHeadingPrefix(text, headingPath) {
  const value = String(text || '')
  const prefix = renderHeadingContext(headingPath)
  if (!prefix) return value.trim()
  const fullPrefix = `${prefix}\n\n`
  if (value.startsWith(fullPrefix)) return value.slice(fullPrefix.length).trim()
  return value.trim()
}

function headingPathEqual(a, b) {
  const aa = normalizeHeadingPath(a)
  const bb = normalizeHeadingPath(b)
  if (aa.length !== bb.length) return false
  return aa.every((value, index) => value === bb[index])
}

function headingPathStartsWith(value, prefix) {
  const path = normalizeHeadingPath(value)
  const root = normalizeHeadingPath(prefix)
  if (!root.length) return false
  if (path.length < root.length) return false
  return root.every((part, index) => path[index] === part)
}

function parentHeadingPath(headingPath) {
  const path = normalizeHeadingPath(headingPath)
  if (path.length <= 1) return path
  return path.slice(0, -1)
}

function longestSuffixPrefixOverlap(left, right, maxOverlapChars) {
  const a = String(left || '')
  const b = String(right || '')
  const max = Math.min(a.length, b.length, maxOverlapChars)
  for (let len = max; len >= MIN_OVERLAP_CHARS; len -= 1) {
    if (a.slice(a.length - len) === b.slice(0, len)) return len
  }
  return 0
}

function dedupeOverlap(bodies, { overlapTokens = DEFAULT_OVERLAP_TOKENS } = {}) {
  const maxOverlapChars = Math.max(MIN_OVERLAP_CHARS, overlapTokens * 4)
  const out = []
  for (const body of bodies) {
    const current = String(body || '')
    if (out.length === 0) {
      out.push(current)
      continue
    }
    const prev = out[out.length - 1]
    const overlap = longestSuffixPrefixOverlap(prev, current, maxOverlapChars)
    out.push(overlap > 0 ? current.slice(overlap) : current)
  }
  return out
}

function applyTokenBudget(bodies, hitIndex, maxExpandedTokens) {
  const maxTokens = Math.max(1, Number(maxExpandedTokens) || DEFAULT_MAX_EXPANDED_TOKENS)
  const kept = new Set([hitIndex])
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

  const keptIndexes = [...kept].sort((a, b) => a - b)
  return {
    body: keptIndexes.map((index) => bodies[index]).filter(Boolean).join('\n\n'),
    keptIndexes,
    tokenEstimate: estimateTokens(keptIndexes.map((index) => bodies[index]).join('\n\n')),
    truncated: truncated || keptIndexes.length < bodies.length,
  }
}

function makeTrace({ enabled, windowN, maxExpandedTokens }) {
  return {
    enabled,
    windowN,
    maxExpandedTokens,
    expansionMode: 'section',
    perHit: [],
  }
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
}) {
  const item = {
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

function normalizeRows(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => ({
      noteId: row.noteId ?? row.noteid ?? '',
      chunkIndex: Number(row.chunkIndex ?? row.chunkindex),
      chunkId: String(row.chunkId ?? row.chunkid ?? ''),
      headingPath: normalizeHeadingPath(row.headingPath ?? row.headingpath),
      text: String(row.text ?? row.pageContent ?? ''),
    }))
    .filter((row) => Number.isFinite(row.chunkIndex) && row.chunkId && row.text)
    .sort((a, b) => a.chunkIndex - b.chunkIndex)
}

function getCandidateHitRow(hit, rowsByIndex) {
  const idx = Number(hit?.metadata?.chunkIndex)
  if (!Number.isFinite(idx)) return null
  return rowsByIndex.get(idx) || null
}

function selectWindowRows({ rowsByIndex, hitRow, hitHeadingPath, windowN }) {
  const left = []
  for (let j = hitRow.chunkIndex - 1; j >= hitRow.chunkIndex - windowN; j -= 1) {
    const neighbor = rowsByIndex.get(j)
    if (!neighbor || !headingPathEqual(neighbor.headingPath, hitHeadingPath)) break
    left.unshift(neighbor)
  }

  const right = []
  for (let j = hitRow.chunkIndex + 1; j <= hitRow.chunkIndex + windowN; j += 1) {
    const neighbor = rowsByIndex.get(j)
    if (!neighbor || !headingPathEqual(neighbor.headingPath, hitHeadingPath)) break
    right.push(neighbor)
  }

  return {
    expansionMode: 'window',
    windowRows: [...left, hitRow, ...right],
    hitIndex: left.length,
  }
}

function selectSectionRows({ rows, rowsByIndex, hitRow, hitHeadingPath, windowN }) {
  const rootPath = parentHeadingPath(hitHeadingPath)
  const sectionRows = rows.filter((item) => headingPathStartsWith(item.headingPath, rootPath))
  const sectionHitIndex = sectionRows.findIndex((item) => item.chunkId === hitRow.chunkId)

  if (sectionHitIndex >= 0) {
    return {
      expansionMode: 'section',
      windowRows: sectionRows,
      hitIndex: sectionHitIndex,
    }
  }

  return selectWindowRows({ rowsByIndex, hitRow, hitHeadingPath, windowN })
}

function renderWindowBodies(windowRows, hitHeadingPath) {
  const sameHeading = windowRows.every((item) => headingPathEqual(item.headingPath, hitHeadingPath))
  const bodies = sameHeading
    ? windowRows.map((item) => stripHeadingPrefix(item.text, item.headingPath))
    : windowRows.map((item) => String(item.text || '').trim())
  return {
    bodies,
    heading: sameHeading ? renderHeadingContext(hitHeadingPath) : '',
  }
}

function scoreNoteLocalRow(row, queryTokens) {
  if (!row || !queryTokens.length) return { score: 0, matchedCount: 0 }
  const heading = renderHeadingContext(row.headingPath)
  const headingText = normalizeSearchText(heading)
  const bodyText = normalizeSearchText(row.text)
  let score = 0
  const matched = new Set()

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
}) {
  const queryTokens = tokenizeSearchText(Array.isArray(query) ? query.join(' ') : query)
  const limit = Math.max(0, Number(maxRows) || 0)
  const scoreThreshold = Math.max(1, Number(minScore) || DEFAULT_NOTE_LOCAL_MIN_SCORE)
  const matchThreshold = Math.max(1, Number(minMatches) || DEFAULT_NOTE_LOCAL_MIN_MATCHES)
  if (!queryTokens.length || limit === 0) return []

  const selectedChunkIds = new Set(selectedRows.map((item) => item.chunkId))
  return rows
    .filter((item) => !selectedChunkIds.has(item.chunkId))
    .map((item) => {
      const { score, matchedCount } = scoreNoteLocalRow(item, queryTokens)
      return { row: item, score, matchedCount }
    })
    .filter((item) => item.score >= scoreThreshold && item.matchedCount >= matchThreshold)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return a.row.chunkIndex - b.row.chunkIndex
    })
    .slice(0, limit)
    .map((item) => item.row)
    .sort((a, b) => a.chunkIndex - b.chunkIndex)
}

function appendNoteLocalBodies({
  baseBody,
  noteLocalRows,
  maxExpandedTokens,
  currentTokenEstimate,
}) {
  const appended = []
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
}) {
  const list = Array.isArray(candidates) ? candidates : []
  const windowN = Math.max(0, Number(options.windowN ?? DEFAULT_WINDOW_N) || 0)
  const maxExpandedTokens = Math.max(1, Number(options.maxExpandedTokens ?? DEFAULT_MAX_EXPANDED_TOKENS) || DEFAULT_MAX_EXPANDED_TOKENS)
  const disabled = options.expandContext === false || env?.RAG_CONTEXT_EXPANSION_DISABLE === '1'
  const noteLocalEnabled = options.noteLocalExpansion === true || env?.RAG_NOTE_LOCAL_EXPANSION_ENABLE === '1'
  const noteLocalMaxRows = Math.max(0, Number(options.noteLocalMaxRows ?? env?.RAG_NOTE_LOCAL_MAX_ROWS ?? DEFAULT_NOTE_LOCAL_MAX_ROWS) || 0)
  const noteLocalMinScore = Math.max(1, Number(options.noteLocalMinScore ?? env?.RAG_NOTE_LOCAL_MIN_SCORE ?? DEFAULT_NOTE_LOCAL_MIN_SCORE) || DEFAULT_NOTE_LOCAL_MIN_SCORE)
  const noteLocalMinMatches = Math.max(1, Number(options.noteLocalMinMatches ?? env?.RAG_NOTE_LOCAL_MIN_MATCHES ?? DEFAULT_NOTE_LOCAL_MIN_MATCHES) || DEFAULT_NOTE_LOCAL_MIN_MATCHES)
  const expansionTrace = makeTrace({ enabled: !disabled, windowN, maxExpandedTokens })

  if (disabled || list.length === 0) {
    return { candidates: list, expansionTrace }
  }
  if (typeof loadNoteChunks !== 'function') {
    throw new Error('expandCandidates requires loadNoteChunks(noteId)')
  }

  const noteCache = new Map()
  const output = []

  for (const hit of list) {
    const noteId = hit?.metadata?.noteId
    try {
      if (!noteId) {
        expansionTrace.perHit.push(makePerHit({ hit, expandFailed: true, error: 'missing noteId' }))
        output.push(hit)
        continue
      }

      if (!noteCache.has(noteId)) {
        noteCache.set(noteId, normalizeRows(await loadNoteChunks(noteId)))
      }
      const rows = noteCache.get(noteId)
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
      const { expansionMode, windowRows, hitIndex } = selectSectionRows({
        rows,
        rowsByIndex,
        hitRow,
        hitHeadingPath,
        windowN,
      })
      const rendered = renderWindowBodies(windowRows, hitHeadingPath)
      const bodies = dedupeOverlap(
        rendered.bodies,
        { overlapTokens: options.overlapTokens ?? DEFAULT_OVERLAP_TOKENS },
      )
      const budgeted = applyTokenBudget(bodies, hitIndex, maxExpandedTokens)
      const heading = rendered.heading

      const keptRows = budgeted.keptIndexes.map((index) => windowRows[index])
      const noteLocalRows = noteLocalEnabled
        ? selectNoteLocalRows({
          rows,
          selectedRows: keptRows,
          query: options.query,
          maxRows: noteLocalMaxRows,
          minScore: noteLocalMinScore,
          minMatches: noteLocalMinMatches,
        })
        : []
      const noteLocal = appendNoteLocalBodies({
        baseBody: budgeted.body,
        noteLocalRows,
        maxExpandedTokens,
        currentTokenEstimate: budgeted.tokenEstimate,
      })

      const neighborChunkIds = keptRows
        .filter((item) => item.chunkId !== hitRow.chunkId)
        .map((item) => item.chunkId)
      const noteLocalChunkIds = noteLocal.appendedRows.map((item) => item.chunkId)
      const truncated = budgeted.truncated || noteLocal.truncated

      // Return a new candidate object; never mutate upstream stage snapshots.
      const expanded = {
        ...hit,
        pageContent: [heading, noteLocal.body].filter(Boolean).join('\n\n'),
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
        error: error?.message || String(error),
      }))
      output.push(hit)
    }
  }

  return { candidates: output, expansionTrace }
}

module.exports = {
  DEFAULT_MAX_EXPANDED_TOKENS,
  DEFAULT_NOTE_LOCAL_MAX_ROWS,
  DEFAULT_OVERLAP_TOKENS,
  DEFAULT_WINDOW_N,
  MIN_OVERLAP_CHARS,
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
