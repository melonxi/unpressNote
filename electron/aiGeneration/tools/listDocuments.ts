import { assessEvidenceState } from './assessmentEngine'
import { budgetExceededResult } from './corpusAccessSession'
import { decodeCatalogCursor, encodeCatalogCursor, normalizeCatalog, type CatalogCursor } from './knowledgeCatalog'
import { hashStable } from './evidenceContracts'
import type { EvidenceLedger } from './evidenceLedger'

export const TOOL_DESCRIPTION = [
  'Enumerate the frozen, in-scope knowledge document catalog.',
  'Use this for document-set/count questions. It returns total and truncation metadata; it does not search document content.',
].join(' ')

interface ZodStringSchema {
  min(length: number): ZodStringSchema
  optional(): ZodStringSchema
}

interface ZodNumberSchema {
  int(): ZodNumberSchema
  min(value: number): ZodNumberSchema
  max(value: number): ZodNumberSchema
  optional(): ZodNumberSchema
}

interface ZodLike {
  object(shape: Record<string, unknown>): unknown
  string(): ZodStringSchema
  number(): ZodNumberSchema
}

interface ListDocumentsArgs {
  titleContains?: unknown
  parentId?: unknown
  cursor?: unknown
  limit?: unknown
}

interface ListDocumentsToolDefinition {
  description: string
  inputSchema: unknown
  execute(args: ListDocumentsArgs): Promise<object>
}

type ToolFactory = (definition: ListDocumentsToolDefinition) => ListDocumentsToolDefinition

export function buildListDocumentsTool({
  tool,
  z,
  session,
  catalog = [],
}: {
  tool: ToolFactory
  z: ZodLike
  session: EvidenceLedger
  catalog?: unknown
}): ListDocumentsToolDefinition {
  if (typeof tool !== 'function' || !z || !session) {
    throw new Error('buildListDocumentsTool requires tool, zod and an Evidence Ledger session')
  }
  const normalizedCatalog = normalizeCatalog(catalog)
  const inputSchema = z.object({
    titleContains: z.string().min(1).optional(),
    parentId: z.string().min(1).optional(),
    cursor: z.string().min(1).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })

  return tool({
    description: TOOL_DESCRIPTION,
    inputSchema,
    async execute(args) {
      const access = session.consumeAccess()
      if (!access.ok) return budgetExceededResult(session)
      const titleContains = String(args?.titleContains || '').trim().toLowerCase()
      const parentId = String(args?.parentId || '').trim()
      const filtersHash = hashStable({ titleContains, parentId })
      const cursor: CatalogCursor | null = args?.cursor
        ? decodeCatalogCursor(args.cursor)
        : { v: 1, offset: 0 }
      if (!cursor
        || (cursor.corpusRevision && cursor.corpusRevision !== normalizedCatalog.corpusRevision)
        || (cursor.filtersHash && cursor.filtersHash !== filtersHash)) {
        return { status: 'invalid_cursor', count: 0, evidence: [], instruction: '文档目录 cursor 无效或已过期。' }
      }
      const limit = Number.isInteger(args?.limit) ? Number(args.limit) : 20
      const matched = normalizedCatalog.documents.filter((document) => (
        (!titleContains || document.title.toLowerCase().includes(titleContains))
        && (!parentId || document.parentId === parentId)
      ))
      const page = matched.slice(cursor.offset, cursor.offset + limit)
      const hasMore = cursor.offset + page.length < matched.length
      const attempt = session.beginAttempt({
        toolName: 'listDocuments',
        strategy: 'catalog-enumeration',
        query: session.question || titleContains || 'list documents',
        filters: { titleContains, parentId, offset: cursor.offset, limit },
        proof: {
          kind: 'document-enumeration',
          intentHash: hashStable(session.question || titleContains || 'list documents'),
          subjectHash: filtersHash,
          filtersHash,
          scopeHash: session.scope?.scopeHash,
          corpusRevision: normalizedCatalog.corpusRevision,
          offset: cursor.offset,
        },
      })
      const evidence = session.mapEvidence(page.map((document) => ({
        noteId: document.id,
        chunkId: `catalog:${document.id}`,
        contentHash: hashStable(document),
        noteTitle: document.title,
        preview: document.title,
        content: `文档：${document.title}`,
        document,
      })), { sourceTool: 'listDocuments', attemptId: attempt.attemptId })
      const result = {
        status: 'ok',
        documents: page,
        total: matched.length,
        returned: page.length,
        truncated: hasMore,
        exhaustive: true,
        corpusRevision: normalizedCatalog.corpusRevision,
        scopeHash: session.scope?.scopeHash || null,
        evidence,
        count: evidence.length,
        nextCursor: hasMore
          ? encodeCatalogCursor({
              v: 1,
              offset: cursor.offset + page.length,
              filtersHash,
              corpusRevision: normalizedCatalog.corpusRevision,
            })
          : undefined,
        instruction: '这是范围内文档目录的分页结果。只有 total 与 returned 相等且 truncated=false 时才能据此声明完整集合。',
      }
      const committed = session.commitAttempt(attempt.attemptId, {
        evidence,
        total: matched.length,
        returned: page.length,
        truncated: hasMore,
        exhaustive: true,
      })
      const evidenceState = await assessEvidenceState({ question: session.question, session })
      return { ...result, attempt: committed, evidenceState }
    },
  })
}
