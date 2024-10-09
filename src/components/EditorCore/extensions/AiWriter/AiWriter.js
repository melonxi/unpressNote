import { Node } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import AiWriterView from '../../AiWriterView.vue'

export const AiWriter = Node.create({
  name: 'aiWriter',

  group: 'block',

  atom: true,

  addAttributes() {
    return {
      // Add any attributes you need for the AI writer
    }
  },

  parseHTML() {
    return [
      {
        tag: 'ai-writer',
      },
    ]
  },

  renderHTML({ HTMLAttributes }) {
    return ['ai-writer', HTMLAttributes]
  },

  addNodeView() {
    return VueNodeViewRenderer(AiWriterView)
  },

  addCommands() {
    return {
      setAiWriter: () => ({ commands }) => {
        return commands.insertContent({
          type: this.name,
          attrs: {},
        })
      },
    }
  },
})