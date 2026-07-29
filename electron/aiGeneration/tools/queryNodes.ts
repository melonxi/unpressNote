import { assessEvidenceState } from './assessmentEngine'
import { budgetExceededResult } from './corpusAccessSession'
import { decodeCatalogCursor, encodeCatalogCursor, type CatalogCursor } from './knowledgeCatalog'
import { hashStable, normalizeString } from './evidenceContracts'
import type { EvidenceLedger } from './evidenceLedger'

export const NODE_TYPES = [
  'heading',
  'paragraph',
  'taskItem',
  'listItem',
  'table',
  'codeBlock',
  'blockquote',
  'image',
] as const

export type NodeType = (typeof NODE_TYPES)[number]

export const TOOL_DESCRIPTION = [
  'Enumerate structured blocks from the frozen in-scope node index.',
  'Use it for questions such as all tasks, unchecked tasks, tables, code blocks, or headings.',
  'Use semantic or context retrieval instead when the missing evidence is a narrative fact rather than a structured-node enumeration.',
  'It scans the supplied index exactly and returns total/truncated metadata; continue pagination before claiming a complete list.',
].join(' ')

export interface KnowledgeNode {
  schemaVersion: 1
  noteId: string
  noteTitle: string
  nodeId: string
  nodeType: NodeType
  parentNodeId: string | null
  headingPath: string[]
  text: string
  preview: string
  taskChecked: boolean | null
  contentHash: string
  updatedAt: string | null
}

export interface NodeCatalog {
  schemaVersion: 1
  nodes: KnowledgeNode[]
  corpusRevision: string
}

interface NodeFilters {
  types: NodeType[]
  checked?: boolean
  noteId: string | null
  textContains: string | null
}

interface QueryNodesArgs {
  types?: unknown
  checked?: unknown
  noteId?: unknown
  textContains?: unknown
  cursor?: unknown
  limit?: unknown
}

