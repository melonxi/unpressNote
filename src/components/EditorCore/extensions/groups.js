export const GROUPS = [
  {
    name: 'format',
    title: '格式',
    commands: [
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
      // 添加更多命令...
      {
        name: 'aiWriter',
        title: 'AI 写作助手',
        command: ({ editor, range }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .setAiWriter()
            .run()
        },
      },
    ],
  },
  // 添加更多组...
]