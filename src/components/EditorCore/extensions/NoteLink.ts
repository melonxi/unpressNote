import { Mark, mergeAttributes } from '@tiptap/core'
import { Plugin, PluginKey } from 'prosemirror-state'
import type { NoteLinkAttributes } from '@/types/tiptap'

interface NoteLinkOptions {
  HTMLAttributes: Record<string, string>
  openNote: (noteId: string) => void
  getSummary: (noteId: string) => string | Promise<string>
  getTitle: (noteId: string) => string
}

export const NoteLink = Mark.create<NoteLinkOptions>({
  name: 'noteLink',
  inclusive: false,  // 修改这里

  addOptions() {
    return {
      HTMLAttributes: {},
      openNote: () => {},
      getSummary: () => '', // 新增：获取笔记总结的函数
      getTitle: () => '',   // 新增：获取笔记标题的函数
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
            'data-tooltip': attributes['data-tooltip'] || '',
          }
        },
      },
      'data-tooltip': {
        default: null,
        parseHTML: element => element.getAttribute('data-tooltip'),
        renderHTML: attributes => {
          if (!attributes['data-tooltip']) {
            return {}
          }
          return { 'data-tooltip': attributes['data-tooltip'] }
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
      setNoteLink: (attributes: NoteLinkAttributes) => ({ chain }) => {
        return chain().setMark(this.name, attributes).run()
      },
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('noteLink'),
        props: {
          handleClick: () => {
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
