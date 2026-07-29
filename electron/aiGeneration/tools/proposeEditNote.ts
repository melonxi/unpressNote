// proposeEditNote：提案式编辑工具（里程碑 6 切片 A —— 从"追加"到"能改"的关键一跳）。
//
// 与 proposeCreateNote / proposeAppendToNote 同一套提案制：execute 不写入，
// 只校验并返回结构化提案，由渲染进程确认卡片展示前后 diff、用户接受后执行替换。
//
// 定位锚点：originalText —— agent 从 searchKnowledge/getContext 证据 content 里逐字摘出的连续原文。
// 渲染侧用与 chunker 一致的文本形态在笔记顶层 block 上做唯一匹配（blockMatch），
// 匹配失败或多处命中都会拒绝执行并提示用户手动改。因此这里要求 agent 摘取
// 足够长且逐字的原文，不要自行改写或加省略号。
//
// 提案结构（渲染侧契约）：
//   { status: 'proposed', proposal: { action: 'editNote', targetNoteId, targetNoteTitle,
//     originalText, content: <newText>, reason } }

import {
  asRecord,
  type ProposalToolDefinition,
  type ProposalToolFactory,
  type ZodLike,
} from './proposalToolContracts'

export const TOOL_DESCRIPTION = [
  'Propose EDITING an existing note: replace one paragraph/section with revised content.',
  'Use this when the user asks to modify, correct, rewrite, or update content that ALREADY EXISTS',
  'in a note (e.g. "把X笔记里那段改成...", "修正笔记里关于X的说法", "更新过时的结论").',
  'IMPORTANT: targetNoteId must be a real noteId taken from searchKnowledge evidence,',
  'and originalText must be copied VERBATIM as a contiguous span from searchKnowledge or getContext evidence content',
  '(do NOT paraphrase, do NOT add ellipsis, do NOT include the leading "#" heading context lines).',
  'originalText is used to locate the exact paragraphs in the note; if it does not match the note',
  'text exactly, the edit cannot be applied. newText is the full replacement in Markdown.',
  'This tool does NOT modify the note directly. It returns a proposal with a before/after diff',
  'that the user must review and approve in the UI. After calling it, briefly tell the user an',
  'edit proposal is ready for review; do not claim the note was already modified.',
  'To ADD new content without changing existing text, use proposeAppendToNote instead.',
].join(' ')

const MAX_ORIGINAL_LENGTH = 4000
const MAX_CONTENT_LENGTH = 20000

export interface EditNoteProposal {
  action: 'editNote'
  targetNoteId: string
  targetNoteTitle: string
  title: string
  originalText: string
  content: string
  reason: string
}

type EditNoteToolResult =
  | { status: 'invalid'; instruction: string }
  | { status: 'proposed'; proposal: EditNoteProposal; instruction: string }

export function normalizeEditArgs(args: unknown): Omit<EditNoteProposal, 'action' | 'title' | 'content'> & { newText: string } {
  const input = asRecord(args)
  const targetNoteId = String(input.targetNoteId ?? '').trim()
  const targetNoteTitle = String(input.targetNoteTitle ?? '').replace(/\s+/g, ' ').trim().slice(0, 100)
  // originalText / newText 保留内部空白（匹配和 diff 都需要原样），只修剪首尾。
  const originalText = String(input.originalText ?? '').trim().slice(0, MAX_ORIGINAL_LENGTH)
  const newText = String(input.newText ?? '').trim().slice(0, MAX_CONTENT_LENGTH)
  const reason = String(input.reason ?? '').trim().slice(0, 300)
  return { targetNoteId, targetNoteTitle, originalText, newText, reason }
}

export function buildProposeEditNoteTool({
  tool,
  z,
  isTargetAuthorized = undefined,
  isOriginalTextAuthorized = undefined,
}: {
  tool: ProposalToolFactory<EditNoteToolResult>
  z: ZodLike
  isTargetAuthorized?: (noteId: string) => boolean
  isOriginalTextAuthorized?: (noteId: string, originalText: string) => boolean
}): ProposalToolDefinition<EditNoteToolResult> {
  if (typeof tool !== 'function') {
    throw new Error('buildProposeEditNoteTool requires a `tool` factory from the ai package')
  }
  if (!z) {
    throw new Error('buildProposeEditNoteTool requires zod (`z`)')
  }

  const inputSchema = z.object({
    targetNoteId: z.string().min(1).describe('The real noteId of the target note, taken from searchKnowledge evidence.'),
    targetNoteTitle: z.string().optional().describe('The target note title, for display in the confirmation card.'),
    originalText: z.string().min(1).describe('The exact text to replace, copied verbatim as a contiguous span from searchKnowledge or getContext evidence content. No paraphrasing, no ellipsis, no leading "#" heading context lines.'),
    newText: z.string().min(1).describe('The full replacement content, in Markdown, in the user\'s language.'),
    reason: z.string().optional().describe('One sentence: why this edit.'),
  })

  return tool({
    description: TOOL_DESCRIPTION,
    inputSchema,
    async execute(args) {
      const { targetNoteId, targetNoteTitle, originalText, newText, reason } = normalizeEditArgs(args)

      if (!targetNoteId || !originalText || !newText) {
        return {
          status: 'invalid',
          instruction: '提案缺少 targetNoteId、originalText 或 newText。若尚未定位目标笔记，先调用 searchKnowledge 取得真实 noteId。若原文很可能在已命中锚点附近，调用 getContext；若位于非相邻章节，使用真实 noteId 做聚焦的 searchKnowledge。最后从返回 evidence 中逐字复制 originalText。',
        }
      }

      if (originalText === newText) {
        return {
          status: 'invalid',
          instruction: 'originalText 与 newText 完全相同，没有实际修改。请让 newText 体现修改后的内容，或者放弃本次编辑。',
        }
      }
      if (isTargetAuthorized && !isTargetAuthorized(targetNoteId)) {
        return {
          status: 'invalid',
          instruction: 'targetNoteId 不在当前请求作用域内，也未由本次请求的知识证据授权。请先用 searchKnowledge 定位真实目标笔记。',
        }
      }
      if (isOriginalTextAuthorized && !isOriginalTextAuthorized(targetNoteId, originalText)) {
        return {
          status: 'invalid',
          instruction: 'originalText 不是本次请求中该笔记已返回 evidence 的连续原文。若目标原文在现有锚点附近，调用 getContext；若位于非相邻章节，使用真实 noteId 做聚焦的 searchKnowledge。然后从新 evidence 中逐字复制要替换的原文。',
        }
      }

      return {
        status: 'proposed',
        proposal: {
          action: 'editNote',
          targetNoteId,
          targetNoteTitle,
          // 复用确认卡片的 title 字段展示目标
          title: targetNoteTitle ? `编辑《${targetNoteTitle}》` : '编辑已有笔记',
          originalText,
          content: newText,
          reason,
        },
        instruction: [
          '编辑提案已生成，等待用户在界面上确认。',
          '告诉用户：已准备好修改内容（提及目标笔记），请在下方卡片中预览前后 diff 并确认。',
          '绝对不要声称笔记已经修改成功。',
        ].join(' '),
      }
    },
  })
}
