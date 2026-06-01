const DEFAULT_WINDOW_N = 1
const DEFAULT_MAX_EXPANDED_TOKENS = 1200
const DEFAULT_OVERLAP_TOKENS = 60
const MIN_OVERLAP_CHARS = 24

function estimateTokens(text) {
  if (!text) return 0
  return Math.ceil(String(text).length / 4)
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
    perHit: [],
  }
}

function makePerHit({
  hit,
  neighborChunkIds = [],
  mergedTokenEstimate = null,
  truncated = false,
  expandFailed = false,
  error = null,
}) {
  const item = {
    chunkId: hit?.metadata?.chunkId ?? null,
    neighborChunkIds,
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
  const expansionTrace = makeTrace({ enabled: !disabled, windowN, maxExpandedTokens })

  if (disabled || list.length === 0) {
    return { candidates: list, expansionTrace }
  }
  if (typeof loadNoteChunks !== 'function') {
    throw new Error('expandCandidates requires loadNoteChunks(noteId)')
  }

  const noteCache = new Map()

  for (const hit of list) {
    const noteId = hit?.metadata?.noteId
    try {
      if (!noteId) {
        expansionTrace.perHit.push(makePerHit({ hit, expandFailed: true, error: 'missing noteId' }))
        continue
      }

      if (!noteCache.has(noteId)) {
        noteCache.set(noteId, normalizeRows(await loadNoteChunks(noteId)))
      }
      const rows = noteCache.get(noteId)
      if (!rows.length) {
        expansionTrace.perHit.push(makePerHit({ hit, expandFailed: true, error: 'no rows for note' }))
        continue
      }

      const rowsByIndex = new Map(rows.map((item) => [item.chunkIndex, item]))
      const hitRow = getCandidateHitRow(hit, rowsByIndex)
      if (!hitRow) {
        expansionTrace.perHit.push(makePerHit({ hit, expandFailed: false }))
        continue
      }

      const hitHeadingPath = normalizeHeadingPath(hit.metadata?.headingPath)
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

      const windowRows = [...left, hitRow, ...right]
      const bodies = dedupeOverlap(
        windowRows.map((item) => stripHeadingPrefix(item.text, item.headingPath)),
        { overlapTokens: options.overlapTokens ?? DEFAULT_OVERLAP_TOKENS },
      )
      const budgeted = applyTokenBudget(bodies, left.length, maxExpandedTokens)
      const heading = renderHeadingContext(hitHeadingPath)
      hit.pageContent = [heading, budgeted.body].filter(Boolean).join('\n\n')

      const keptRows = budgeted.keptIndexes.map((index) => windowRows[index])
      const neighborChunkIds = keptRows
        .filter((item) => item.chunkId !== hitRow.chunkId)
        .map((item) => item.chunkId)

      hit.metadata = {
        ...hit.metadata,
        expandedFrom: hit.metadata.chunkId,
        neighborChunkIds,
        expansionTruncated: budgeted.truncated,
      }

      expansionTrace.perHit.push(makePerHit({
        hit,
        neighborChunkIds,
        mergedTokenEstimate: budgeted.tokenEstimate,
        truncated: budgeted.truncated,
        expandFailed: false,
      }))
    } catch (error) {
      expansionTrace.perHit.push(makePerHit({
        hit,
        expandFailed: true,
        error: error?.message || String(error),
      }))
    }
  }

  return { candidates: list, expansionTrace }
}

module.exports = {
  DEFAULT_MAX_EXPANDED_TOKENS,
  DEFAULT_OVERLAP_TOKENS,
  DEFAULT_WINDOW_N,
  MIN_OVERLAP_CHARS,
  applyTokenBudget,
  dedupeOverlap,
  estimateTokens,
  expandCandidates,
  headingPathEqual,
  normalizeRows,
  renderHeadingContext,
  stripHeadingPrefix,
}
