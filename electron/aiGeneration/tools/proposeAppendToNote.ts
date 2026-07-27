// proposeAppendToNote：提案式追加工具（里程碑 3 第二个 agent 写能力）。
//
// 与 proposeCreateNote 同一套提案制：execute 不写入，只校验并返回结构化提案，
// 由渲染进程确认卡片展示、用户接受后执行真正的追加。
//
// 关键约束：targetNoteId 必须来自 searchKnowledge 证据里的真实 noteId（agent 先检索
// 定位目标笔记，再提议追加）。渲染侧执行时会再校验笔记是否存在。
//
// 提案结构（渲染侧契约）：
//   { status: 'proposed', proposal: { action: 'appendToNote', targetNoteId, targetNoteTitle, content, reason } }

import {
  asRecord,
  type ProposalToolDefinition,
  type ProposalToolFactory,
  type ZodLike,
} from './proposalToolContracts'

export const TOOL_DESCRIPTION = [
  'Propose appending content to an EXISTING note in the user\'s note app.',
  'Use this when the user asks to add, supplement, or save content into a note that already exists',
  '(e.g. "把这个加到我的X笔记里", "补充到那篇笔记", "在X笔记里记一下Y").',
  'IMPORTANT: targetNoteId must be a real noteId taken from searchKnowledge evidence.',
  'If you have not located the target note yet, call searchKnowledge first to find it.',
  'This tool does NOT modify the note directly. It returns a proposal that the user must',
  'review and approve in the UI. After calling it, briefly tell the user an append proposal',
  'is ready for review; do not claim the content was already added.',
  'Write the content in Markdown. Do not call this tool to create brand-new notes',
  '(use proposeCreateNote for that).',
].join(' ')

const MAX_CONTENT_LENGTH = 20000

export interface AppendNoteProposal {
  action: 'appendToNote'
  targetNoteId: string
  targetNoteTitle: string
  title: string
  content: string
  reason: string
}

type AppendNoteToolResult =
  | { status: 'invalid'; instruction: string }
  | { status: 'proposed'; proposal: AppendNoteProposal; instruction: string }

export function normalizeAppendArgs(args: unknown): Omit<AppendNoteProposal, 'action' | 'title'> {
  const input = asRecord(args)
  const targetNoteId = String(input.targetNoteId ?? '').trim()
  const targetNoteTitle = String(input.targetNoteTitle ?? '').replace(/\s+/g, ' ').trim().slice(0, 100)
  const content = String(input.content ?? '').trim().slice(0, MAX_CONTENT_LENGTH)
  const reason = String(input.reason ?? '').trim().slice(0, 300)
  return { targetNoteId, targetNoteTitle, content, reason }
}

export function buildProposeAppendToNoteTool({ tool, z, isTargetAuthorized = undefined }: {
  tool: ProposalToolFactory<AppendNoteToolResult>
  z: ZodLike
  isTargetAuthorized?: (noteId: string) => boolean
}): ProposalToolDefinition<AppendNoteToolResult> {
  if (typeof tool !== 'function') {
    throw new Error('buildProposeAppendToNoteTool requires a `tool` factory from the ai package')
  }
  if (!z) {
    throw new Error('buildProposeAppendToNoteTool requires zod (`z`)')
  }

  const inputSchema = z.object({
    targetNoteId: z.string().min(1).describe('The real noteId of the target note, taken from searchKnowledge evidence.'),
    targetNoteTitle: z.string().optional().describe('The target note title, for display in the confirmation card.'),
    content: z.string().min(1).describe('The content to append, in Markdown, in the user\'s language.'),
    reason: z.string().optional().describe('One sentence: why appending to this note.'),
  })

  return tool({
    description: TOOL_DESCRIPTION,
    inputSchema,
    async execute(args) {
      const { targetNoteId, targetNoteTitle, content, reason } = normalizeAppendArgs(args)

      if (!targetNoteId || !content) {
        return {
          status: 'invalid',
          instruction: '提案缺少 targetNoteId 或 content。若尚未定位目标笔记，先调用 searchKnowledge 从证据里取真实 noteId，再重新调用 proposeAppendToNote。',
        }
      }
      if (isTargetAuthorized && !isTargetAuthorized(targetNoteId)) {
        return {
          status: 'invalid',
          instruction: 'targetNoteId 不在当前请求作用域内，也未由本次请求的知识证据授权。请先用 searchKnowledge 定位真实目标笔记；不要改用全库或臆造的 noteId。',
        }
      }

      return {
        status: 'proposed',
        proposal: {
          action: 'appendToNote',
          targetNoteId,
          targetNoteTitle,
          // 复用确认卡片的 title 字段展示目标
          title: targetNoteTitle ? `追加到《${targetNoteTitle}》` : '追加到已有笔记',
          content,
          reason,
        },
        instruction: [
          '追加提案已生成，等待用户在界面上确认。',
          '告诉用户：已准备好要追加的内容（提及目标笔记），请在下方卡片中预览并确认。',
          '绝对不要声称内容已经追加成功。',
        ].join(' '),
      }
    },
  })
}
