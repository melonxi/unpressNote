import { stableContentHash } from '../chunking/tiptapChunker.js'
import {
  extractPlainText,
  normalizeWhitespace,
  renderList,
  renderTable,
} from '../chunking/tiptapChunker.js'
import { isStableBlockNode, normalizeNodeId } from './stableNodeIds.js'

export const NODE_INDEX_SCHEMA_VERSION = 1

function renderNodeText(node) {
  switch (node?.type) {
    case 'codeBlock':
      return extractPlainText(node).trim()
    case 'table':
      return normalizeWhitespace(renderTable(node))
    case 'bulletList':
      return normalizeWhitespace(renderList(node, false))
    case 'orderedList':
      return normalizeWhitespace(renderList(node, true))
    case 'image':
      return normalizeWhitespace([node.attrs?.alt, node.attrs?.title].filter(Boolean).join(' '))
    default:
      return normalizeWhitespace(extractPlainText(node))
  }
}

function updateHeadingPath(path, node) {
  const level = Math.max(1, Math.min(Number(node.attrs?.level) || 1, 6))
  const text = renderNodeText(node)
  if (!text) return path
  const next = [...path]
  next.length = level - 1
  while (next.length < level - 1) next.push('')
  next.push(text)
  return next
}

function indexKey(noteId, nodeId) {
  return `${String(noteId)}\u0000${String(nodeId)}`
}

/**
 * Converts a TipTap document into deterministic, rebuildable records. Only
 * stable block nodes are records; inline marks such as links stay with their
 * containing block so an inline edit cannot create an ambiguous citation.
 */
export function buildNodeRecords({
  noteId,
  document,
  noteTitle = '',
  updatedAt = null,
  isInKnowledgeBase = false,
  isTrash = false,
} = {}) {
  if (!noteId || !document || typeof document !== 'object') return []
  const records = []

  function visit(node, path = [], parentNodeId = null, headingPath = []) {
    if (!node || typeof node !== 'object') return
    const nodeId = isStableBlockNode(node) ? normalizeNodeId(node.attrs?.nodeId) : ''
    const text = nodeId ? renderNodeText(node) : ''
    const nextHeadingPath = node.type === 'heading'
      ? updateHeadingPath(headingPath, node)
      : headingPath
    const recordParentId = nodeId || parentNodeId

    if (nodeId) {
      records.push({
        schemaVersion: NODE_INDEX_SCHEMA_VERSION,
        key: indexKey(noteId, nodeId),
        noteId: String(noteId),
        nodeId,
        nodeType: node.type,
        parentNodeId: parentNodeId || null,
        path: [...path],
        headingPath: [...nextHeadingPath],
        text,
        preview: text.replace(/\s+/g, ' ').trim().slice(0, 240),
        taskChecked: node.type === 'taskItem' ? Boolean(node.attrs?.checked) : null,
        contentHash: stableContentHash(text || JSON.stringify(node.attrs || {})),
        noteTitle: String(noteTitle || noteId),
        updatedAt: updatedAt || null,
        isInKnowledgeBase: Boolean(isInKnowledgeBase),
        isTrash: Boolean(isTrash),
      })
    }

    let siblingHeadingPath = nextHeadingPath
    for (const [index, child] of (Array.isArray(node.content) ? node.content : []).entries()) {
      const returnedHeadingPath = visit(
        child,
        [...path, 'content', index],
        recordParentId,
        node.type === 'doc' ? siblingHeadingPath : nextHeadingPath,
      )
      // Heading state is document-order state. Nested block contents use the
      // parent's current breadcrumb and must not change later top-level nodes.
      if (node.type === 'doc') siblingHeadingPath = returnedHeadingPath
    }
    return node.type === 'doc' ? siblingHeadingPath : nextHeadingPath
  }

  visit(document)
  return records
}

export function toNodeCatalogSnapshot(records = []) {
  return (Array.isArray(records) ? records : [])
    .filter((record) => record && record.nodeId && record.noteId)
    .map((record) => ({
      schemaVersion: NODE_INDEX_SCHEMA_VERSION,
      noteId: String(record.noteId),
      noteTitle: String(record.noteTitle || record.noteId),
      nodeId: String(record.nodeId),
      nodeType: String(record.nodeType || ''),
      parentNodeId: record.parentNodeId ? String(record.parentNodeId) : null,
      headingPath: Array.isArray(record.headingPath) ? [...record.headingPath] : [],
      text: String(record.text || ''),
      preview: String(record.preview || ''),
      taskChecked: typeof record.taskChecked === 'boolean' ? record.taskChecked : null,
      contentHash: String(record.contentHash || ''),
      updatedAt: record.updatedAt || null,
    }))
}
