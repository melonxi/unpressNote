import { assessEvidenceState } from './assessmentEngine'
import { budgetExceededResult } from './corpusAccessSession'
import { decodeCatalogCursor, encodeCatalogCursor, normalizeCatalog, type CatalogCursor, type CatalogDocument } from './knowledgeCatalog'
import { hashStable } from './evidenceContracts'
import { normalizeRows, type NormalizedNoteRow } from './readNote'
import type { EvidenceLedger } from './evidenceLedger'

export const TOOL_DESCRIPTION = [
  'Exhaustively scan the frozen in-scope indexed documents for a literal term.',
  'Use it for exact identifiers, numbers, filenames, configuration keys, or short phrases. Regex is intentionally not supported in v1.',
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
  fresh: boolean
}

interface SearchExactArgs {
  pattern?: unknown
  match?: unknown
  cursor?: unknown
  limit?: unknown
}

interface ZodStringSchema {
  min(length: number): ZodStringSchema
  max(length: number): ZodStringSchema
  optional(): ZodStringSchema
}
interface ZodNumberSchema {
  int(): ZodNumberSchema
  min(value: number): ZodNumberSchema
  max(value: number): ZodNumberSchema
  optional(): ZodNumberSchema
}
interface ZodEnumSchema { optional(): ZodEnumSchema }
interface ZodLike {
  object(shape: Record<string, unknown>): unknown
  string(): ZodStringSchema
  number(): ZodNumberSchema
  enum(values: readonly string[]): ZodEnumSchema
}
interface ReadRowsRagVector { readNoteRows(noteId: string): Promise<unknown> }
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
  const fresh = documentUpdatedAt != null && indexedAt != null && indexedAt >= documentUpdatedAt
  return { noteId: document.id, documentUpdatedAt, indexedAt, fresh }
}

export function buildSearchExactTool({ tool, z, session, ragVector, catalog = [] }: {
  tool: ToolFactory
  z: ZodLike
  session: EvidenceLedger
  ragVector: ReadRowsRagVector
  catalog?: unknown
}): SearchExactToolDefinition {
  if (typeof tool !== 'function' || !z || !session || !ragVector || typeof ragVector.readNoteRows !== 'function') {
    throw new Error('buildSearchExactTool requires tool, zod, Evidence Ledger session and ragVector.readNoteRows()')
  }
  const normalizedCatalog = normalizeCatalog(catalog)
  const inputSchema = z.object({
    pattern: z.string().min(1).max(200),
    match: z.enum(['literal', 'case_sensitive']).optional(),
    cursor: z.string().min(1).optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })

  return tool({
    description: TOOL_DESCRIPTION,
    inputSchema,
    async execute(args) {
      const access = session.consumeAccess()
      if (!access.ok) return budgetExceededResult(session)
      const pattern = String(args?.pattern || '')
      const caseSensitive = args?.match === 'case_sensitive'
      const limit = Number.isInteger(args?.limit) ? Number(args.limit) : 30
      const cursor: CatalogCursor | null = args?.cursor
        ? decodeCatalogCursor(args.cursor)
        : { v: 1, offset: 0 }
      const scanKey = hashStable({ pattern, caseSensitive, corpusRevision: normalizedCatalog.corpusRevision })
      if (!cursor || (cursor.scanKey && cursor.scanKey !== scanKey)) {
        return { status: 'invalid_cursor', count: 0, evidence: [], instruction: '精确检索 cursor 无效或不属于当前模式。' }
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
          const rows = normalizeRows(await ragVector.readNoteRows(document.id))
          freshness.push(inspectIndexFreshness(document, rows))
          allMatches.push(...findLiteralMatches(rows, pattern, caseSensitive).map((match) => ({
            ...match,
            noteTitle: document.title,
          })))
        }
        const page = allMatches.slice(cursor.offset, cursor.offset + limit)
        const hasMore = cursor.offset + page.length < allMatches.length
        const staleDocuments = freshness.filter((entry) => !entry.fresh)
        const indexFresh = staleDocuments.length === 0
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
        return { ...result, attempt: committed, evidenceState }
      } catch (error) {
        session.failAttempt(attempt.attemptId, error)
        const detail = error instanceof Error ? error.message : String(error)
        return { status: 'error', pattern, count: 0, evidence: [], instruction: `精确检索失败：${detail || 'unknown error'}。不要猜测。` }
      }
    },
  })
}
