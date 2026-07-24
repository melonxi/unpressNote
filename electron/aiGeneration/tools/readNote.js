const crypto = require('node:crypto')

const {
  dedupeOverlap,
  headingPathEqual,
  renderHeadingContext,
  stripHeadingPrefix,
} = require('../../rag/retrieval/contextExpander')
const { budgetExceededResult } = require('./corpusAccessSession')
const { attachEvidenceState } = require('./assessmentEngine')

const DEFAULT_MAX_CHARS = 6000
const DEFAULT_TOC_CHARS = 2000
const SOURCE_PREFIX = '[ObBase Eval] '

function normalizeRows(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => ({
      noteId: String(row?.noteId ?? row?.noteid ?? ''),
      source: String(row?.source ?? ''),
      chunkIndex: Number(row?.chunkIndex ?? row?.chunkindex),
      chunkId: String(row?.chunkId ?? row?.chunkid ?? ''),
      headingPath: Array.isArray(row?.headingPath ?? row?.headingpath)
        ? [...(row.headingPath ?? row.headingpath)].map(String)
        : [],
      blockType: String(row?.blockType ?? row?.blocktype ?? ''),
      contentHash: String(row?.contentHash ?? row?.contenthash ?? ''),
      timestamp: Number(row?.timestamp ?? row?.metadata?.timestamp),
      text: String(row?.text ?? row?.pageContent ?? ''),
    }))
    .filter((row) => row.noteId && Number.isFinite(row.chunkIndex) && row.chunkId && row.text)
    .sort((a, b) => a.chunkIndex - b.chunkIndex || a.chunkId.localeCompare(b.chunkId))
}

function sectionIdFor({ headingPath, firstChunkIndex, occurrence }) {
  const digest = crypto.createHash('sha1')
    .update(JSON.stringify([headingPath, firstChunkIndex, occurrence]))
    .digest('hex')
    .slice(0, 10)
  return `section-${firstChunkIndex}-${occurrence}-${digest}`
}

function prepareModel(rawRows) {
  const rows = normalizeRows(rawRows)
  const renderedRows = []
  const sections = []
  const occurrenceByPath = new Map()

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

function paginateToc(items, maxChars, startIndex = 0) {
  const result = []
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

function paginateRows(rows, { maxChars, startIndex = 0, charOffset = 0 } = {}) {
  const evidence = []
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

function encodeCursor(value) {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

function decodeCursor(value) {
  try {
    const decoded = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'))
    if (!decoded || decoded.v !== 1 || !decoded.noteId || !decoded.mode) throw new Error('bad cursor')
    return decoded
  } catch (_) {
    return null
  }
}

function evidenceItem(item, model) {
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

function buildReadNoteTool({
  tool,
  z,
  ragVector,
  session,
  maxChars = DEFAULT_MAX_CHARS,
  tocMaxChars = DEFAULT_TOC_CHARS,
  keywordToolAvailable = false,
  toolName = 'readNote',
  toolDescription = 'Read an authorized note at full resolution. Start without sectionId/cursor to receive a table of contents and the first page; use sectionId or the opaque nextCursor to continue.',
}) {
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

      let cursor = args?.cursor ? decodeCursor(args.cursor) : null
      if (args?.cursor && (!cursor || cursor.noteId !== noteId)) return invalidCursorResult()
      if (cursor && args?.sectionId && cursor.sectionId !== args.sectionId) return invalidCursorResult()

      let toc = null
      let page
      let nextState = null
      let sectionId = args?.sectionId || cursor?.sectionId || null
      if (sectionId) {
        const section = model.sections.find((item) => item.sectionId === sectionId)
        if (!section) return invalidCursorResult()
        page = paginateRows(section.rows, {
          maxChars,
          ...(cursor?.state || { startIndex: 0, charOffset: 0 }),
        })
        nextState = page.nextState
      } else if (cursor?.mode === 'global') {
        page = paginateRows(model.renderedRows, { maxChars, ...cursor.state })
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
      const result = {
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
        result.nextCursor = encodeCursor({
          v: 1,
          noteId,
          mode: nextState.mode || (sectionId ? 'section' : 'global'),
          sectionId,
          state: nextState.state || (sectionId ? nextState : undefined),
          tocIndex: nextState.tocIndex,
          bodyState: nextState.bodyState,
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

module.exports = {
  DEFAULT_MAX_CHARS,
  DEFAULT_TOC_CHARS,
  buildReadNoteTool,
  decodeCursor,
  encodeCursor,
  normalizeRows,
  paginateRows,
  paginateToc,
  prepareModel,
  sectionIdFor,
}
