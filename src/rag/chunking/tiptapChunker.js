import {
  estimateTokens as estimateTokensShared,
  maxScanCharsForTokenBudget,
} from './tokenEstimate.js'
import {
  CONTENT_HASH_HEX_LENGTH,
  LEGACY_CONTENT_HASH_HEX_LENGTH,
  isCurrentContentHash,
  isLegacyContentHash,
  stableContentHash as stableContentHashShared,
} from './contentHash.js'

const DEFAULT_OPTIONS = {
  maxTokens: 500,
  overlapTokens: 60,
  source: 'note',
}

const ATOMIC_BLOCK_TYPES = new Set(['table'])

const SPLIT_SEPARATORS = [
  '\n\n',
  '\n',
  '。',
  '！',
  '？',
  '. ',
  '! ',
  '? ',
  '；',
  '; ',
  '，',
  ', ',
  ' ',
]

export function estimateTokens(text, options = { profile: 'embedding' }) {
  return estimateTokensShared(text, options)
}

export function stableContentHash(text) {
  return stableContentHashShared(text)
}

export {
  CONTENT_HASH_HEX_LENGTH,
  LEGACY_CONTENT_HASH_HEX_LENGTH,
  isCurrentContentHash,
  isLegacyContentHash,
}

export function extractPlainText(node) {
  if (!node) {
    return ''
  }

  if (Array.isArray(node)) {
    return node.map(extractPlainText).filter(Boolean).join(' ')
  }

  if (node.type === 'text') {
    return node.text || ''
  }

  if (node.type === 'hardBreak') {
    return '\n'
  }

  if (Array.isArray(node.content)) {
    return node.content
      .map(extractPlainText)
      .filter(Boolean)
      .join(' ')
      .replace(/ *\n */g, '\n')
      .trim()
  }

  return ''
}