interface ZodArraySchema {
  min(length: number): ZodArraySchema
  max(length: number): ZodArraySchema
  optional(): ZodArraySchema
  describe(description: string): ZodArraySchema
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

interface ZodBooleanSchema {
  optional(): ZodBooleanSchema
  describe(description: string): ZodBooleanSchema
}
interface ZodLike {
  object(shape: Record<string, unknown>): unknown
  array(value: unknown): ZodArraySchema
  enum(values: readonly string[]): unknown
  boolean(): ZodBooleanSchema
  string(): ZodStringSchema
  number(): ZodNumberSchema
}

interface QueryNodesToolDefinition {
  description: string
  inputSchema: unknown
  execute(args: QueryNodesArgs): Promise<object>
}

type ToolFactory = (definition: QueryNodesToolDefinition) => QueryNodesToolDefinition

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function isNodeType(value: string): value is NodeType {
  return (NODE_TYPES as readonly string[]).includes(value)
}

export function normalizeNodeCatalog(input: unknown = []): NodeCatalog {
  const seen = new Set<string>()
  const nodes: KnowledgeNode[] = []
  for (const item of (Array.isArray(input) ? input : [])) {
    const source = asRecord(item)
    const noteId = normalizeString(source.noteId)
    const nodeId = normalizeString(source.nodeId)
    const nodeType = normalizeString(source.nodeType)
    const key = `${noteId}\u0000${nodeId}`
    if (!noteId || !nodeId || !isNodeType(nodeType) || seen.has(key)) continue
    seen.add(key)
    const headingPath = Array.isArray(source.headingPath)
      ? source.headingPath.map(normalizeString).filter(Boolean)
      : []
    const text = String(source.text || '')
    nodes.push({
      schemaVersion: 1 as const,
      noteId,
      noteTitle: normalizeString(source.noteTitle) || noteId,
      nodeId,
      nodeType,
      parentNodeId: normalizeString(source.parentNodeId) || null,
      headingPath,
      text,
      preview: normalizeString(source.preview) || normalizeString(text).slice(0, 240),
      taskChecked: typeof source.taskChecked === 'boolean' ? source.taskChecked : null,
      contentHash: normalizeString(source.contentHash),
      updatedAt: normalizeString(source.updatedAt) || null,
    })
  }
  nodes.sort((a, b) => (
    a.noteTitle.localeCompare(b.noteTitle)
    || a.noteId.localeCompare(b.noteId)
    || a.nodeId.localeCompare(b.nodeId)
  ))
  const corpusRevision = hashStable(nodes.map((node) => [
    node.noteId,
    node.nodeId,
    node.nodeType,
    node.contentHash,
    node.updatedAt,
  ]))
  return { schemaVersion: 1, nodes, corpusRevision }
}

function cursorFor({ offset, filtersHash, corpusRevision }: { offset: number; filtersHash: string; corpusRevision: string }): string {
  return encodeCatalogCursor({ v: 1, offset, filtersHash, corpusRevision })
}

function nodeEvidence(node: KnowledgeNode) {
  return {
    noteId: node.noteId,
    noteTitle: node.noteTitle,
    chunkId: `node:${node.nodeId}`,
    nodeId: node.nodeId,
    nodeIds: [node.nodeId],
    headingPath: node.headingPath,
    headingLabel: node.headingPath.join(' / '),
    blockType: node.nodeType,
    contentHash: node.contentHash,
    preview: node.preview,
    content: node.text || node.preview || `[${node.nodeType}]`,
  }
}

export function filterNodes(nodes: KnowledgeNode[], { types, checked, noteId, textContains }: NodeFilters): KnowledgeNode[] {
  const typeSet = Array.isArray(types) && types.length ? new Set(types) : null
  const needle = normalizeString(textContains).toLowerCase()
  return nodes.filter((node) => (
    (!typeSet || typeSet.has(node.nodeType))
    && (!noteId || node.noteId === noteId)
    && (checked === undefined || (node.nodeType === 'taskItem' && node.taskChecked === checked))
    && (!needle || `${node.noteTitle}\n${node.text}`.toLowerCase().includes(needle))
  ))
}

export function buildQueryNodesTool({ tool, z, session, nodeCatalog = [] }: {
  tool: ToolFactory
  z: ZodLike
  session: EvidenceLedger
  nodeCatalog?: unknown
}): QueryNodesToolDefinition {
  if (typeof tool !== 'function' || !z || !session) {
    throw new Error('buildQueryNodesTool requires tool, zod and an Evidence Ledger session')
  }
  const catalog = normalizeNodeCatalog(nodeCatalog)
  const inputSchema = z.object({
    types: z.array(z.enum(NODE_TYPES)).min(1).max(NODE_TYPES.length).optional()
      .describe('要枚举的结构节点类型；例如未完成任务使用 ["taskItem"]。'),
    checked: z.boolean().optional()
      .describe('仅对 taskItem 生效；false 表示未完成，true 表示已完成。'),
    noteId: z.string().min(1).optional()
      .describe('可选的授权笔记 ID 硬过滤。'),
    textContains: z.string().min(1).max(200).optional()
      .describe('可选的标题或节点正文中字面包含筛选。'),
    cursor: z.string().min(1).optional()
      .describe('上一页返回的不透明 nextCursor，必须在所有筛选条件不变时原样传回。'),
    limit: z.number().int().min(1).max(100).optional()
      .describe('本页最多返回的结构节点数，默认 30。'),
  })

  return tool({
    description: TOOL_DESCRIPTION,
    inputSchema,
    async execute(args) {
      const access = session.consumeAccess()
      if (!access.ok) return budgetExceededResult(session)
      const filters: NodeFilters = {
        types: Array.isArray(args?.types)
          ? [...new Set(args.types.filter((item): item is NodeType => typeof item === 'string' && (NODE_TYPES as readonly string[]).includes(item)))].sort()
          : [],
        checked: typeof args?.checked === 'boolean' ? args.checked : undefined,
        noteId: normalizeString(args?.noteId) || null,
        textContains: normalizeString(args?.textContains) || null,
      }
      const filtersHash = hashStable(filters)
      const cursor: CatalogCursor | null = args?.cursor
        ? decodeCatalogCursor(args.cursor)
        : { v: 1, offset: 0 }
      if (!cursor || cursor.filtersHash && cursor.filtersHash !== filtersHash || cursor.corpusRevision && cursor.corpusRevision !== catalog.corpusRevision) {
        return { status: 'invalid_cursor', count: 0, evidence: [], instruction: '节点查询 cursor 无效、筛选条件已变更或索引版本已变化。' }
      }
      const limit = Number.isInteger(args?.limit) ? Number(args.limit) : 30
      const matched = filterNodes(catalog.nodes, filters)
      const page = matched.slice(cursor.offset, cursor.offset + limit)
      const hasMore = cursor.offset + page.length < matched.length
      const attempt = session.beginAttempt({
        toolName: 'queryNodes',
        strategy: 'structured-node-index',
        query: session.question || filters.textContains || 'query nodes',
        filters: { ...filters, offset: cursor.offset, limit, corpusRevision: catalog.corpusRevision },
        proof: {
          kind: 'node-enumeration',
          intentHash: hashStable(session.question || filters.textContains || 'query nodes'),
          subjectHash: filtersHash,
          filtersHash,
          scopeHash: session.scope?.scopeHash,
          corpusRevision: catalog.corpusRevision,
          offset: cursor.offset,
        },
      })
      const evidence = session.mapEvidence(page.map(nodeEvidence), {
        sourceTool: 'queryNodes',
        attemptId: attempt.attemptId,
      })
      const nodes = page.map((node, index) => ({ ...node, citationId: evidence[index]?.citationId || null }))
      const result = {
        status: nodes.length ? 'evidence_found' : 'no_evidence',
        nodes,
        total: matched.length,
        returned: nodes.length,
        truncated: hasMore,
        exhaustive: true,
        corpusRevision: catalog.corpusRevision,
        scopeHash: session.scope?.scopeHash || null,
        evidence,
        count: evidence.length,
        nextCursor: hasMore
          ? cursorFor({ offset: cursor.offset + page.length, filtersHash, corpusRevision: catalog.corpusRevision })
          : undefined,
        instruction: '这是冻结节点索引的完整扫描。只有 total 与 returned 相等且 truncated=false 时才能宣称列出了全部节点。',
      }
      const committed = session.commitAttempt(attempt.attemptId, {
        status: result.status === 'no_evidence' ? 'no_evidence' : 'ok',
        evidence,
        total: matched.length,
        returned: nodes.length,
        truncated: hasMore,
        exhaustive: true,
      })
      const evidenceState = await assessEvidenceState({ question: session.question, session })
      return { ...result, attempt: committed, freshness: evidenceState.freshness, evidenceState }
    },
  })
}
