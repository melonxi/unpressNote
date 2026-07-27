import { assessEvidenceState } from './assessmentEngine'
import { budgetExceededResult } from './corpusAccessSession'
import { decodeCatalogCursor, encodeCatalogCursor, normalizeCatalog, type CatalogCursor, type CatalogDocument } from './knowledgeCatalog'
import { hashStable } from './evidenceContracts'
import { normalizeRows, type NormalizedNoteRow } from './noteContextCore'
import type { EvidenceLedger } from './evidenceLedger'
import { toModelObservation } from './knowledgeObservation'

export const TOOL_DESCRIPTION = [
  '在本次请求冻结且已授权的知识库索引中，全量扫描一个明确的字面词。',
  '适合查找标识符、数字、文件名、配置键或短语；默认忽略大小写，match=case_sensitive 时区分大小写，当前不支持正则表达式。',
].join(' ')

export const V3_TOOL_DESCRIPTION = [
  "Scan the authorized frozen knowledge scope for one exact literal string.",
  'Use this for exact phrases, file names, numbers, or configuration keys, and for exhaustive literal checks.',
  'Regular expressions are not supported.',
  'Reuse nextCursor unchanged with the same text and caseSensitive values until complete=true.',
  'Only complete results from a fresh scope can support an exhaustive or zero-match literal claim.',
].join(' ')

export interface ExactMatch {
  noteId: string
  chunkId: string
  chunkIndex: number
  headingPath: string[]
  headingLabel: string
  blockType: string
  contentHash: string
  excerptStart: number
  excerptEnd: number
  content: string
  preview: string
  noteTitle?: string
}

interface IndexFreshness {
  noteId: string
  documentUpdatedAt: number | null
  indexedAt: number | null
  sourceRevision: string | null
  indexRevision: string | null
  status: 'fresh' | 'stale' | 'syncing' | 'unknown'
  fresh: boolean
}

interface SearchExactArgs {
  pattern?: unknown
  match?: unknown
  cursor?: unknown
  limit?: unknown
  text?: unknown
  caseSensitive?: unknown
  pageSize?: unknown
}

