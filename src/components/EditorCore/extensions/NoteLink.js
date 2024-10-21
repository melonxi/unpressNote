import { Mark, mergeAttributes } from '@tiptap/core'
import { Plugin, PluginKey } from 'prosemirror-state'

export const NoteLink = Mark.create({
  name: 'noteLink',

  addOptions() {
    return {
      HTMLAttributes: {},
      openNote: () => {},
    }
  },

  addAttributes() {
    return {
      noteId: {
        default: null,
        parseHTML: element => element.getAttribute('data-note-id'),
        renderHTML: attributes => {
          if (!attributes.noteId) {
            return {}
          }
          return {
            'data-note-id': attributes.noteId,
          }
        },
      },
      title: {
        default: null,
        parseHTML: element => element.getAttribute('data-note-title'),
        renderHTML: attributes => {
          if (!attributes.title) {
            return {}
          }
          return {
            'data-note-title': attributes.title,
          }
        },
      },
    }
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-note-id]',
      },
    ]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes), 0]
  },

  addCommands() {
    return {
      setNoteLink: attributes => ({ chain }) => {
        return chain().setMark(this.name, attributes).run()
      },
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('noteLink'),
        props: {
          handleClick: (view, pos, event) => {
            const { state } = view
            const { schema } = state
            const attrs = this.editor.getAttributes('noteLink')

            if (attrs.noteId) {
              this.options.openNote(attrs.noteId)
              return true
            }

            return false
          },
        },
      }),
    ]
  },
})
