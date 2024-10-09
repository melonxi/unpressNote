import { Extension } from '@tiptap/core'
import Suggestion from '@tiptap/suggestion'
import { createSuggestion } from './SuggestionManager'

export const slashItems = [
  {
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
  // ... 其他项目
]

export const SlashCommands = Extension.create({
  name: 'slashCommands',

  addOptions() {
    return {
      suggestion: {
        ...createSuggestion(
          ({ query }) => {
            return slashItems
              .filter(item => item.title.toLowerCase().startsWith(query.toLowerCase()))
              .slice(0, 10)
          },
          ({ editor, range, props }) => {
            props.command({ editor, range })
          },
          '/'
        ),
        // Add a unique key for this suggestion instance
        key: 'slashCommandsSuggestion',
      },
    }
  },

  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        ...this.options.suggestion,
      }),
    ]
  },
})