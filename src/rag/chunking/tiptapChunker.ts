import {
  estimateTokens as estimateTokensShared,
  maxScanCharsForTokenBudget,
  type TokenEstimateInput,
} from './tokenEstimate'
import {
  CONTENT_HASH_HEX_LENGTH,
  LEGACY_CONTENT_HASH_HEX_LENGTH,
  isCurrentContentHash,
  isLegacyContentHash,
  stableContentHash as stableContentHashShared,
} from './contentHash'

export interface TipTapLikeNode {
  type?: string
  text?: string
  content?: TipTapLikeNode[]
  attrs?: Record<string, unknown>
}

export type ChunkBlockType = 'paragraph' | 'list' | 'code' | 'blockquote' | 'table'

interface ChunkUnit {
  blockType: ChunkBlockType
  text: string
  headingPath: string[]
}

export interface RagChunkMetadata {
  noteId: string
  chunkId: string
  chunkIndex: number
  headingPath: string[]
  blockType: ChunkBlockType
  tokenEstimate: number
  contentHash: string
  source: string
  timestamp?: number
}

export interface RagChunk {
  chunkId: string
  chunkIndex: number
  pageContent: string
  metadata: RagChunkMetadata
}

export interface ChunkTipTapOptions {
  noteId?: string
  maxTokens?: number
  overlapTokens?: number
  source?: string
  timestamp?: number
}

const DEFAULT_OPTIONS: Required<Pick<ChunkTipTapOptions, 'maxTokens' | 'overlapTokens' | 'source'>> = {
  maxTokens: 500,
  overlapTokens: 60,
  source: 'note',
}

const ATOMIC_BLOCK_TYPES = new Set<ChunkBlockType>(['table'])

const SPLIT_SEPARATORS = [
  '\n\n', '\n', '。', '！', '？', '. ', '! ', '? ', '；', '; ', '，', ', ', ' ',
]

function isNode(value: unknown): value is TipTapLikeNode {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function childNodes(node: unknown): TipTapLikeNode[] {
  return isNode(node) && Array.isArray(node.content) ? node.content : []
}

export function estimateTokens(text: unknown, options: TokenEstimateInput = { profile: 'embedding' }): number {
  return estimateTokensShared(text, options)
}

export function stableContentHash(text: unknown): string {
  return stableContentHashShared(text)
}

export {
  CONTENT_HASH_HEX_LENGTH,
  LEGACY_CONTENT_HASH_HEX_LENGTH,
  isCurrentContentHash,
  isLegacyContentHash,
}

export function extractPlainText(node: unknown): string {
  if (!node) return ''
  if (Array.isArray(node)) return node.map(extractPlainText).filter(Boolean).join(' ')
  if (!isNode(node)) return ''
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'hardBreak') return '\n'

  return childNodes(node)
    .map(extractPlainText)
    .filter(Boolean)
    .join(' ')
    .replace(/ *\n */g, '\n')
    .trim()
}

