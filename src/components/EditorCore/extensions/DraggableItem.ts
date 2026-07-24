import { mergeAttributes, Node } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { findWrapping } from '@tiptap/pm/transform'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import Component from '../DragHandleComponent.vue'

export default Node.create({
  name: 'draggableItem',

  group: 'block',

  content: 'block+',

  draggable: true,

  parseHTML() {
    return [
      {
        tag: 'div[data-type="draggable-item"]',
      },
    ]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'draggable-item' }), 0]
  },

  addNodeView() {
    return VueNodeViewRenderer(Component)
  },

  addCommands() {
    return {
      wrapInDraggableItem: () => ({ commands }) => commands.wrapIn(this.name),
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (_transactions, _oldState, newState) => {
          const blockRanges = [] as Array<{ from: number; to: number }>

          newState.doc.descendants((node, pos) => {
            if (node.type.name === 'paragraph' || node.type.name === 'heading') {
              const $pos = newState.doc.resolve(pos)
              if ($pos.parent.type.name !== this.name) {
                blockRanges.push({ from: pos, to: pos + node.nodeSize })
              }
            }
          })

          if (!blockRanges.length) return null

          const transaction = newState.tr
          for (const block of blockRanges.reverse()) {
            const from = transaction.mapping.map(block.from, 1)
            const to = transaction.mapping.map(block.to, -1)
            const range = transaction.doc.resolve(from).blockRange(transaction.doc.resolve(to))
            if (!range || range.parent.type.name === this.name) continue

            const wrapping = findWrapping(range, this.type)
            if (wrapping) transaction.wrap(range, wrapping)
          }

          return transaction.docChanged ? transaction : null
        },
      }),
    ]
  },
})
