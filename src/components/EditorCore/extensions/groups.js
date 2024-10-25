import { useNoteStore } from '@/store'

export const GROUPS = [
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
              const start = editor.state.selection.from
              editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent(newNote.title)
                .setTextSelection({ from: start-1, to: start + newNote.title.length })
                .setNoteLink({ noteId: newNote.id, title: newNote.title })
                .setTextSelection(start + newNote.title.length)
                .unsetAllMarks()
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
