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
    aiRewrite: {
      startAiRewrite: () => ReturnType
      updateAiRewriteText: (text: string) => ReturnType
      finishAiRewrite: (text: string) => ReturnType
      failAiRewrite: (message: string) => ReturnType
      applyAiRewrite: () => ReturnType
      cancelAiRewrite: () => ReturnType
    }
    aiWriter: {
      setAiWriter: (attributes?: Record<string, unknown>) => ReturnType
      updateAiWriterContent: (position: number, attributes: Record<string, unknown>) => ReturnType
      deleteAiWriter: () => ReturnType
    }
    draggableItem: {
      wrapInDraggableItem: () => ReturnType
    }
  }
}
