import { budgetExceededResult } from './corpusAccessSession'
import { attachEvidenceState } from './assessmentEngine'
import type { EvidenceLedger, EvidenceLedgerEvidence } from './evidenceLedger'

export const TOOL_DESCRIPTION = [
  'Search the user’s notes by exact lexical terms using the local BM25 index.',
  'Use this only for distinctive literal terms, numbers, filenames, config keys, or short phrases',
  'when semantic search is off-target; use searchKnowledge for vague or conceptual questions.',
  'Do not use it repeatedly for the same question; use a distinct literal gap or a different tool when the evidence gap changes.',
].join(' ')

function buildInstruction(evidence: EvidenceLedgerEvidence[]): string {
  if (!evidence.length) {
    return '没有找到包含这些精确字面词的笔记证据。不要用通用知识补答，也不要猜测。'
  }
  return '只基于 keywordSearchNotes 返回的 evidence 回答；精确术语、文件名、数字、配置 key 和否定条件必须逐字保留。引用必须使用有效 citationId 的 [N] 格式；如果需要相邻上下文，再对已命中的 noteId 调用 getContext。'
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

interface ZodLike {
  object(shape: Record<string, unknown>): unknown
  string(): ZodStringSchema
  number(): ZodNumberSchema
}

interface KeywordSearchArgs {
  terms?: unknown
  k?: unknown
  pathPrefix?: unknown
  noteId?: unknown
}

interface KeywordRagVector {
  performKeywordRAG(
    terms: string,
    k: number,
    noteId: string | null,
    options: { pathPrefix: string | null; maxPerNote: number },
  ): Promise<unknown>
}

interface KeywordToolDefinition {
  description: string
  inputSchema: unknown
  execute(args: KeywordSearchArgs): Promise<object>
}

type ToolFactory = (definition: KeywordToolDefinition) => KeywordToolDefinition

export function buildKeywordSearchNotesTool({
  tool,
  z,
  ragVector,
  toEvidenceList,
  getNoteTitle = () => '',
  getLastTrace = null,
  session,
  maxPerNote = 2,
}: {
  tool: ToolFactory
  z: ZodLike
  ragVector: KeywordRagVector
  toEvidenceList: (results: unknown, options: { getNoteTitle: (noteId: unknown) => string }) => unknown
  getNoteTitle?: (noteId: unknown) => string
  getLastTrace?: (() => unknown) | null
  session: EvidenceLedger
  maxPerNote?: number
}): KeywordToolDefinition {
  if (typeof tool !== 'function' || !z || !ragVector || typeof ragVector.performKeywordRAG !== 'function') {
    throw new Error('buildKeywordSearchNotesTool requires tool, zod and ragVector.performKeywordRAG()')
  }
  if (typeof toEvidenceList !== 'function') {
    throw new Error('buildKeywordSearchNotesTool requires toEvidenceList()')
  }
  if (!session || typeof session.consumeAccess !== 'function' || typeof session.mapEvidence !== 'function') {
    throw new Error('buildKeywordSearchNotesTool requires a shared corpus access session')
  }

  const inputSchema = z.object({
    terms: z.string().min(1).describe('Distinctive exact terms, numbers, filenames, config keys, or short phrases.'),
    k: z.number().int().min(1).max(10).optional().describe('How many evidence chunks to return. Default 8.'),
    pathPrefix: z.string().min(1).optional().describe('Optional source path prefix, for example 01_项目/旅行Agent/.'),
    noteId: z.string().min(1).optional().describe('Optional opaque machine note ID restriction copied unchanged from prior evidence or current scope. Never pass a title, path, filename, or constructed value.'),
  })

  return tool({
    description: TOOL_DESCRIPTION,
    inputSchema,
    async execute(args) {
      const access = session.consumeAccess({
        toolName: 'keywordSearchNotes',
        retrievalAttempts: 1,
      })
      if (!access.ok) return budgetExceededResult(session)

      const terms = String(args?.terms || '').trim()
      const k = Number.isInteger(args?.k) && Number(args.k) > 0 ? Number(args.k) : 8
      const noteId = typeof args?.noteId === 'string' && args.noteId ? args.noteId : null
      const pathPrefix = typeof args?.pathPrefix === 'string' && args.pathPrefix ? args.pathPrefix : null
      session.setQuestion?.(terms, { overwrite: false })
      const attempt = session.beginAttempt({
        toolName: 'keywordSearchNotes',
        strategy: 'keyword-topk',
        query: terms,
        filters: { noteId, pathPrefix, k, maxPerNote },
      })
      let rawResults: unknown = []
      try {
        rawResults = await ragVector.performKeywordRAG(terms, k, noteId, {
          pathPrefix,
          maxPerNote,
        })
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        const result = {
          status: 'error',
          count: 0,
          evidence: [],
          terms,
          instruction: `精确检索失败：${detail || 'unknown error'}。不要猜测答案。`,
        }
        return attachEvidenceState(result, {
          session,
          question: terms,
          toolName: 'keywordSearchNotes',
          strategy: 'keyword-topk',
          attempt,
        })
      }

      const localEvidence = toEvidenceList(rawResults, { getNoteTitle })
      const evidence = session.mapEvidence(localEvidence, {
        sourceTool: 'keywordSearchNotes',
        attemptId: attempt.attemptId,
      })
      let trace = null
      if (typeof getLastTrace === 'function') {
        try { trace = getLastTrace() ?? null } catch { trace = null }
      }
      const result = {
        status: evidence.length ? 'evidence_found' : 'no_evidence',
        terms,
        pathPrefix,
        noteId,
        count: evidence.length,
        evidence,
        trace,
        instruction: buildInstruction(evidence),
        followUpsUsed: session.followUpsUsed,
        maxFollowUps: session.maxFollowUps,
      }
      return attachEvidenceState(result, {
        session,
        question: terms,
        toolName: 'keywordSearchNotes',
        trace,
        strategy: 'keyword-topk',
        attempt,
      })
    },
  })
}