export function normalizeWhitespace(text) {
  return String(text || '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function headingPrefix(level) {
  return '#'.repeat(Math.max(1, Math.min(Number(level) || 1, 6)))
}

function setHeadingAtLevel(headingPath, level, text) {
  const targetIndex = level - 1

  if (headingPath.length > targetIndex) {
    headingPath.length = targetIndex
  }
  while (headingPath.length < targetIndex) {
    headingPath.push('')
  }
  headingPath.push(text)
}

/**
 * Largest end index in [cursor+1, hardCap] such that estimateTokens(slice) <= maxTokens.
 */
function findTokenBudgetEnd(text, cursor, maxTokens, hardCap) {
  let lo = cursor + 1
  let hi = Math.min(text.length, hardCap)
  let best = Math.min(text.length, cursor + 1)
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (estimateTokens(text.slice(cursor, mid)) <= maxTokens) {
      best = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return best
}

/**
 * Smallest start index in segment such that estimateTokens(segment.slice(start)) <= overlapTokens.
 * Yields the longest suffix still within the overlap token budget (works for CJK and ASCII).
 */
function findOverlapSuffixStart(segment, overlapTokens) {
  if (!segment || overlapTokens <= 0) return segment.length
  if (estimateTokens(segment) <= overlapTokens) return 0
  let lo = 0
  let hi = segment.length
  let best = segment.length
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (estimateTokens(segment.slice(mid)) <= overlapTokens) {
      best = mid
      hi = mid - 1
    } else {
      lo = mid + 1
    }
  }
  return best
}

function splitTextWithOverlap(text, maxTokens, overlapTokens) {
  if (estimateTokens(text) <= maxTokens) {
    return [text]
  }

  // Scan upper bound assumes lightest density (ASCII); actual cut uses estimateTokens.
  const maxScanChars = maxScanCharsForTokenBudget(maxTokens, { profile: 'embedding' })

  const segments = []
  let cursor = 0

  while (cursor < text.length) {
    if (estimateTokens(text.slice(cursor)) <= maxTokens) {
      segments.push(text.slice(cursor))
      break
    }

    const hardCap = Math.min(text.length, cursor + maxScanChars)
    let end = findTokenBudgetEnd(text, cursor, maxTokens, hardCap)
    if (end <= cursor) end = Math.min(text.length, cursor + 1)

    const window = text.slice(cursor, end)
    const minBreakOffset = Math.max(1, Math.floor(window.length / 2))
    let breakAt = -1
    for (const sep of SPLIT_SEPARATORS) {
      const idx = window.lastIndexOf(sep)
      if (idx >= minBreakOffset) {
        breakAt = idx + sep.length
        break
      }
    }
    if (breakAt < 0) breakAt = window.length

    segments.push(text.slice(cursor, cursor + breakAt))

    // Overlap: keep a suffix of this segment whose token estimate ≤ overlapTokens.
    const segment = text.slice(cursor, cursor + breakAt)
    const overlapStart = findOverlapSuffixStart(segment, overlapTokens)
    const advance = Math.max(1, overlapStart)
    cursor += advance
  }

  return segments.map(s => s.trim()).filter(Boolean)
}

function splitCodeTextWithOverlap(text, maxTokens, overlapTokens) {
  const inner = String(text || '')
    .replace(/^```\n?/, '')
    .replace(/\n?```$/, '')
  const segments = splitTextWithOverlap(inner, maxTokens, overlapTokens)
  return segments.map(segment => `\`\`\`\n${segment}\n\`\`\``)
}

function splitOversizedUnits(units, maxTokens, overlapTokens) {
  const result = []
  for (const unit of units) {
    if (ATOMIC_BLOCK_TYPES.has(unit.blockType)) {
      result.push(unit)
      continue
    }
    if (estimateTokens(unit.text) <= maxTokens) {
      result.push(unit)
      continue
    }

    const segments = unit.blockType === 'code'
      ? splitCodeTextWithOverlap(unit.text, maxTokens, overlapTokens)
      : splitTextWithOverlap(unit.text, maxTokens, overlapTokens)
    if (!segments.length) {
      result.push(unit)
      continue
    }
    for (const segment of segments) {
      result.push({ ...unit, text: segment })
    }
  }
  return result
}

export function renderList(node, ordered = false) {
  const items = Array.isArray(node.content) ? node.content : []
  return items
    .map((item, index) => {
      const text = normalizeWhitespace(extractPlainText(item))
      if (!text) {
        return ''
      }

      return ordered ? `${index + 1}. ${text}` : `- ${text}`
    })
    .filter(Boolean)
    .join('\n')
}

export function renderTable(node) {
  const rows = Array.isArray(node.content) ? node.content : []
  return rows
    .map(row => {
      const cells = Array.isArray(row.content) ? row.content : []
      return cells
        .map(cell => normalizeWhitespace(extractPlainText(cell)))
        .filter(Boolean)
        .join(' | ')
    })
    .filter(Boolean)
    .join('\n')
}

function collectUnits(node, state, units) {
  if (!node) {
    return
  }

  if (Array.isArray(node)) {
    for (const child of node) {
      collectUnits(child, state, units)
    }
    return
  }

  switch (node.type) {
    case 'doc':
      collectUnits(node.content, state, units)
      return
    case 'heading': {
      const level = Math.max(1, Math.min(Number(node.attrs?.level) || 1, 6))
      const text = normalizeWhitespace(extractPlainText(node))
      if (!text) {
        return
      }

      setHeadingAtLevel(state.headingPath, level, text)
      return
    }
    case 'paragraph': {
      const text = normalizeWhitespace(extractPlainText(node))
      if (text) {
        units.push({ blockType: 'paragraph', text, headingPath: [...state.headingPath] })
      }
      return
    }
    case 'bulletList': {
      const text = normalizeWhitespace(renderList(node, false))
      if (text) {
        units.push({ blockType: 'list', text, headingPath: [...state.headingPath] })
      }
      return
    }
    case 'orderedList': {
      const text = normalizeWhitespace(renderList(node, true))
      if (text) {
        units.push({ blockType: 'list', text, headingPath: [...state.headingPath] })
      }
      return
    }
    case 'codeBlock': {
      const text = extractPlainText(node).trim()
      if (text) {
        units.push({
          blockType: 'code',
          text: `\`\`\`\n${text}\n\`\`\``,
          headingPath: [...state.headingPath],
        })
      }
      return
    }
    case 'blockquote': {
      const text = normalizeWhitespace(extractPlainText(node))
      if (text) {
        units.push({
          blockType: 'blockquote',
          text: `> ${text}`,
          headingPath: [...state.headingPath],
        })
      }
      return
    }
    case 'table': {
      const text = normalizeWhitespace(renderTable(node))
      if (text) {
        units.push({ blockType: 'table', text, headingPath: [...state.headingPath] })
      }
      return
    }
    default:
      if (Array.isArray(node.content)) {
        collectUnits(node.content, state, units)
      }
  }
}

function renderHeadingContext(headingPath) {
  return headingPath
    .map((heading, index) => (heading ? `${headingPrefix(index + 1)} ${heading}` : null))
    .filter(Boolean)
    .join('\n')
}

function renderChunkContent(headingPath, unitTexts) {
  const headingContext = renderHeadingContext(headingPath)
  const body = unitTexts.join('\n\n').trim()
  return headingContext ? `${headingContext}\n\n${body}` : body
}

function createChunk({ noteId, chunkIndex, headingPath, blockType, text, source, timestamp }) {
  const pageContent = text.trim()
  const contentHash = stableContentHash(pageContent)
  const chunkId = `${noteId}:${String(chunkIndex).padStart(4, '0')}:${contentHash}`

  return {
    chunkId,
    chunkIndex,
    pageContent,
    metadata: {
      noteId,
      chunkId,
      chunkIndex,
      headingPath,
      blockType,
      tokenEstimate: estimateTokens(pageContent),
      contentHash,
      source,
      timestamp,
    },
  }
}

export function chunkTipTapDocument(document, options = {}) {
  const { noteId, maxTokens, overlapTokens, source, timestamp } = { ...DEFAULT_OPTIONS, ...options }

  if (!noteId) {
    throw new Error('chunkTipTapDocument requires noteId')
  }

  const collected = []
  collectUnits(document, { headingPath: [] }, collected)

  if (!collected.length) {
    return []
  }

  const units = splitOversizedUnits(collected, maxTokens, overlapTokens)

  const chunks = []
  let currentHeadingPath = []
  let currentBlockType = ''
  let currentUnitTexts = []

  function flush() {
    if (!currentUnitTexts.length) {
      return
    }

    const text = renderChunkContent(currentHeadingPath, currentUnitTexts)
    chunks.push(
      createChunk({
        noteId,
        chunkIndex: chunks.length,
        headingPath: currentHeadingPath,
        blockType: currentBlockType || 'paragraph',
        text,
        source,
        timestamp,
      }),
    )

    currentUnitTexts = []
    currentBlockType = ''
  }

  for (const unit of units) {
    const sameHeading = JSON.stringify(currentHeadingPath) === JSON.stringify(unit.headingPath)
    const projectedTexts = sameHeading ? [...currentUnitTexts, unit.text] : [unit.text]
    const projectedText = renderChunkContent(unit.headingPath, projectedTexts)

    const shouldFlushForHeading = currentUnitTexts.length > 0 && !sameHeading
    const shouldFlushForSize =
      currentUnitTexts.length > 0 && estimateTokens(projectedText) > maxTokens

    if (shouldFlushForHeading || shouldFlushForSize) {
      flush()
    }

    if (currentUnitTexts.length === 0) {
      currentHeadingPath = [...unit.headingPath]
      currentBlockType = unit.blockType
    }

    currentUnitTexts.push(unit.text)
  }

  flush()

  return chunks
}
