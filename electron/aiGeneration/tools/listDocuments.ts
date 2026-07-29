import { assessEvidenceState } from './assessmentEngine'
import { budgetExceededResult } from './corpusAccessSession'
import { decodeCatalogCursor, encodeCatalogCursor, normalizeCatalog, type CatalogCursor } from './knowledgeCatalog'
import { hashStable } from './evidenceContracts'
import type { EvidenceLedger } from './evidenceLedger'
import { toModelObservation } from './knowledgeObservation'

export const TOOL_DESCRIPTION = [
  '枚举本次请求冻结且已授权的知识库文档目录，用于回答“有多少篇文档”“有哪些笔记”以及按标题或父目录筛选的问题。',
  '它只读取文档元数据，不检索正文；total 是当前筛选条件下的精确总数，列出全部标题时必须沿用 nextCursor 读取到 truncated=false。',
].join(' ')

export const V3_TOOL_DESCRIPTION = [
  'List metadata for documents in the authorized frozen knowledge scope.',
  'Use this for exact document counts, title lists, and title or parent filters.',
  'It does not search document contents and cannot prove that a topic is absent from note bodies.',
  'Do not use it to fill a missing content detail; choose semantic, local-context, or exact-literal retrieval for body evidence.',
  'total is the exact count for the current filter; follow nextCursor unchanged until complete=true when every title must be listed.',
].join(' ')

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

interface ListDocumentsArgs {
  titleContains?: unknown
  parentId?: unknown
  cursor?: unknown
  limit?: unknown
  pageSize?: unknown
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
  contractVersion = 'v2',
}: {
  tool: ToolFactory
  z: ZodLike
  session: EvidenceLedger
  catalog?: unknown
  contractVersion?: 'v2' | 'v3'
}): ListDocumentsToolDefinition {
  if (typeof tool !== 'function' || !z || !session) {
    throw new Error('buildListDocumentsTool requires tool, zod and an Evidence Ledger session')
  }
  const normalizedCatalog = normalizeCatalog(catalog)
  const inputSchema = z.object({
    titleContains: z.string().min(1).optional()
      .describe('可选的标题字面包含筛选；它不搜索正文。'),
    parentId: z.string().min(1).optional()
      .describe('可选的父目录 ID 精确筛选。'),
    cursor: z.string().min(1).optional()
      .describe('上一页返回的不透明 nextCursor，必须在筛选条件不变时原样传回。'),
    ...(contractVersion === 'v3'
      ? {
        pageSize: z.number().int().min(1).max(50).optional()
          .describe('Maximum documents to return on this page. Defaults to 50.'),
      }
      : {
        limit: z.number().int().min(1).max(50).optional()
          .describe('本页最多返回的文档数，默认 50。'),
      }),
  })
  const modelInputSchema = contractVersion === 'v3' ? inputSchema.strict() : inputSchema
  const present = (result: unknown): object => (
    contractVersion === 'v3'
      ? toModelObservation(result, {
        coverage: 'exhaustive',
        toolName: 'listDocuments',
        session,
      })
      : result as object
  )

  return tool({
    description: contractVersion === 'v3' ? V3_TOOL_DESCRIPTION : TOOL_DESCRIPTION,
    inputSchema: modelInputSchema,
    async execute(args) {
      const access = session.consumeAccess({
        toolName: 'listDocuments',
        enumerationPages: 1,
      })
      if (!access.ok) return present(budgetExceededResult(session))
      const titleContains = String(args?.titleContains || '').trim().toLowerCase()
      const parentId = String(args?.parentId || '').trim()
      const filtersHash = hashStable({ titleContains, parentId })
      const hasCursor = Boolean(args?.cursor)
      const cursor: CatalogCursor | null = hasCursor
        ? decodeCatalogCursor(args.cursor)
        : { v: 1, offset: 0 }
      if (!cursor
        || (hasCursor && cursor.corpusRevision !== normalizedCatalog.corpusRevision)
        || (hasCursor && cursor.filtersHash !== filtersHash)) {
        return present({ status: 'invalid_cursor', count: 0, evidence: [], instruction: '文档目录 cursor 无效或已过期。' })
      }
      const requestedPageSize = contractVersion === 'v3' ? args?.pageSize : args?.limit
      const limit = Number.isInteger(requestedPageSize) ? Number(requestedPageSize) : 50
      const matched = normalizedCatalog.documents.filter((document) => (
        (!titleContains || document.title.toLowerCase().includes(titleContains))
        && (!parentId || document.parentId === parentId)
      ))
      if (hasCursor && cursor.offset >= matched.length) {
        return present({ status: 'invalid_cursor', count: 0, evidence: [], instruction: '文档目录 cursor 已越过当前结果集或已没有下一页。' })
      }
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
        status: page.length ? 'evidence_found' : 'no_evidence',
        documents: page,
        total: matched.length,
        returned: page.length,
        truncated: hasMore,
        hasMore,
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
        instruction: hasMore
          ? 'total 是当前筛选条件下的精确文档数；当前只返回一页。若要列出全部文档，必须沿用 nextCursor 继续读取，并以 evidenceState.completeness.proven 为准。'
          : '当前筛选已没有下一页。数量结论可直接使用 total；完整列表结论仍以 evidenceState.completeness.proven 绑定的全部分页为准。',
      }
      const committed = session.commitAttempt(attempt.attemptId, {
        status: result.status === 'no_evidence' ? 'no_evidence' : 'ok',
        evidence,
        total: matched.length,
        returned: page.length,
        truncated: hasMore,
        exhaustive: true,
      })
      const evidenceState = await assessEvidenceState({ question: session.question, session })
      return present({ ...result, attempt: committed, freshness: evidenceState.freshness, evidenceState })
    },
  })
}