export function normalizeWhitespace(text: unknown): string {
  return String(text ?? '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function headingPrefix(level: unknown): string {
  return '#'.repeat(Math.max(1, Math.min(Number(level) || 1, 6)))
}

function setHeadingAtLevel(headingPath: string[], level: number, text: string): void {
  const targetIndex = level - 1
  if (headingPath.length > targetIndex) headingPath.length = targetIndex
  while (headingPath.length < targetIndex) headingPath.push('')
  headingPath.push(text)
}

function findTokenBudgetEnd(text: string, cursor: number, maxTokens: number, hardCap: number): number {
  let low = cursor + 1
  let high = Math.min(text.length, hardCap)
  let best = Math.min(text.length, cursor + 1)
  while (low <= high) {
    const middle = (low + high) >> 1
    if (estimateTokens(text.slice(cursor, middle)) <= maxTokens) {
      best = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return best
}

function findOverlapSuffixStart(segment: string, overlapTokens: number): number {
  if (!segment || overlapTokens <= 0) return segment.length
  if (estimateTokens(segment) <= overlapTokens) return 0

  let low = 0
  let high = segment.length
  let best = segment.length
  while (low <= high) {
    const middle = (low + high) >> 1
    if (estimateTokens(segment.slice(middle)) <= overlapTokens) {
      best = middle
      high = middle - 1
    } else {
      low = middle + 1
    }
  }
  return best
}

function splitTextWithOverlap(text: string, maxTokens: number, overlapTokens: number): string[] {
  if (estimateTokens(text) <= maxTokens) return [text]

  const maxScanChars = maxScanCharsForTokenBudget(maxTokens, { profile: 'embedding' })
  const segments: string[] = []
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
    for (const separator of SPLIT_SEPARATORS) {
      const index = window.lastIndexOf(separator)
      if (index >= minBreakOffset) {
        breakAt = index + separator.length
        break
      }
    }
    if (breakAt < 0) breakAt = window.length

    const segment = text.slice(cursor, cursor + breakAt)
    segments.push(segment)
    cursor += Math.max(1, findOverlapSuffixStart(segment, overlapTokens))
  }

  return segments.map((segment) => segment.trim()).filter(Boolean)
}

function splitCodeTextWithOverlap(text: string, maxTokens: number, overlapTokens: number): string[] {
  const inner = text.replace(/^```\n?/, '').replace(/\n?```$/, '')
  return splitTextWithOverlap(inner, maxTokens, overlapTokens)
    .map((segment) => `\`\`\`\n${segment}\n\`\`\``)
}

function splitOversizedUnits(units: readonly ChunkUnit[], maxTokens: number, overlapTokens: number): ChunkUnit[] {
  const result: ChunkUnit[] = []
  for (const unit of units) {
    if (ATOMIC_BLOCK_TYPES.has(unit.blockType) || estimateTokens(unit.text) <= maxTokens) {
      result.push(unit)
      continue
    }

    const segments = unit.blockType === 'code'
      ? splitCodeTextWithOverlap(unit.text, maxTokens, overlapTokens)
      : splitTextWithOverlap(unit.text, maxTokens, overlapTokens)
    result.push(...(segments.length ? segments.map((text) => ({ ...unit, text })) : [unit]))
  }
  return result
}

export function renderList(node: unknown, ordered = false): string {
  return childNodes(node)
    .map((item, index) => {
      const text = normalizeWhitespace(extractPlainText(item))
      if (!text) return ''
      return ordered ? `${index + 1}. ${text}` : `- ${text}`
    })
    .filter(Boolean)
    .join('\n')
}

export function renderTable(node: unknown): string {
  return childNodes(node)
    .map((row) => childNodes(row)
      .map((cell) => normalizeWhitespace(extractPlainText(cell)))
      .filter(Boolean)
      .join(' | '))
    .filter(Boolean)
    .join('\n')
}

function collectUnits(node: unknown, state: { headingPath: string[] }, units: ChunkUnit[]): void {
  if (!node) return
  if (Array.isArray(node)) {
    for (const child of node) collectUnits(child, state, units)
    return
  }
  if (!isNode(node)) return

  switch (node.type) {
    case 'doc':
      collectUnits(node.content, state, units)
      return
    case 'heading': {
      const level = Math.max(1, Math.min(Number(node.attrs?.level) || 1, 6))
      const text = normalizeWhitespace(extractPlainText(node))
      if (text) setHeadingAtLevel(state.headingPath, level, text)
      return
    }
    case 'paragraph': {
      const text = normalizeWhitespace(extractPlainText(node))
      if (text) units.push({ blockType: 'paragraph', text, headingPath: [...state.headingPath] })
      return
    }
    case 'bulletList':
    case 'orderedList': {
      const text = normalizeWhitespace(renderList(node, node.type === 'orderedList'))
      if (text) units.push({ blockType: 'list', text, headingPath: [...state.headingPath] })
      return
    }
    case 'codeBlock': {
      const text = extractPlainText(node).trim()
      if (text) units.push({
        blockType: 'code',
        text: `\`\`\`\n${text}\n\`\`\``,
        headingPath: [...state.headingPath],
      })
      return
    }
    case 'blockquote': {
      const text = normalizeWhitespace(extractPlainText(node))
      if (text) units.push({ blockType: 'blockquote', text: `> ${text}`, headingPath: [...state.headingPath] })
      return
    }
    case 'table': {
      const text = normalizeWhitespace(renderTable(node))
      if (text) units.push({ blockType: 'table', text, headingPath: [...state.headingPath] })
      return
    }
    default:
      collectUnits(node.content, state, units)
  }
}

function renderHeadingContext(headingPath: readonly string[]): string {
  return headingPath
    .map((heading, index) => (heading ? `${headingPrefix(index + 1)} ${heading}` : null))
    .filter((heading): heading is string => Boolean(heading))
    .join('\n')
}

function renderChunkContent(headingPath: readonly string[], unitTexts: readonly string[]): string {
  const headingContext = renderHeadingContext(headingPath)
  const body = unitTexts.join('\n\n').trim()
  return headingContext ? `${headingContext}\n\n${body}` : body
}

function createChunk({
  noteId,
  chunkIndex,
  headingPath,
  blockType,
  text,
  source,
  timestamp,
}: {
  noteId: string
  chunkIndex: number
  headingPath: string[]
  blockType: ChunkBlockType
  text: string
  source: string
  timestamp?: number
}): RagChunk {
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

export function chunkTipTapDocument(document: unknown, options: ChunkTipTapOptions = {}): RagChunk[] {
  const {
    noteId = '',
    maxTokens = DEFAULT_OPTIONS.maxTokens,
    overlapTokens = DEFAULT_OPTIONS.overlapTokens,
    source = DEFAULT_OPTIONS.source,
    timestamp,
  } = options
  if (!noteId) throw new Error('chunkTipTapDocument requires noteId')

  const collected: ChunkUnit[] = []
  collectUnits(document, { headingPath: [] }, collected)
  if (!collected.length) return []

  const units = splitOversizedUnits(collected, maxTokens, overlapTokens)
  const chunks: RagChunk[] = []
  let currentHeadingPath: string[] = []
  let currentBlockType: ChunkBlockType = 'paragraph'
  let currentUnitTexts: string[] = []

  const flush = (): void => {
    if (!currentUnitTexts.length) return
    chunks.push(createChunk({
      noteId,
      chunkIndex: chunks.length,
      headingPath: currentHeadingPath,
      blockType: currentBlockType,
      text: renderChunkContent(currentHeadingPath, currentUnitTexts),
      source,
      timestamp,
    }))
    currentUnitTexts = []
    currentBlockType = 'paragraph'
  }

  for (const unit of units) {
    const sameHeading = JSON.stringify(currentHeadingPath) === JSON.stringify(unit.headingPath)
    const projectedTexts = sameHeading ? [...currentUnitTexts, unit.text] : [unit.text]
    const projectedText = renderChunkContent(unit.headingPath, projectedTexts)
    const shouldFlush = currentUnitTexts.length > 0
      && (!sameHeading || estimateTokens(projectedText) > maxTokens)
    if (shouldFlush) flush()

    if (currentUnitTexts.length === 0) {
      currentHeadingPath = [...unit.headingPath]
      currentBlockType = unit.blockType
    }
    currentUnitTexts.push(unit.text)
  }

  flush()
  return chunks
}
