import type { ChatMessage } from '@/types/ipc'

const PREVIEW_MAX_CHARS = 120

export interface EvidenceMetadata {
  noteId?: unknown
  noteTitle?: unknown
  source?: unknown
  chunkId?: unknown
  chunkIndex?: unknown
  headingPath?: unknown
  blockType?: unknown
  contentHash?: unknown
}

export interface RetrievalDocument {
  pageContent: string
  metadata?: EvidenceMetadata
}

/*
 * chunkIndex / blockType / contentHash / score are chunk-store details that the
 * agentic tool contract (schemaVersion 3) does not expose. Evidence rebuilt from
 * a tool observation carries everything the citation UI needs and omits these.
 */
export interface EvidenceItem {
  citationId: number
  noteId: string
  chunkId: string
  chunkIndex?: number
  headingPath: string[]
  headingLabel: string
  blockType?: string
  contentHash?: string
  noteTitle: string
  score?: number
  preview: string
  content: string
}

export interface GroundedMessagesOptions {
  history?: ChatMessage[]
  question: string
  evidence: EvidenceItem[]
}

function compactText(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function truncatePreview(text: string, maxChars = PREVIEW_MAX_CHARS): string {
  const compact = compactText(text)
  return compact.length <= maxChars ? compact : `${compact.slice(0, maxChars - 1)}...`
}

function normalizeHeadingPath(headingPath: unknown): string[] {
  if (!headingPath) return []
  if (Array.isArray(headingPath)) return headingPath.filter(Boolean).map(String)
  if (typeof headingPath !== 'object' || !(Symbol.iterator in headingPath)) return []
  return Array.from(headingPath as Iterable<unknown>).filter(Boolean).map(String)
}

function isRetrievalDocument(value: unknown): value is RetrievalDocument {
  return Boolean(value)
    && typeof value === 'object'
    && typeof (value as { pageContent?: unknown }).pageContent === 'string'
}

function isRetrievalResult(value: unknown): value is [RetrievalDocument, unknown] {
  return Array.isArray(value) && value.length === 2 && isRetrievalDocument(value[0])
}

/*
 * 标题按「当前笔记树 → 建索引时记下的标题 → Unknown Note」取。主进程拿不到
 * 笔记树时 getNoteTitle 会返回空串，这时索引里的 source 就是唯一能显示的标题，
 * 缺了它整份证据都会显示成 Unknown Note。
 */
export function toEvidenceList(
  results: unknown,
  { getNoteTitle = (_noteId: string) => '' }: { getNoteTitle?: (noteId: string) => string } = {},
): EvidenceItem[] {
  if (!Array.isArray(results)) return []

  return results
    .filter(isRetrievalResult)
    .map(([document, score], index) => {
      const metadata = document.metadata ?? {}
      const noteId = String(metadata.noteId ?? '')
      const headingPath = normalizeHeadingPath(metadata.headingPath)
      const numericScore = Number(score)
      return {
        citationId: index + 1,
        noteId,
        chunkId: String(metadata.chunkId ?? `${noteId}::${metadata.chunkIndex ?? index}`),
        chunkIndex: Number.isFinite(metadata.chunkIndex) ? Number(metadata.chunkIndex) : index,
        headingPath,
        headingLabel: headingPath.join(' / '),
        blockType: String(metadata.blockType ?? ''),
        contentHash: String(metadata.contentHash ?? ''),
        noteTitle: getNoteTitle(noteId)
          || compactText(metadata.noteTitle)
          || compactText(metadata.source)
          || 'Unknown Note',
        score: Number.isFinite(numericScore) ? numericScore : 0,
        preview: truncatePreview(document.pageContent),
        content: document.pageContent,
      }
    })
}

export function buildEvidenceContext(evidence: readonly EvidenceItem[]): string {
  return evidence.map((item) => {
    const heading = item.headingLabel ? ` / ${item.headingLabel}` : ''
    return [
      `[${item.citationId}] ${item.noteTitle}${heading}`,
      `noteId: ${item.noteId}`,
      `chunkId: ${item.chunkId}`,
      `content: ${item.content}`,
    ].join('\n')
  }).join('\n\n')
}

export function buildGroundedMessages({
  history = [],
  question,
  evidence,
}: GroundedMessagesOptions): ChatMessage[] {
  const evidenceContext = buildEvidenceContext(evidence)
  const systemMessage: ChatMessage = {
    role: 'system',
    content: [
      '你是一个个人知识库 RAG 助手。',
      '你只能基于下面编号证据回答用户问题，不能把证据外的信息当作事实。',
      '必须在关键结论后使用引用编号，例如 [1] 或 [1][3]。',
      '只能引用下面证据里的有效 citationId，并且必须用方括号格式；不要用 ①/②、项目序号、笔记名或 chunkId 代替 citationId。',
      '引用必须直接支撑同一句里的关键事实或同一条 claim；不要引用只是主题相关但不直接支撑该句的证据。',
      '如果某个关键事实没有直接支撑它的证据，就删掉这个事实或说明证据不足，不要硬挂引用。',
      '如果证据不足，请直接说明“我不知道”，并简短说明缺少什么证据。',
      '',
      '证据：',
      evidenceContext || '无可用证据。',
    ].join('\n'),
  }

  return [...history, systemMessage, { role: 'user', content: question }]
}

export function parseCitationMarkers(text: unknown): number[] {
  const ids: number[] = []
  const seen = new Set<number>()
  const pattern = /\[(\d+)\]/g
  let match: RegExpExecArray | null
  const prose = String(text ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')

  while ((match = pattern.exec(prose)) !== null) {
    const id = Number(match[1])
    if (!Number.isFinite(id) || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }

  return ids
}

export function validateCitations(answer: unknown, evidence: readonly EvidenceItem[]) {
  const citationIds = parseCitationMarkers(answer)
  const byId = new Map(evidence.map((item) => [item.citationId, item]))
  const usedCitations = citationIds
    .map((id) => byId.get(id))
    .filter((item): item is EvidenceItem => Boolean(item))
  const invalidCitationIds = citationIds.filter((id) => !byId.has(id))

  return { citationIds, usedCitations, invalidCitationIds }
}
