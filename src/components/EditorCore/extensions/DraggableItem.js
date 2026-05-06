import { mergeAttributes, Node } from '@tiptap/core'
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
      wrapInDraggableItem: () => ({ commands }) => {
        return commands.wrapIn(this.name)
      },
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, oldState, newState) => {
          const tr = newState.tr
          let modified = false

          newState.doc.descendants((node, pos) => {
            if (node.type.name === 'paragraph' || node.type.name === 'heading') {
              const $pos = newState.doc.resolve(pos)
              if ($pos.parent.type.name !== 'draggableItem') {
                tr.wrap(tr.mapping.map(pos), tr.mapping.map(pos + node.nodeSize), this.type)
                modified = true
              }
            }
          })

          return modified ? tr : null
        },
      }),
    ]
  },
})
