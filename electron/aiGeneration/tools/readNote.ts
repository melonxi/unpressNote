import crypto from 'node:crypto'

import {
  dedupeOverlap,
  headingPathEqual,
  renderHeadingContext,
  stripHeadingPrefix,
} from '../../rag/retrieval/contextExpander'
import { budgetExceededResult } from './corpusAccessSession'
import { attachEvidenceState } from './assessmentEngine'
import type { EvidenceLedger } from './evidenceLedger'

export const DEFAULT_MAX_CHARS = 6000
export const DEFAULT_TOC_CHARS = 2000
const SOURCE_PREFIX = '[ObBase Eval] '

type RecordValue = Record<string, unknown>

export interface NormalizedNoteRow {
  noteId: string
  source: string
  chunkIndex: number
  chunkId: string
  headingPath: string[]
  blockType: string
  contentHash: string
  timestamp: number
  text: string
}

interface RenderedNoteRow extends NormalizedNoteRow {
  sectionId: string
  content: string
}

export interface NoteSection {
  sectionId: string
  headingPath: string[]
  headingLabel: string
  firstChunkIndex: number
  chunkCount: number
  charCount: number
  rows: RenderedNoteRow[]
}

export interface NoteReadModel {
  noteId: string
  noteTitle: string
  totalChunks: number
  totalChars: number
  renderedRows: RenderedNoteRow[]
  sections: NoteSection[]
  tocItems: Array<Omit<NoteSection, 'rows'>>
}

export interface ReadCursorState {
  startIndex: number
  charOffset: number
}

export interface ReadCursor {
  v: 1
  noteId: string
  mode: string
  sectionId?: string | null
  state?: ReadCursorState
  tocIndex?: number
  bodyState?: ReadCursorState
}

interface TocPage {
  items: Array<Omit<NoteSection, 'rows'>>
  usedChars: number
  hasMore: boolean
  nextIndex: number | null
}

interface RowEvidence {
  noteId: string
  source: string
  chunkId: string
  chunkIndex: number
  headingPath: string[]
  blockType: string
  contentHash: string
  sectionId: string
  excerptStart: number
  excerptEnd: number
  content: string
}

interface RowPage {
  evidence: RowEvidence[]
  usedChars: number
  hasMore: boolean
  nextState: ReadCursorState | null
}

interface ReadNoteArgs {
  noteId?: unknown
  sectionId?: unknown
  cursor?: unknown
}

interface ZodStringSchema {
  min(length: number): ZodStringSchema
  optional(): ZodStringSchema
}

interface ZodLike {
  object(shape: Record<string, unknown>): unknown
  string(): ZodStringSchema
}

interface ReadNoteRagVector {
  readNoteRows(noteId: string): Promise<unknown>
}

interface ReadNoteToolDefinition {
  description: string
  inputSchema: unknown
  execute(args: ReadNoteArgs): Promise<object>
}

type ToolFactory = (definition: ReadNoteToolDefinition) => ReadNoteToolDefinition

interface ReadNoteResult extends RecordValue {
  status: 'ok'
  noteId: string
  noteTitle: string
  totalChunks: number
  totalChars: number
  truncated: boolean
  evidence: unknown[]
  count: number
  hasMore: boolean
  instruction: string
  followUpsUsed: number
  maxFollowUps: number
  toc?: Array<Omit<NoteSection, 'rows'>>
  tocTruncated?: boolean
  nextCursor?: string
}

function asRecord(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as RecordValue
    : {}
}

export function normalizeRows(rows: unknown): NormalizedNoteRow[] {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => {
      const source = asRecord(row)
      const metadata = asRecord(source.metadata)
      const headingPath = source.headingPath ?? source.headingpath
      return {
      noteId: String(source.noteId ?? source.noteid ?? ''),
      source: String(source.source ?? ''),
      chunkIndex: Number(source.chunkIndex ?? source.chunkindex),
      chunkId: String(source.chunkId ?? source.chunkid ?? ''),
      headingPath: Array.isArray(headingPath)
        ? [...headingPath].map(String)
        : [],
      blockType: String(source.blockType ?? source.blocktype ?? ''),
      contentHash: String(source.contentHash ?? source.contenthash ?? ''),
      timestamp: Number(source.timestamp ?? metadata.timestamp),
      text: String(source.text ?? source.pageContent ?? ''),
    }
    })
    .filter((row) => row.noteId && Number.isFinite(row.chunkIndex) && row.chunkId && row.text)
    .sort((a, b) => a.chunkIndex - b.chunkIndex || a.chunkId.localeCompare(b.chunkId))
}

