import '@tiptap/core'

export interface NoteLinkAttributes {
  noteId: string
  title?: string
  'data-tooltip'?: string
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    noteLink: {
      setNoteLink: (attributes: NoteLinkAttributes) => ReturnType
    }
    searchHighlight: {
      updateSearch: (query: string) => ReturnType
    }
  }
}
