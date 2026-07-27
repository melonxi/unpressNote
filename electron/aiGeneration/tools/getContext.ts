import { attachEvidenceState } from './assessmentEngine'
import { budgetExceededResult } from './corpusAccessSession'
import type { EvidenceLedger } from './evidenceLedger'
import { KNOWLEDGE_TOOL_RESULT_SCHEMA_VERSION } from './evidenceContracts'
import { toModelObservation } from './knowledgeObservation'
import {
  buildContextEvidenceItem,
  decodeCursor,
  DEFAULT_MAX_CHARS,
  DEFAULT_TOC_CHARS,
  encodeCursor,
  paginateRows,
  paginateToc,
  prepareModel,
  type NoteSection,
  type ReadCursorState,
  type RowPage,
  type TocPage,
} from './noteContextCore'

const TOOL_NAME = 'getContext'

export const TOOL_DESCRIPTION = [
  '读取已获授权笔记中与证据锚点相邻的完整上下文。',
  '通常接续 searchKnowledge 返回的 contextTargets，传入其中的 noteId 和 anchorChunkId，并用 beforeChunks、afterChunks、maxChars 控制窗口。',
  '也可按 sectionId 读取章节，或原样传回不透明的 nextCursor 继续分页；不传定位参数时返回目录和首批正文。',
  '本工具不能发现任意笔记，只能读取当前笔记范围或此前检索证据已经授权的 noteId。',
].join(' ')

export const V3_TOOL_DESCRIPTION = [
  'Read more context from an authorized note around a previously returned evidence anchor.',
  'Use either anchorChunkId or an unchanged cursor, never both.',
  'The noteId must be in the current scope or have been authorized by evidence returned in this request.',
  'Returns a bounded context window with citable evidence; use nextCursor unchanged to continue when needed.',
].join(' ')

type RecordValue = Record<string, unknown>

interface GetContextArgs {
  noteId?: unknown
  sectionId?: unknown
  cursor?: unknown
  anchorChunkId?: unknown
  maxChars?: unknown
  beforeChunks?: unknown
  afterChunks?: unknown
}

interface ZodStringSchema {
  min(length: number): ZodStringSchema
  optional(): ZodStringSchema
  describe(description: string): ZodStringSchema
}

interface ZodNumberSchema {
  int(): ZodNumberSchema
  min(value: number): ZodNumberSchema
  max(value: number): ZodNumberSchema
  optional(): ZodNumberSchema
  describe(description: string): ZodNumberSchema
}

interface ZodLike {
  object(shape: Record<string, unknown>): { strict(): unknown }
  string(): ZodStringSchema
  number(): ZodNumberSchema
}

interface ContextRagVector {
  readIndexedNoteRows(noteId: string): Promise<unknown>
}

interface GetContextToolDefinition {
  description: string
  inputSchema: unknown
  execute(args: GetContextArgs): Promise<object>
}

type ToolFactory = (definition: GetContextToolDefinition) => GetContextToolDefinition

interface GetContextResult extends RecordValue {
  schemaVersion: number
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
  anchorChunkId?: string
  resolvedSectionId?: string
  contextWindow?: {
    beforeChunks: number
    afterChunks: number
  }
}

function resultEnvelope(session: EvidenceLedger): RecordValue {
  return {
    schemaVersion: KNOWLEDGE_TOOL_RESULT_SCHEMA_VERSION,
    freshness: session.getSnapshot().freshness,
    followUpsUsed: session.followUpsUsed,
    maxFollowUps: session.maxFollowUps,
  }
}

function invalidCursorResult(session: EvidenceLedger, reason = 'sectionId、anchorChunkId 或 cursor 无效') {
  return {
    ...resultEnvelope(session),
    status: 'invalid_cursor',
    count: 0,
    evidence: [],
    instruction: `${reason}，不能猜测读取位置。请重新根据 searchKnowledge 的 contextTargets 或已有合法证据锚点调用 ${TOOL_NAME}，或原样传回上一页 nextCursor。`,
  }
}

