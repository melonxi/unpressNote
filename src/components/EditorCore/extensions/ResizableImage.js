import { mergeAttributes, Node } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import Image from '@tiptap/extension-image'
import ImageComponent from '../ImageComponent.vue'

export default Image.extend({
  name: 'resizableImage', // 这个名称很重要

  addAttributes() {
    return {
      ...Image.config.addAttributes(),
      width: {
        default: '100%',
        renderHTML: attributes => {
          return {
            width: attributes.width,
          }
        },
      },
      height: {
        default: 'auto',
        renderHTML: attributes => {
          return {
            height: attributes.height,
          }
        },
      },
    }
  },

  addCommands() {
    return {
      ...Image.config.addCommands(),
      setImageSize: attributes => ({ tr, dispatch }) => {
        const { selection } = tr
        const node = tr.doc.nodeAt(selection.from)

        if (node && node.type === this.type) {
          tr.setNodeMarkup(selection.from, null, {
            ...node.attrs,
            ...attributes,
          })
          return dispatch ? dispatch(tr) : true
        }

        return false
      },
    }
  },

  addNodeView() {
    return VueNodeViewRenderer(ImageComponent)
  },
})