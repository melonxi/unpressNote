import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

interface SearchHighlightOptions {
  query: string
  className: string
  activeClassName: string
}

export interface SearchMatch {
  from: number
  to: number
  before: string
  text: string
  after: string
}

export interface SearchHighlightState {
  decorations: DecorationSet
  matches: SearchMatch[]
  query: string
}

export const searchHighlightPluginKey = new PluginKey<SearchHighlightState>('search-highlight')

type SearchDecorationResult = Pick<SearchHighlightState, 'decorations' | 'matches'>

// Helper function to get context around a match
const getMatchContext = (text: string, matchIndex: number, matchLength: number, contextLength = 30) => {
  const start = Math.max(0, matchIndex - contextLength)
  const end = Math.min(text.length, matchIndex + matchLength + contextLength)
  
  return {
    before: text.slice(start, matchIndex),
    text: text.slice(matchIndex, matchIndex + matchLength),
    after: text.slice(matchIndex + matchLength, end)
  }
}

// Move createDecorations outside the extension
const createDecorations = (
  doc: ProseMirrorNode,
  query: string,
  options: SearchHighlightOptions,
): SearchDecorationResult => {
  if (!query) {
    return { decorations: DecorationSet.empty, matches: [] }
  }

  const decorations: Decoration[] = []
  const matches: SearchMatch[] = []
  const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(escapedQuery, 'gi')

  doc.descendants((node, pos) => {
    if (!node.isText) return

    const text = node.text ?? ''
    let match
    while ((match = regex.exec(text)) !== null) {
      const from = pos + match.index
      const to = from + match[0].length
      
      decorations.push(
        Decoration.inline(from, to, {
          class: options.className
        })
      )

      // Store match information
      matches.push({
        from,
        to,
        ...getMatchContext(text, match.index, match[0].length)
      })
    }
  })

  return {
    decorations: DecorationSet.create(doc, decorations),
    matches
  }
}

export const SearchHighlight = Extension.create<SearchHighlightOptions>({
  name: 'searchHighlight',

  addOptions() {
    return {
      query: '',
      className: 'search-highlight',
      activeClassName: 'search-highlight-active'
    }
  },

  addCommands() {
    return {
      updateSearch: (query: string) => ({ editor }) => {
        const { state, dispatch } = editor.view
        const { decorations, matches } = createDecorations(state.doc, query, this.options)
        
        dispatch(state.tr.setMeta('search-highlight', {
          query,
          decorations,
          matches
        }))
        
        return true
      }
    }
  },

  addProseMirrorPlugins() {
    const pluginKey = searchHighlightPluginKey
    const options = this.options

    return [
      new Plugin({
        key: pluginKey,
        state: {
          init() {
            return {
              decorations: DecorationSet.empty,
              matches: [],
              query: ''
            }
          },
          apply(tr, state) {
            if (tr.docChanged) {
              const { decorations, matches } = createDecorations(tr.doc, state.query, options)
              return {
                decorations,
                matches,
                query: state.query
              }
            }

            const meta = tr.getMeta('search-highlight')
            if (meta) {
              return {
                decorations: meta.decorations,
                matches: meta.matches,
                query: meta.query
              }
            }

            return state
          }
        },
        props: {
          decorations(state) {
            return pluginKey.getState(state)?.decorations ?? DecorationSet.empty
          }
        }
      })
    ]
  }
})