export function buildGetContextTool({
  tool,
  z,
  ragVector,
  session,
  maxChars = DEFAULT_MAX_CHARS,
  tocMaxChars = DEFAULT_TOC_CHARS,
  contractVersion = 'v2',
}: {
  tool: ToolFactory
  z: ZodLike
  ragVector: ContextRagVector
  session: EvidenceLedger
  maxChars?: number
  tocMaxChars?: number
  contractVersion?: 'v2' | 'v3'
}): GetContextToolDefinition {
  if (typeof tool !== 'function' || !z || !ragVector || typeof ragVector.readIndexedNoteRows !== 'function') {
    throw new Error('buildGetContextTool requires tool, zod, session and ragVector.readIndexedNoteRows()')
  }
  const inputSchema = contractVersion === 'v3'
    ? z.object({
      noteId: z.string().min(1)
        .describe('A note ID from the current scope or from evidence returned in this request.'),
      anchorChunkId: z.string().min(1).optional()
        .describe('An anchor chunk ID returned by searchKnowledge. Do not combine it with cursor.'),
      cursor: z.string().min(1).optional()
        .describe('The unchanged nextCursor from the preceding getContext result. Do not combine it with anchorChunkId.'),
      maxChars: z.number().int().min(1000).max(12000).optional()
        .describe('Maximum context characters to return. The tool chooses a safe default.'),
    }).strict()
    : z.object({
      noteId: z.string().min(1)
        .describe('已由 searchKnowledge 等知识工具授权的真实笔记 ID。'),
      sectionId: z.string().min(1).optional()
        .describe('可选章节 ID。不要与 cursor 或 anchorChunkId 同时传入。'),
      cursor: z.string().min(1).optional()
        .describe('上一页返回的不透明 nextCursor，必须原样传回；使用 cursor 时不要传 sectionId 或 anchorChunkId。'),
      anchorChunkId: z.string().min(1).optional()
        .describe('通常来自 searchKnowledge.contextTargets 的证据块 ID，用于读取其前后文。不要与 cursor 或 sectionId 同时传入。'),
      maxChars: z.number().int().min(1000).max(12000).optional()
        .describe('本页最多返回的正文字符数，默认由工具决定。'),
      beforeChunks: z.number().int().min(0).max(10).optional()
        .describe('使用 anchorChunkId 时，额外读取锚点之前的块数，默认 1。'),
      afterChunks: z.number().int().min(0).max(20).optional()
        .describe('使用 anchorChunkId 时，额外读取锚点之后的块数，默认 6。'),
    })
  const present = (result: unknown): object => (
    contractVersion === 'v3'
      ? toModelObservation(result, {
        coverage: 'context_window',
        toolName: TOOL_NAME,
        session,
      })
      : result as object
  )

  return tool({
    description: contractVersion === 'v3' ? V3_TOOL_DESCRIPTION : TOOL_DESCRIPTION,
    inputSchema,
    async execute(args) {
      const access = session.consumeAccess({ toolName: TOOL_NAME, contextReads: 1 })
      if (!access.ok) return present({ ...resultEnvelope(session), ...budgetExceededResult(session) })
      const noteId = String(args?.noteId || '')
      if (!session.isAuthorized(noteId)) {
        return present({
          ...resultEnvelope(session),
          status: 'forbidden_note_id',
          count: 0,
          evidence: [],
          instruction: '只能读取当前 noteIdHint，或本次请求中 searchKnowledge、searchExact 等检索工具已经返回并授权的 noteId。',
        })
      }

      const rawRows = await ragVector.readIndexedNoteRows(noteId)
      const model = prepareModel(rawRows)
      if (!model.renderedRows.length) {
        return present({
          ...resultEnvelope(session),
          status: 'not_found',
          noteId,
          count: 0,
          evidence: [],
          instruction: '没有找到这篇笔记的索引内容。',
        })
      }

      const requestedSectionId = typeof args?.sectionId === 'string' ? args.sectionId : null
      const anchorChunkId = typeof args?.anchorChunkId === 'string' ? args.anchorChunkId : null
      const requestedMaxChars = typeof args?.maxChars === 'number'
        ? Math.max(1000, Math.min(12000, Math.floor(args.maxChars)))
        : maxChars
      const pageMaxChars = Math.max(
        1,
        Math.min(requestedMaxChars, session.getBudgetSnapshot().readTokensRemaining),
      )
      const beforeChunks = typeof args?.beforeChunks === 'number'
        ? Math.max(0, Math.min(10, Math.floor(args.beforeChunks)))
        : 1
      const afterChunks = typeof args?.afterChunks === 'number'
        ? Math.max(0, Math.min(20, Math.floor(args.afterChunks)))
        : 6
      const cursor = args?.cursor ? decodeCursor(args.cursor) : null
      if (args?.cursor && (!cursor || cursor.noteId !== noteId)) return present(invalidCursorResult(session))
      if (cursor && (requestedSectionId || anchorChunkId)) {
        return present(invalidCursorResult(session, 'cursor 不能与 sectionId 或 anchorChunkId 同时使用'))
      }
      const documentFreshness = session.getSnapshot().freshness.documents.find((item) => item.noteId === noteId)
      if (
        cursor
        && (
          ('sourceRevision' in cursor && cursor.sourceRevision !== (documentFreshness?.sourceRevision ?? null))
          || ('indexRevision' in cursor && cursor.indexRevision !== (documentFreshness?.indexRevision ?? null))
        )
      ) {
        return present(invalidCursorResult(session, 'cursor 对应的文档版本已经变化'))
      }

      let toc: TocPage | null = null
      let page: RowPage
      let nextState: ReadCursorState | { mode: 'global'; state: ReadCursorState } | null = null
      let sectionId = requestedSectionId || cursor?.sectionId || null
      let anchorStartIndex: number | null = null
      let anchorEndIndex: number | null = null
      if (anchorChunkId) {
        const anchoredRow = model.renderedRows.find((row) => row.chunkId === anchorChunkId)
        if (!anchoredRow) return present(invalidCursorResult(session, 'anchorChunkId 不属于这篇笔记'))
        sectionId = anchoredRow.sectionId
        const section = model.sections.find((item) => item.sectionId === sectionId)
        const anchoredIndex = section?.rows.findIndex((row) => row.chunkId === anchorChunkId) ?? 0
        anchorStartIndex = Math.max(0, anchoredIndex - beforeChunks)
        anchorEndIndex = Math.min(section?.rows.length ?? 0, anchoredIndex + afterChunks + 1)
      }
      if (sectionId) {
        const section = model.sections.find((item) => item.sectionId === sectionId)
        if (!section) return present(invalidCursorResult(session))
        const windowStart = cursor?.mode === 'anchor' ? cursor.windowStart : anchorStartIndex
        const windowEnd = cursor?.mode === 'anchor' ? cursor.windowEnd : anchorEndIndex
        if (
          cursor?.mode === 'anchor'
          && (
            !Number.isInteger(windowStart)
            || !Number.isInteger(windowEnd)
            || Number(windowStart) < 0
            || Number(windowEnd) > section.rows.length
            || Number(windowStart) >= Number(windowEnd)
          )
        ) {
          return present(invalidCursorResult(session, 'anchor 分页窗口无效'))
        }
        const selectedRows = Number.isInteger(windowStart) && Number.isInteger(windowEnd)
          ? section.rows.slice(Number(windowStart), Number(windowEnd))
          : section.rows
        page = paginateRows(selectedRows, {
          maxChars: pageMaxChars,
          ...(cursor?.state || { startIndex: 0, charOffset: 0 }),
        })
        nextState = page.nextState
      } else if (cursor?.mode === 'global') {
        page = paginateRows(model.renderedRows, {
          maxChars: pageMaxChars,
          ...(cursor.state || { startIndex: 0, charOffset: 0 }),
        })
        nextState = page.nextState
      } else {
        toc = paginateToc(model.tocItems, Math.min(tocMaxChars, Math.floor(pageMaxChars / 3)), 0)
        page = paginateRows(model.renderedRows, {
          maxChars: Math.max(1, pageMaxChars - toc.usedChars),
          startIndex: 0,
          charOffset: 0,
        })
        nextState = page.nextState ? { mode: 'global', state: page.nextState } : null
      }

      const question = session.question || `读取笔记 ${noteId}`
      session.setQuestion?.(question, { overwrite: false })
      const attempt = session.beginAttempt({
        toolName: TOOL_NAME,
        strategy: 'context',
        query: question,
        filters: { noteId, sectionId, cursor: Boolean(args?.cursor) },
      })
      const evidence = session.mapEvidence(page.evidence.map((item) => buildContextEvidenceItem(item, model)), {
        sourceTool: TOOL_NAME,
        attemptId: attempt.attemptId,
      })
      session.recordReadTokens(page.evidence.map((item) => item.content).join('\n'))
      const result: GetContextResult = {
        schemaVersion: KNOWLEDGE_TOOL_RESULT_SCHEMA_VERSION,
        status: 'ok',
        noteId,
        noteTitle: model.noteTitle,
        totalChunks: model.totalChunks,
        totalChars: model.totalChars,
        truncated: Boolean(nextState),
        evidence,
        count: evidence.length,
        hasMore: Boolean(nextState),
        instruction: '只基于 getContext 返回的 evidence 回答；引用必须使用有效 citationId 的 [N] 格式。',
        followUpsUsed: session.followUpsUsed,
        maxFollowUps: session.maxFollowUps,
        ...(anchorChunkId ? { anchorChunkId, resolvedSectionId: sectionId || undefined } : {}),
        ...(anchorChunkId ? { contextWindow: { beforeChunks, afterChunks } } : {}),
      }
      if (toc) {
        result.toc = toc.items
        result.tocTruncated = toc.hasMore
      }
      if (nextState) {
        const cursorState = 'mode' in nextState ? nextState.state : nextState
        const cursorMode = 'mode' in nextState
          ? nextState.mode
          : anchorChunkId || cursor?.mode === 'anchor'
            ? 'anchor'
            : sectionId
              ? 'section'
              : 'global'
        result.nextCursor = encodeCursor({
          v: 1,
          noteId,
          mode: cursorMode,
          ...(sectionId ? { sectionId } : {}),
          state: cursorState,
          sourceRevision: documentFreshness?.sourceRevision ?? null,
          indexRevision: documentFreshness?.indexRevision ?? null,
          ...(anchorChunkId
            ? { windowStart: anchorStartIndex ?? undefined, windowEnd: anchorEndIndex ?? undefined }
            : cursor?.mode === 'anchor'
              ? { windowStart: cursor.windowStart, windowEnd: cursor.windowEnd }
              : {}),
        })
      }
      const fullResult = await attachEvidenceState(result, {
        session,
        question,
        toolName: TOOL_NAME,
        strategy: 'context',
        attempt,
        total: model.totalChunks,
        truncated: Boolean(nextState),
      })
      return present(fullResult)
    },
  })
}
