import { Extension, type Editor, type Range } from '@tiptap/core'
import Suggestion from '@tiptap/suggestion'

export interface SlashCommand {
  title: string
  command: (props: { editor: Editor; range: Range }) => void
}

interface SlashCommandSuggestionProps {
  editor: Editor
  range: Range
  props: SlashCommand
}

export default Extension.create({
  name: 'commands',

  addOptions() {
    return {
      suggestion: {
        char: '/',
        command: ({ editor, range, props }: SlashCommandSuggestionProps) => {
          props.command({ editor, range })
        },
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
