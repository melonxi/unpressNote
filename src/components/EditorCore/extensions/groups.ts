import { useNoteStore } from '@/store'
import { pinyin } from 'pinyin-pro'
import type { Editor, Range } from '@tiptap/core'

type SlashCommandName =
  | 'aiWriter'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'insertTable'
  | 'blockquote'
  | 'codeBlock'
  | 'horizontalRule'
  | 'createSubdocument'

interface SlashCommandContext {
  editor: Editor
  range: Range
}

interface RawSlashCommand {
  name: SlashCommandName
  title: string
  command: (context: SlashCommandContext) => void | Promise<void>
}

interface CommandAlias {
  text: string
  pinyin: string
  firstLetters: string
}

export interface SlashCommand extends RawSlashCommand {
  aliases: string[]
  pinyinStr: string
  pinyinFirstLetters: string
  aliasesPinyin: CommandAlias[]
}

interface SlashCommandGroup {
  name: string
  title: string
  commands: SlashCommand[]
}

const rawGroups: Array<Omit<SlashCommandGroup, 'commands'> & { commands: RawSlashCommand[] }> = [
  {
    name: 'format',
    title: '格式',
    commands: [
      {
        name: 'aiWriter',
        title: 'AI 助手',
        command: ({ editor, range }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .setAiWriter()
            .run()
        },
      },
      {
        name: 'heading1',
        title: '标题 1',
        command: ({ editor, range }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .setNode('heading', { level: 1 })
            .run()
        },
      },
      {
        name: 'heading2',
        title: '标题 2',
        command: ({ editor, range }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .setNode('heading', { level: 2 })
            .run()
        },
      },
      {
        name: 'heading3',
        title: '标题 3',
        command: ({ editor, range }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .setNode('heading', { level: 3 })
            .run()
        },
      },
      {
        name: 'bulletList',
        title: '无序列表',
        command: ({ editor, range }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .toggleBulletList()
            .run()
        },
      },
      {
        name: 'orderedList',
        title: '有序列表',
        command: ({ editor, range }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .toggleOrderedList()
            .run()
        },
      },
      {
        name: 'taskList',
        title: '任务列表',
        command: ({ editor, range }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .toggleTaskList()
            .run()
        },
      },
      {
        name: 'insertTable',
        title: '插入表格',
        command: ({ editor, range }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
            .run()
        },
      },
      {
        name: 'blockquote',
        title: '引用',
        command: ({ editor, range }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .toggleBlockquote()
            .run()
        },
      },
      {
        name: 'codeBlock',
        title: '代码块',
        command: ({ editor, range }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .setCodeBlock()
            .run()
        },
      },
      
      {
        name: 'horizontalRule',
        title: '水平线',
        command: ({ editor, range }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .setHorizontalRule()
            .run()
        },
      },
      {
        name: 'createSubdocument',
        title: '创建子文档',
        command: async ({ editor, range }) => {
          const noteStore = useNoteStore()
          const currentNoteId = noteStore.currentNoteId

          if (currentNoteId) {
            try {
              const newNoteId = await noteStore.createNote(currentNoteId, '新子文档')
              const newNote = noteStore.noteTreeMap[newNoteId]
              if (!newNote) throw new Error('新建子文档后未找到笔记')
              // 删除 "/子文档" 后，标题从 range.from 开始插入。
              // v3 的位置映射更严格，不能用删除前捕获的 selection.from 手算选区，
              // 必须以删除起点 range.from 为锚：标题占据 [range.from, range.from + title.length]。
              const anchor = range.from
              const titleLen = newNote.title.length
              editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContentAt(anchor, newNote.title)
                .setTextSelection({ from: anchor, to: anchor + titleLen })
                .setNoteLink({ noteId: newNote.id, title: newNote.title })
                .setTextSelection(anchor + titleLen)
                .unsetMark('noteLink')
                .run()
            } catch (error) {
              console.error('Failed to create subdocument:', error)
            }
          }
        },
      },
    ],
  },
  // 可以添加更多组...
]

// 命令别名映射
const COMMAND_ALIASES: Record<SlashCommandName, string[]> = {
  'heading1': ['h1', '一级标题', '大标题'],
  'heading2': ['h2', '二级标题'],
  'heading3': ['h3', '三级标题'],
  'bulletList': ['ul', '无序列表', '项目符号'],
  'orderedList': ['ol', '有序列表', '数字列表'],
  'taskList': ['todo', '待办', '任务'],
  'codeBlock': ['code', '代码'],
  'blockquote': ['quote', '引用块'],
  'horizontalRule': ['hr', '分割线'],
  'createSubdocument': ['sub', '子文档', '新建文档'],
  'aiWriter': ['ai', '智能助手', '写作助手'],
  'insertTable': ['table', '插入表格', '表格'],
}

// 处理命令，添加拼音和别名
const processedGroups: SlashCommandGroup[] = rawGroups.map(group => ({
  ...group,
  commands: group.commands.map(command => ({
    ...command,
    aliases: COMMAND_ALIASES[command.name] || [],
    pinyinStr: pinyin(command.title, { toneType: 'none', type: 'string' }).toLowerCase(),
    pinyinFirstLetters: pinyin(command.title, { pattern: 'first', toneType: 'none', type: 'string' }).toLowerCase(),
    // 为别名也生成拼音
    aliasesPinyin: (COMMAND_ALIASES[command.name] || []).map(alias => ({
      text: alias,
      pinyin: pinyin(alias, { toneType: 'none', type: 'string' }).toLowerCase(),
      firstLetters: pinyin(alias, { pattern: 'first', toneType: 'none', type: 'string' }).toLowerCase(),
    }))
  }))
}))

export const GROUPS = processedGroups