interface ZodStringSchema {
  min(length: number): ZodStringSchema
  max(length: number): ZodStringSchema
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
interface ZodEnumSchema {
  optional(): ZodEnumSchema
  describe(description: string): ZodEnumSchema
}
interface ZodBooleanSchema {
  optional(): ZodBooleanSchema
  describe(description: string): ZodBooleanSchema
}
interface ZodLike {
  object(shape: Record<string, unknown>): { strict(): unknown }
  string(): ZodStringSchema
  number(): ZodNumberSchema
  enum(values: readonly string[]): ZodEnumSchema
  boolean(): ZodBooleanSchema
}
interface ReadRowsRagVector { readIndexedNoteRows(noteId: string): Promise<unknown> }
interface SearchExactToolDefinition { description: string; inputSchema: unknown; execute(args: SearchExactArgs): Promise<object> }
type ToolFactory = (definition: SearchExactToolDefinition) => SearchExactToolDefinition

export function findLiteralMatches(rows: NormalizedNoteRow[], pattern: string, caseSensitive: boolean): ExactMatch[] {
  const needle = caseSensitive ? pattern : pattern.toLowerCase()
  const matches: ExactMatch[] = []
  for (const row of rows) {
    const haystack = caseSensitive ? row.text : row.text.toLowerCase()
    let start = 0
    while (start <= haystack.length) {
      const index = haystack.indexOf(needle, start)
      if (index === -1) break
      const excerptStart = Math.max(0, index - 120)
      const excerptEnd = Math.min(row.text.length, index + pattern.length + 240)
      matches.push({
        noteId: row.noteId,
        chunkId: row.chunkId,
        chunkIndex: row.chunkIndex,
        headingPath: row.headingPath,
        headingLabel: row.headingPath.filter(Boolean).join(' / '),
        blockType: row.blockType,
        contentHash: row.contentHash,
        excerptStart,
        excerptEnd,
        content: row.text.slice(excerptStart, excerptEnd),
        preview: row.text.slice(excerptStart, excerptEnd).replace(/\s+/g, ' ').trim().slice(0, 120),
      })
      start = index + Math.max(1, pattern.length)
    }
  }
  return matches
}

function timestampMillis(value: unknown): number | null {
  if (value == null || String(value).trim() === '') return null
  if (Number.isFinite(Number(value))) return Number(value)
  const parsed = Date.parse(String(value || ''))
  return Number.isFinite(parsed) ? parsed : null
}

export function inspectIndexFreshness(document: CatalogDocument, rows: NormalizedNoteRow[]): IndexFreshness {
  const documentUpdatedAt = timestampMillis(document?.updatedAt)
  const indexedAtValues = rows
    .map((row) => timestampMillis(row.timestamp))
    .filter((value): value is number => value != null && Number.isFinite(value))
  const indexedAt = indexedAtValues.length ? Math.max(...indexedAtValues) : null
  const hasRevisionProtocol = Boolean(document.sourceRevision || document.indexRevision)
    || document.freshnessStatus !== 'unknown'
  const status = hasRevisionProtocol
    ? document.freshnessStatus
    : documentUpdatedAt != null && indexedAt != null && indexedAt >= documentUpdatedAt
      ? 'fresh'
      : 'unknown'
  const fresh = status === 'fresh'
  return {
    noteId: document.id,
    documentUpdatedAt,
    indexedAt,
    sourceRevision: document.sourceRevision,
    indexRevision: document.indexRevision,
    status,
    fresh,
  }
}

export function buildSearchExactTool({
  tool,
  z,
  session,
  ragVector,
  catalog = [],
  contractVersion = 'v2',
}: {
  tool: ToolFactory
  z: ZodLike
  session: EvidenceLedger
  ragVector: ReadRowsRagVector
  catalog?: unknown
  contractVersion?: 'v2' | 'v3'
}): SearchExactToolDefinition {
  if (typeof tool !== 'function' || !z || !session || !ragVector || typeof ragVector.readIndexedNoteRows !== 'function') {
    throw new Error('buildSearchExactTool requires tool, zod, Evidence Ledger session and ragVector.readIndexedNoteRows()')
  }
  const normalizedCatalog = normalizeCatalog(catalog)
  const inputSchema = contractVersion === 'v3'
    ? z.object({
      text: z.string().min(1).max(200)
        .describe('One exact literal string to scan for. Regular expressions are not supported.'),
      caseSensitive: z.boolean().optional()
        .describe('Whether letter case must match. Defaults to false.'),
      cursor: z.string().min(1).optional()
        .describe('The unchanged nextCursor from the preceding page, with text and caseSensitive unchanged.'),
      pageSize: z.number().int().min(1).max(100).optional()
        .describe('Maximum matches to return on this page. Defaults to 30.'),
    }).strict()
    : z.object({
      pattern: z.string().min(1).max(200)
        .describe('要在授权知识库中逐字查找的一个明确字符串；不支持正则表达式。'),
      match: z.enum(['literal', 'case_sensitive']).optional()
        .describe('literal 默认忽略大小写；case_sensitive 区分大小写。'),
      cursor: z.string().min(1).optional()
        .describe('上一页返回的不透明 nextCursor，必须在 pattern 和 match 不变时原样传回。'),
      limit: z.number().int().min(1).max(100).optional()
        .describe('本页最多返回的匹配数，默认 30。'),
    })
  const present = (result: unknown): object => (
    contractVersion === 'v3'
      ? toModelObservation(result, {
        coverage: 'exhaustive',
        toolName: 'searchExact',
        session,
      })
      : result as object
  )

  return tool({
    description: contractVersion === 'v3' ? V3_TOOL_DESCRIPTION : TOOL_DESCRIPTION,
    inputSchema,
    async execute(args) {
      const access = session.consumeAccess({
        toolName: 'searchExact',
        retrievalAttempts: 1,
        enumerationPages: 1,
      })
      if (!access.ok) return present(budgetExceededResult(session))
      const pattern = String(contractVersion === 'v3' ? args?.text || '' : args?.pattern || '')
      const caseSensitive = contractVersion === 'v3'
        ? args?.caseSensitive === true
        : args?.match === 'case_sensitive'
      const requestedPageSize = contractVersion === 'v3' ? args?.pageSize : args?.limit
      const limit = Number.isInteger(requestedPageSize) ? Number(requestedPageSize) : 30
      const hasCursor = Boolean(args?.cursor)
      const cursor: CatalogCursor | null = hasCursor
        ? decodeCatalogCursor(args.cursor)
        : { v: 1, offset: 0 }
      const scanKey = hashStable({ pattern, caseSensitive, corpusRevision: normalizedCatalog.corpusRevision })
      if (!cursor || (hasCursor && cursor.scanKey !== scanKey)) {
        return present({ status: 'invalid_cursor', count: 0, evidence: [], instruction: '精确检索 cursor 无效或不属于当前模式。' })
      }
      const attempt = session.beginAttempt({
        toolName: 'searchExact',
        strategy: 'literal-full-scan',
        query: pattern,
        filters: { caseSensitive, offset: cursor.offset, limit, corpusRevision: normalizedCatalog.corpusRevision },
        proof: {
          kind: 'exact-literal',
          intentHash: hashStable(session.question || pattern),
          subjectHash: hashStable(pattern.trim().toLowerCase()),
          filtersHash: hashStable({ caseSensitive }),
          scopeHash: session.scope?.scopeHash,
          corpusRevision: normalizedCatalog.corpusRevision,
          offset: cursor.offset,
        },
      })
      try {
        const allMatches: ExactMatch[] = []
        const freshness: IndexFreshness[] = []
        for (const document of normalizedCatalog.documents) {
          if (session.getBudgetSnapshot().deadlineRemainingMs === 0) {
            throw new Error('TASK_BUDGET_DEADLINE_EXCEEDED')
          }
          const rows = normalizeRows(await ragVector.readIndexedNoteRows(document.id))
          freshness.push(inspectIndexFreshness(document, rows))
          allMatches.push(...findLiteralMatches(rows, pattern, caseSensitive).map((match) => ({
            ...match,
            noteTitle: document.title,
          })))
        }
        if (hasCursor && cursor.offset >= allMatches.length) {
          session.failAttempt(attempt.attemptId, 'cursor_out_of_range', 'invalid_cursor')
          return present({ status: 'invalid_cursor', pattern, count: 0, evidence: [], instruction: '精确检索 cursor 已越过当前结果集或已没有下一页。' })
        }
        const page = allMatches.slice(cursor.offset, cursor.offset + limit)
        const hasMore = cursor.offset + page.length < allMatches.length
        const staleDocuments = freshness.filter((entry) => !entry.fresh)
        const indexFresh = staleDocuments.length === 0
        const retrievalFreshness = {
          corpusRevision: normalizedCatalog.corpusRevision,
          status: indexFresh
            ? 'fresh'
            : staleDocuments.some((entry) => entry.status === 'stale')
              ? 'stale'
              : staleDocuments.some((entry) => entry.status === 'syncing')
                ? 'syncing'
                : 'unknown',
          sourceRevision: normalizedCatalog.documents.length === 1
            ? normalizedCatalog.documents[0].sourceRevision
            : undefined,
          indexRevision: normalizedCatalog.documents.length === 1
            ? normalizedCatalog.documents[0].indexRevision
            : undefined,
          staleDocumentIds: staleDocuments.map((entry) => entry.noteId),
        }
        const evidence = session.mapEvidence(page, { sourceTool: 'searchExact', attemptId: attempt.attemptId })
        const result = {
          status: indexFresh
            ? evidence.length ? 'evidence_found' : 'no_evidence'
            : 'partial_index',
          pattern,
          match: caseSensitive ? 'case_sensitive' : 'literal',
          totalHits: allMatches.length,
          returned: page.length,
          truncated: hasMore,
          scannedDocuments: normalizedCatalog.documents.length,
          corpusRevision: normalizedCatalog.corpusRevision,
          scopeHash: session.scope?.scopeHash || null,
          exhaustive: indexFresh,
          indexFresh,
          staleDocuments,
          freshness: retrievalFreshness,
          evidence,
          count: evidence.length,
          nextCursor: hasMore
            ? encodeCatalogCursor({ v: 1, offset: cursor.offset + page.length, scanKey })
            : undefined,
          instruction: indexFresh
            ? '这是当前冻结知识目录的字面全文扫描。分页未完成时不能声称已列出全部命中。'
            : '部分笔记的向量索引早于笔记更新时间或缺少可验证时间戳；本次命中可作为证据，但不能据此声称已穷举或不存在。',
        }
        const committed = session.commitAttempt(attempt.attemptId, {
          status: result.status === 'no_evidence' ? 'no_evidence' : 'ok',
          evidence,
          total: allMatches.length,
          returned: page.length,
          truncated: hasMore,
          exhaustive: indexFresh,
        })
        const evidenceState = await assessEvidenceState({ question: session.question || pattern, session })
        return present({ ...result, attempt: committed, evidenceState })
      } catch (error) {
        session.failAttempt(attempt.attemptId, error)
        const detail = error instanceof Error ? error.message : String(error)
        return present({ status: 'error', pattern, count: 0, evidence: [], instruction: `精确检索失败：${detail || 'unknown error'}。不要猜测。` })
      }
    },
  })
}
