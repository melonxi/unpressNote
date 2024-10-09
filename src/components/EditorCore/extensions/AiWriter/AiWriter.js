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
      deleteAiWriter: () => ({ state, dispatch }) => {
        console.info('执行 deleteAiWriter 命令')
        const { $from, $to } = state.selection
        const range = $from.blockRange($to)

        if (!range) return false

        const nodePos = range.start
        const node = state.doc.nodeAt(nodePos)

        if (node && node.type.name === this.name) {
          if (dispatch) {
            const tr = state.tr.delete(nodePos, nodePos + node.nodeSize)
            dispatch(tr)
          }
          return true
        }

        return false
      },
    }
  },
})