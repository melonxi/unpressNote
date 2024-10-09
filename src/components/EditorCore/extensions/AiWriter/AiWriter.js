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
      deleteAiWriter: () => ({ commands, state }) => {
        console.info('执行 deleteAiWriter 命令')
        const pos = state.selection.$from.before()
        const node = state.doc.nodeAt(pos)
        if (node && node.type.name === this.name) {
          const result = commands.deleteNode(this.name)
          console.info('deleteAiWriter 命令执行结果:', result)
          return result
        }
        console.warn('未找到 AI 写作助手节点')
        return false
      },
    }
  },
})