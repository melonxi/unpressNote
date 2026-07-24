import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'

const NODE_TYPES = new Set([
  'heading',
  'paragraph',
  'taskItem',
  'listItem',
  'table',
  'codeBlock',
  'blockquote',
  'image',
])

function createNodeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `node-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/**
 * Keeps nodeId in TipTap's schema and allocates one for newly-created blocks.
 * A second pass in NotesDB handles documents created by old app versions.
 */
export const StableNodeId = Extension.create({
  name: 'stableNodeId',

  addOptions() {
    return {
      shouldAllocate: () => true,
    }
  },

  addGlobalAttributes() {
    return [{
      types: [...NODE_TYPES],
      attributes: {
        nodeId: {
          default: null,
          parseHTML: (element) => element.getAttribute('data-node-id') || null,
          renderHTML: (attributes) => attributes.nodeId ? { 'data-node-id': attributes.nodeId } : {},
        },
      },
    }]
  },

  addProseMirrorPlugins() {
    const shouldAllocate = this.options.shouldAllocate
    return [new Plugin({
      appendTransaction(transactions, _oldState, newState) {
        if (!transactions.some((transaction) => transaction.docChanged)) return null
        if (typeof shouldAllocate === 'function' && !shouldAllocate()) return null
        const seen = new Set()
        const transaction = newState.tr
        let changed = false
        newState.doc.descendants((node, position) => {
          if (!NODE_TYPES.has(node.type.name)) return
          const nodeId = typeof node.attrs?.nodeId === 'string' ? node.attrs.nodeId.trim() : ''
          if (nodeId && !seen.has(nodeId)) {
            seen.add(nodeId)
            return
          }
          const replacement = createNodeId()
          seen.add(replacement)
          transaction.setNodeMarkup(position, undefined, { ...node.attrs, nodeId: replacement })
          changed = true
        })
        return changed ? transaction : null
      },
    })]
  },
})
