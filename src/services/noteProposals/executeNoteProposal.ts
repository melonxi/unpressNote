import type { JSONContent } from '@tiptap/core'

export type NoteDocument = JSONContent

export interface NoteProposal {
  action?: string
  title?: string
  content?: string
  targetNoteId?: string
  originalText?: string
}

export interface ProposalNoteStore {
  noteTreeMap: Record<string, unknown>
  createNote(parentId: string | null, title: string): Promise<string>
  getNoteContent(noteId: string): Promise<NoteDocument | null | undefined>
  updateNoteInEditor(noteId: string, field: 'content', content: NoteDocument): Promise<void>
}

export type MarkdownToTipTapJson = (markdown: string) => Promise<NoteDocument>

export type ProposalBlockRange =
  | { status: 'ok'; start: number; end: number }
  | { status: 'not_found' }
  | { status: 'ambiguous'; count: number }

export interface ExecuteNoteProposalOptions {
  proposal?: NoteProposal | null
  noteStore?: ProposalNoteStore | null
  markdownToTipTapJson?: MarkdownToTipTapJson
  findBlockRange?: (document: unknown, originalText: unknown) => ProposalBlockRange
}

function contentBlocks(document: NoteDocument | null | undefined): NoteDocument[] {
  return Array.isArray(document?.content) ? document.content : []
}

async function defaultMarkdownToTipTapJson(markdown: string): Promise<NoteDocument> {
  const { markdownToHtml, htmlToJson } = await import('@/utils/editor')
  return htmlToJson(markdownToHtml(String(markdown ?? '')))
}

export async function executeNoteProposal({
  proposal,
  noteStore,
  markdownToTipTapJson = defaultMarkdownToTipTapJson,
  findBlockRange,
}: ExecuteNoteProposalOptions = {}): Promise<string> {
  if (!proposal || !noteStore) throw new Error('proposal and noteStore are required')

  if (proposal.action === 'createNote') {
    const noteId = await noteStore.createNote(null, proposal.title || '新笔记')
    if (proposal.content) {
      const content = await markdownToTipTapJson(proposal.content)
      await noteStore.updateNoteInEditor(noteId, 'content', content)
    }
    return noteId
  }

  const targetNoteId = String(proposal.targetNoteId || '')
  if (!targetNoteId || !noteStore.noteTreeMap[targetNoteId]) {
    throw new Error('目标笔记不存在（可能已被删除）')
  }
  const existing = await noteStore.getNoteContent(targetNoteId)
  const fragment = await markdownToTipTapJson(proposal.content ?? '')

  if (proposal.action === 'appendToNote') {
    await noteStore.updateNoteInEditor(targetNoteId, 'content', {
      ...(existing || { type: 'doc' }),
      type: 'doc',
      content: [
        ...contentBlocks(existing),
        ...contentBlocks(fragment),
      ],
    })
    return targetNoteId
  }

  if (proposal.action === 'editNote') {
    const matcher = findBlockRange || (await import('@/rag/editing/blockMatch')).findBlockRange
    const match = matcher(existing, proposal.originalText)
    if (match.status === 'not_found') {
      throw new Error('未能在笔记中定位要修改的原文（内容可能已被编辑过），请手动修改')
    }
    if (match.status === 'ambiguous') {
      throw new Error(`要修改的原文在笔记中出现 ${match.count} 处，无法确定目标位置，请手动修改`)
    }
    const blocks = contentBlocks(existing)
    await noteStore.updateNoteInEditor(targetNoteId, 'content', {
      ...(existing || { type: 'doc' }),
      type: 'doc',
      content: [
        ...blocks.slice(0, match.start),
        ...contentBlocks(fragment),
        ...blocks.slice(match.end + 1),
      ],
    })
    return targetNoteId
  }

  throw new Error(`不支持的提案类型：${proposal.action}`)
}