export function sectionIdFor({ headingPath, firstChunkIndex, occurrence }: {
  headingPath: string[]
  firstChunkIndex: number
  occurrence: number
}): string {
  const digest = crypto.createHash('sha1')
    .update(JSON.stringify([headingPath, firstChunkIndex, occurrence]))
    .digest('hex')
    .slice(0, 10)
  return `section-${firstChunkIndex}-${occurrence}-${digest}`
}

export function prepareModel(rawRows: unknown): NoteReadModel {
  const rows = normalizeRows(rawRows)
  const renderedRows: RenderedNoteRow[] = []
  const sections: NoteSection[] = []
  const occurrenceByPath = new Map<string, number>()

  for (let start = 0; start < rows.length;) {
    let end = start + 1
    while (end < rows.length && headingPathEqual(rows[start].headingPath, rows[end].headingPath)) end += 1
    const bodies = dedupeOverlap(rows.slice(start, end).map((row) => stripHeadingPrefix(row.text, row.headingPath)))
    const heading = renderHeadingContext(rows[start].headingPath)
    const pathKey = JSON.stringify(rows[start].headingPath)
    const occurrence = (occurrenceByPath.get(pathKey) || 0) + 1
    occurrenceByPath.set(pathKey, occurrence)
    const sectionId = sectionIdFor({
      headingPath: rows[start].headingPath,
      firstChunkIndex: rows[start].chunkIndex,
      occurrence,
    })
    const sectionRows = rows.slice(start, end).map((row, index) => ({
      ...row,
      sectionId,
      content: [index === 0 ? heading : '', bodies[index]].filter(Boolean).join('\n\n').trim(),
    }))
    renderedRows.push(...sectionRows)
    sections.push({
      sectionId,
      headingPath: [...rows[start].headingPath],
      headingLabel: rows[start].headingPath.filter(Boolean).join(' / ') || '(无标题)',
      firstChunkIndex: rows[start].chunkIndex,
      chunkCount: sectionRows.length,
      charCount: sectionRows.reduce((sum, row) => sum + row.content.length, 0),
      rows: sectionRows,
    })
    start = end
  }

  const noteTitle = String(rows[0]?.source || '').replace(SOURCE_PREFIX, '') || rows[0]?.noteId || 'Unknown Note'
  return {
    noteId: rows[0]?.noteId || '',
    noteTitle,
    totalChunks: rows.length,
    totalChars: renderedRows.reduce((sum, row) => sum + row.content.length, 0),
    renderedRows,
    sections,
    tocItems: sections.map(({ rows: _rows, ...item }) => item),
  }
}

export function paginateToc(items: Array<Omit<NoteSection, 'rows'>>, maxChars: number, startIndex = 0): TocPage {
  const result: Array<Omit<NoteSection, 'rows'>> = []
  let usedChars = 2
  let index = Math.max(0, Number(startIndex) || 0)
  while (index < items.length) {
    const itemChars = JSON.stringify(items[index]).length + (result.length ? 1 : 0)
    if (result.length && usedChars + itemChars > maxChars) break
    result.push(items[index])
    usedChars += itemChars
    index += 1
  }
  return {
    items: result,
    usedChars,
    hasMore: index < items.length,
    nextIndex: index < items.length ? index : null,
  }
}

