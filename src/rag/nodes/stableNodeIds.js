export const STABLE_BLOCK_NODE_TYPES = new Set([
  'heading',
  'paragraph',
  'taskItem',
  'listItem',
  'table',
  'codeBlock',
  'blockquote',
  'image',
])

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function defaultIdFactory() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  throw new Error('A stable node id factory is required when crypto.randomUUID is unavailable')
}

export function isStableBlockNode(node) {
  return isObject(node) && STABLE_BLOCK_NODE_TYPES.has(node.type)
}

export function normalizeNodeId(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Read-only inspection used before any NotesDB migration. Paths are indexes in
 * TipTap `content` arrays, making the plan reproducible and easy to audit.
 */
export function planStableNodeIds(document, { idFactory = defaultIdFactory } = {}) {
  const missing = []
  const duplicates = []
  const seen = new Map()

  function visit(node, path = []) {
    if (!isObject(node)) return
    if (isStableBlockNode(node)) {
      const nodeId = normalizeNodeId(node.attrs?.nodeId)
      if (!nodeId) {
        missing.push({ path, type: node.type, proposedNodeId: idFactory() })
      } else if (seen.has(nodeId)) {
        duplicates.push({ path, type: node.type, nodeId, firstPath: seen.get(nodeId), proposedNodeId: idFactory() })
      } else {
        seen.set(nodeId, path)
      }
    }
    for (const [index, child] of (Array.isArray(node.content) ? node.content : []).entries()) {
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
export function applyStableNodeIdPlan(document, plan) {
  const copy = structuredClone(document)
  const replacements = new Map([
    ...plan.missing.map((entry) => [JSON.stringify(entry.path), entry.proposedNodeId]),
    ...plan.duplicates.map((entry) => [JSON.stringify(entry.path), entry.proposedNodeId]),
  ])
  function visit(node, path = []) {
    if (!isObject(node)) return
    const replacement = replacements.get(JSON.stringify(path))
    if (replacement) node.attrs = { ...(node.attrs || {}), nodeId: replacement }
    for (const [index, child] of (Array.isArray(node.content) ? node.content : []).entries()) {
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
export function cloneWithFreshStableNodeIds(document, { idFactory = defaultIdFactory } = {}) {
  const copy = structuredClone(document)
  function visit(node) {
    if (!isObject(node)) return
    if (isStableBlockNode(node)) {
      node.attrs = { ...(node.attrs || {}), nodeId: idFactory() }
    }
    for (const child of (Array.isArray(node.content) ? node.content : [])) visit(child)
  }
  visit(copy)
  return copy
}
