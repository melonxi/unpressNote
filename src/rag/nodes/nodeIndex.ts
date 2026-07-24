import type { JSONContent } from '@tiptap/core'

import { stableContentHash } from '../chunking/contentHash'
import {
  extractPlainText,
  normalizeWhitespace,
  renderList,
  renderTable,
} from '../chunking/tiptapChunker.js'
import { isStableBlockNode, normalizeNodeId } from './stableNodeIds'

export const NODE_INDEX_SCHEMA_VERSION = 1

type NodePathSegment = string | number

export interface NodeIndexRecord {
  schemaVersion: typeof NODE_INDEX_SCHEMA_VERSION
  key: string
  noteId: string
  nodeId: string
  nodeType: string
  parentNodeId: string | null
  path: NodePathSegment[]
  headingPath: string[]
  text: string
  preview: string
  taskChecked: boolean | null
  contentHash: string
  noteTitle: string
  updatedAt: string | null
  isInKnowledgeBase: boolean
  isTrash: boolean
}

export interface NodeCatalogSnapshotRecord {
  schemaVersion: typeof NODE_INDEX_SCHEMA_VERSION
  noteId: string
  noteTitle: string
  nodeId: string
  nodeType: string
  parentNodeId: string | null
  headingPath: string[]
  text: string
  preview: string
  taskChecked: boolean | null
  contentHash: string
  updatedAt: string | null
}

export interface BuildNodeRecordsOptions {
  noteId?: unknown
  document?: unknown
  noteTitle?: unknown
  updatedAt?: string | null
  isInKnowledgeBase?: unknown
  isTrash?: unknown
}

function isJsonContent(value: unknown): value is JSONContent {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function renderNodeText(node: JSONContent): string {
  switch (node.type) {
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

function updateHeadingPath(path: readonly string[], node: JSONContent): string[] {
  const level = Math.max(1, Math.min(Number(node.attrs?.level) || 1, 6))
  const text = renderNodeText(node)
  if (!text) return [...path]
  const next = [...path]
  next.length = level - 1
  while (next.length < level - 1) next.push('')
  next.push(text)
  return next
}

function indexKey(noteId: unknown, nodeId: string): string {
  return `${String(noteId)}\u0000${nodeId}`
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
}: BuildNodeRecordsOptions = {}): NodeIndexRecord[] {
  if (!noteId || !isJsonContent(document)) return []
  const records: NodeIndexRecord[] = []

  function visit(
    node: JSONContent,
    path: NodePathSegment[] = [],
    parentNodeId: string | null = null,
    headingPath: string[] = [],
  ): string[] {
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
        nodeType: node.type || '',
        parentNodeId,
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

export function toNodeCatalogSnapshot(
  records: readonly NodeIndexRecord[] = [],
): NodeCatalogSnapshotRecord[] {
  return records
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
