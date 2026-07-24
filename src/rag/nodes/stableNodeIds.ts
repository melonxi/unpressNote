import type { JSONContent } from '@tiptap/core'

export const STABLE_BLOCK_NODE_TYPES: ReadonlySet<string> = new Set([
  'heading',
  'paragraph',
  'taskItem',
  'listItem',
  'table',
  'codeBlock',
  'blockquote',
  'image',
])

type PathSegment = string | number

interface MissingNodeIdEntry {
  path: PathSegment[]
  type?: string
  proposedNodeId: string
}

interface DuplicateNodeIdEntry {
  path: PathSegment[]
  type?: string
  nodeId: string
  firstPath: PathSegment[]
  proposedNodeId: string
}

export interface StableNodeIdPlan {
  schemaVersion: 1
  missing: MissingNodeIdEntry[]
  duplicates: DuplicateNodeIdEntry[]
  unchangedCount: number
  requiresMigration: boolean
}

function isObject(value: unknown): value is JSONContent {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function childrenOf(node: JSONContent): JSONContent[] {
  return Array.isArray(node.content) ? node.content : []
}

function defaultIdFactory(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  throw new Error('A stable node id factory is required when crypto.randomUUID is unavailable')
}

export function isStableBlockNode(node: unknown): node is JSONContent {
  return isObject(node) && typeof node.type === 'string' && STABLE_BLOCK_NODE_TYPES.has(node.type)
}

export function normalizeNodeId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Read-only inspection used before any NotesDB migration. Paths are indexes in
 * TipTap `content` arrays, making the plan reproducible and easy to audit.
 */
export function planStableNodeIds(
  document: JSONContent,
  { idFactory = defaultIdFactory }: { idFactory?: () => string } = {},
): StableNodeIdPlan {
  const missing: MissingNodeIdEntry[] = []
  const duplicates: DuplicateNodeIdEntry[] = []
  const seen = new Map<string, PathSegment[]>()

  function visit(node: JSONContent, path: PathSegment[] = []): void {
    if (!isObject(node)) return
    if (isStableBlockNode(node)) {
      const nodeId = normalizeNodeId(node.attrs?.nodeId)
      if (!nodeId) {
        missing.push({ path, type: node.type, proposedNodeId: idFactory() })
      } else {
        const firstPath = seen.get(nodeId)
        if (firstPath) {
          duplicates.push({ path, type: node.type, nodeId, firstPath, proposedNodeId: idFactory() })
        } else {
          seen.set(nodeId, path)
        }
      }
    }
    for (const [index, child] of childrenOf(node).entries()) {
      visit(child, [...path, 'content', index])
    }
  }

  visit(document, [])
  return {
    schemaVersion: 1,
    missing,
    duplicates,
    unchangedCount: seen.size,
    requiresMigration: missing.length > 0 || duplicates.length > 0,
  }
}

/**
 * Pure in-memory transformation for a future explicit migration. It never
 * reads/writes NotesDB; callers must make backups and persist per document.
 */
export function applyStableNodeIdPlan(document: JSONContent, plan: StableNodeIdPlan): JSONContent {
  const copy = structuredClone(document)
  const replacements = new Map<string, string>([
    ...plan.missing.map((entry): [string, string] => [JSON.stringify(entry.path), entry.proposedNodeId]),
    ...plan.duplicates.map((entry): [string, string] => [JSON.stringify(entry.path), entry.proposedNodeId]),
  ])
  function visit(node: JSONContent, path: PathSegment[] = []): void {
    if (!isObject(node)) return
    const replacement = replacements.get(JSON.stringify(path))
    if (replacement) node.attrs = { ...(node.attrs || {}), nodeId: replacement }
    for (const [index, child] of childrenOf(node).entries()) {
      visit(child, [...path, 'content', index])
    }
  }
  visit(copy)
  return copy
}

/**
 * A copied note is a new semantic document, so its stable ids must not point
 * back to blocks in the source note. This is deliberately separate from the
 * regular migration, which preserves every valid existing id.
 */
export function cloneWithFreshStableNodeIds(
  document: JSONContent,
  { idFactory = defaultIdFactory }: { idFactory?: () => string } = {},
): JSONContent {
  const copy = structuredClone(document)
  function visit(node: JSONContent): void {
    if (!isObject(node)) return
    if (isStableBlockNode(node)) {
      node.attrs = { ...(node.attrs || {}), nodeId: idFactory() }
    }
    for (const child of childrenOf(node)) visit(child)
  }
  visit(copy)
  return copy
}
