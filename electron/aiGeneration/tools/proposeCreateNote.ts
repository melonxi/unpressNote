// proposeCreateNote：提案式写工具（里程碑 3 第一个 agent 写能力）。
//
// 关键设计：主进程的 agent loop 碰不到笔记数据（noteStore/Dexie 在渲染进程），
// 而且按北极星原则，agent 写入默认是提案。所以这个工具的 execute **不执行任何
// 写入**——只校验、归一化参数，返回一个结构化提案。提案作为 toolResult 流回
// 渲染进程，由确认卡片展示，用户接受后才由渲染侧执行 noteStore.createNote。
//
// 提案结构（渲染侧契约）：
//   { status: 'proposed', proposal: { action: 'createNote', title, content, reason } }

import {
  asRecord,
  type ProposalToolDefinition,
  type ProposalToolFactory,
  type ZodLike,
} from './proposalToolContracts'

export const TOOL_DESCRIPTION = [
  'Propose creating a new note in the user\'s note app.',
  'Use this when the user asks to save, extract, summarize, or organize content into a new note',
  '(e.g. "帮我把这些整理成一篇笔记", "创建一篇关于X的笔记", "把刚才的结论存下来").',
  'This tool does NOT create the note directly. It returns a proposal that the user must',
  'review and approve in the UI before anything is written. After calling it, briefly tell',
  'the user a note proposal is ready for their review; do not claim the note was already created.',
  'Write the note content in Markdown. Do not call this tool for questions or chit-chat.',
].join(' ')

const MAX_TITLE_LENGTH = 100
const MAX_CONTENT_LENGTH = 20000

export interface CreateNoteProposal {
  action: 'createNote'
  title: string
  content: string
  reason: string
}

type CreateNoteToolResult =
  | { status: 'invalid'; instruction: string }
  | { status: 'proposed'; proposal: CreateNoteProposal; instruction: string }

export function normalizeProposalArgs(args: unknown): Omit<CreateNoteProposal, 'action'> {
  const input = asRecord(args)
  const title = String(input.title ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_LENGTH)
  const content = String(input.content ?? '').trim().slice(0, MAX_CONTENT_LENGTH)
  const reason = String(input.reason ?? '').trim().slice(0, 300)
  return { title, content, reason }
}

export function buildProposeCreateNoteTool({ tool, z }: {
  tool: ProposalToolFactory<CreateNoteToolResult>
  z: ZodLike
}): ProposalToolDefinition<CreateNoteToolResult> {
  if (typeof tool !== 'function') {
    throw new Error('buildProposeCreateNoteTool requires a `tool` factory from the ai package')
  }
  if (!z) {
    throw new Error('buildProposeCreateNoteTool requires zod (`z`)')
  }

  const inputSchema = z.object({
    title: z.string().min(1).describe('Short note title in the user\'s language.'),
    content: z.string().min(1).describe('Full note body in Markdown, in the user\'s language.'),
    reason: z.string().optional().describe('One sentence: why this note is being proposed.'),
  })

  return tool({
    description: TOOL_DESCRIPTION,
    inputSchema,
    async execute(args) {
      const { title, content, reason } = normalizeProposalArgs(args)

      if (!title || !content) {
        return {
          status: 'invalid',
          instruction: '提案缺少标题或内容。请补全后重新调用 proposeCreateNote。',
        }
      }

      return {
        status: 'proposed',
        proposal: {
          action: 'createNote',
          title,
          content,
          reason,
        },
        instruction: [
          '笔记创建提案已生成，等待用户在界面上确认。',
          '告诉用户：已准备好一篇笔记草稿（提及标题），请在下方卡片中预览并确认创建。',
          '绝对不要声称笔记已经创建成功。',
        ].join(' '),
      }
    },
  })
}