export function paginateRows(rows: RenderedNoteRow[], { maxChars, startIndex = 0, charOffset = 0 }: {
  maxChars: number
  startIndex?: number
  charOffset?: number
}): RowPage {
  const evidence: RowEvidence[] = []
  const limit = Math.max(1, Number(maxChars) || DEFAULT_MAX_CHARS)
  let rowIndex = Math.max(0, Number(startIndex) || 0)
  let offset = Math.max(0, Number(charOffset) || 0)
  let usedChars = 0
  while (rowIndex < rows.length && usedChars < limit) {
    const content = String(rows[rowIndex].content || '')
    if (offset >= content.length) {
      rowIndex += 1
      offset = 0
      continue
    }
    const excerpt = content.slice(offset, offset + limit - usedChars)
    evidence.push({
      noteId: rows[rowIndex].noteId,
      source: rows[rowIndex].source,
      chunkId: rows[rowIndex].chunkId,
      chunkIndex: rows[rowIndex].chunkIndex,
      headingPath: rows[rowIndex].headingPath,
      blockType: rows[rowIndex].blockType,
      contentHash: rows[rowIndex].contentHash,
      sectionId: rows[rowIndex].sectionId,
      excerptStart: offset,
      excerptEnd: offset + excerpt.length,
      content: excerpt,
    })
    usedChars += excerpt.length
    offset += excerpt.length
    if (offset >= content.length) {
      rowIndex += 1
      offset = 0
    }
  }
  return {
    evidence,
    usedChars,
    hasMore: rowIndex < rows.length,
    nextState: rowIndex < rows.length ? { startIndex: rowIndex, charOffset: offset } : null,
  }
}

export function encodeCursor(value: ReadCursor): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

export function decodeCursor(value: unknown): ReadCursor | null {
  try {
    const decoded: unknown = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'))
    const cursor = asRecord(decoded)
    if (cursor.v !== 1 || !cursor.noteId || !cursor.mode) throw new Error('bad cursor')
    const state = asRecord(cursor.state)
    return {
      v: 1,
      noteId: String(cursor.noteId),
      mode: String(cursor.mode),
      ...(cursor.sectionId ? { sectionId: String(cursor.sectionId) } : {}),
      ...(Number.isFinite(Number(state.startIndex)) && Number.isFinite(Number(state.charOffset))
        ? { state: { startIndex: Number(state.startIndex), charOffset: Number(state.charOffset) } }
        : {}),
      ...(Number.isFinite(Number(cursor.tocIndex)) ? { tocIndex: Number(cursor.tocIndex) } : {}),
    }
  } catch (_) {
    return null
  }
}

function evidenceItem(item: RowEvidence, model: NoteReadModel) {
  return {
    noteId: item.noteId,
    chunkId: item.chunkId,
    chunkIndex: item.chunkIndex,
    headingPath: item.headingPath,
    headingLabel: item.headingPath.filter(Boolean).join(' / '),
    blockType: item.blockType,
    contentHash: item.contentHash,
    sectionId: item.sectionId,
    noteTitle: model.noteTitle,
    preview: item.content.replace(/\s+/g, ' ').trim().slice(0, 120),
    content: item.content,
  }
}

function invalidCursorResult() {
  return {
    status: 'invalid_cursor',
    count: 0,
    evidence: [],
    instruction: 'sectionId 或 cursor 无效，不能猜测读取位置。请重新从 readNote 的目录或上一页 nextCursor 开始。',
  }
}

export function buildReadNoteTool({
  tool,
  z,
  ragVector,
  session,
  maxChars = DEFAULT_MAX_CHARS,
  tocMaxChars = DEFAULT_TOC_CHARS,
  keywordToolAvailable = false,
  toolName = 'readNote',
  toolDescription = 'Read an authorized note at full resolution. Start without sectionId/cursor to receive a table of contents and the first page; use sectionId or the opaque nextCursor to continue.',
}: {
  tool: ToolFactory
  z: ZodLike
  ragVector: ReadNoteRagVector
  session: EvidenceLedger
  maxChars?: number
  tocMaxChars?: number
  keywordToolAvailable?: boolean
  toolName?: string
  toolDescription?: string
}): ReadNoteToolDefinition {
  if (typeof tool !== 'function' || !z || !ragVector || typeof ragVector.readNoteRows !== 'function') {
    throw new Error('buildReadNoteTool requires tool, zod, session and ragVector.readNoteRows()')
  }
  const inputSchema = z.object({
    noteId: z.string().min(1),
    sectionId: z.string().min(1).optional(),
    cursor: z.string().min(1).optional(),
  })

  return tool({
    description: toolDescription,
    inputSchema,
    async execute(args) {
      const access = session.consumeAccess()
      if (!access.ok) return budgetExceededResult(session)
      const noteId = String(args?.noteId || '')
      if (!session.isAuthorized(noteId)) {
        const sourceTools = keywordToolAvailable ? 'searchNotes/keywordSearchNotes' : 'searchNotes'
        return {
          status: 'forbidden_note_id',
          count: 0,
          evidence: [],
          instruction: `只能读取本次请求中 ${sourceTools} 返回过的 noteId，或当前 noteIdHint。`,
        }
      }

      const rawRows = await ragVector.readNoteRows(noteId)
      const model = prepareModel(rawRows)
      if (!model.renderedRows.length) {
        return { status: 'not_found', noteId, count: 0, evidence: [], instruction: '没有找到这篇笔记的索引内容。' }
      }

      const requestedSectionId = typeof args?.sectionId === 'string' ? args.sectionId : null
      let cursor = args?.cursor ? decodeCursor(args.cursor) : null
      if (args?.cursor && (!cursor || cursor.noteId !== noteId)) return invalidCursorResult()
      if (cursor && requestedSectionId && cursor.sectionId !== requestedSectionId) return invalidCursorResult()

      let toc: TocPage | null = null
      let page: RowPage
      let nextState: ReadCursorState | { mode: 'global'; state: ReadCursorState } | null = null
      let sectionId = requestedSectionId || cursor?.sectionId || null
      if (sectionId) {
        const section = model.sections.find((item) => item.sectionId === sectionId)
        if (!section) return invalidCursorResult()
        page = paginateRows(section.rows, {
          maxChars,
          ...(cursor?.state || { startIndex: 0, charOffset: 0 }),
        })
        nextState = page.nextState
      } else if (cursor?.mode === 'global') {
        page = paginateRows(model.renderedRows, { maxChars, ...(cursor.state || { startIndex: 0, charOffset: 0 }) })
        nextState = page.nextState
      } else {
        toc = paginateToc(model.tocItems, Math.min(tocMaxChars, Math.floor(maxChars / 3)), 0)
        page = paginateRows(model.renderedRows, {
          maxChars: Math.max(1, maxChars - toc.usedChars),
          startIndex: 0,
          charOffset: 0,
        })
        nextState = page.nextState ? { mode: 'global', state: page.nextState } : null
      }

      const question = session.question || `读取笔记 ${noteId}`
      session.setQuestion?.(question, { overwrite: false })
      const attempt = session.beginAttempt({
        toolName,
        strategy: 'context',
        query: question,
        filters: { noteId, sectionId, cursor: Boolean(args?.cursor) },
      })
      const evidence = session.mapEvidence(page.evidence.map((item) => evidenceItem(item, model)), {
        sourceTool: toolName,
        attemptId: attempt.attemptId,
      })
      const result: ReadNoteResult = {
        status: 'ok',
        noteId,
        noteTitle: model.noteTitle,
        totalChunks: model.totalChunks,
        totalChars: model.totalChars,
        truncated: Boolean(nextState),
        evidence,
        count: evidence.length,
        hasMore: Boolean(nextState),
        instruction: `只基于 ${toolName} 返回的 evidence 回答；引用必须使用有效 citationId 的 [N] 格式。`,
        followUpsUsed: session.followUpsUsed,
        maxFollowUps: session.maxFollowUps,
      }
      if (toc) {
        result.toc = toc.items
        result.tocTruncated = toc.hasMore
      }
      if (nextState) {
        const cursorState = 'mode' in nextState ? nextState.state : nextState
        const cursorMode = 'mode' in nextState
          ? nextState.mode
          : sectionId
            ? 'section'
            : 'global'
        result.nextCursor = encodeCursor({
          v: 1,
          noteId,
          mode: cursorMode,
          ...(sectionId ? { sectionId } : {}),
          state: cursorState,
        })
      }
      return attachEvidenceState(result, {
        session,
        question,
        toolName,
        strategy: 'context',
        attempt,
        total: model.totalChunks,
        truncated: Boolean(nextState),
      })
    },
  })
}
