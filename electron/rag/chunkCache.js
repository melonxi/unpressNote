const {
  assertSafeNoteId,
  escapeSqlString,
  buildNoteIdEqualsWhere,
  buildChunkIdsInWhere,
} = require('./noteIdSql')

function hasReusableVector(row) {
  return Array.isArray(row?.vector) || ArrayBuffer.isView(row?.vector)
}

function normalizeHeadingPathForCompare(value) {
  if (Array.isArray(value)) return value.map((item) => String(item ?? ''))
  if (value && typeof value !== 'string' && typeof value[Symbol.iterator] === 'function') {
    return Array.from(value).map((item) => String(item ?? ''))
  }
  return []
}

function metadataMatchesRow(row, doc) {
  const metadata = doc?.metadata || {}
  if (String(row?.contenthash || '') !== String(metadata.contentHash || '')) return false
  if (String(row?.source || '') !== String(metadata.source || '')) return false
  if (Number(row?.chunkindex) !== Number(metadata.chunkIndex)) return false
  if (String(row?.blocktype || '') !== String(metadata.blockType || '')) return false
  const existingPath = normalizeHeadingPathForCompare(row?.headingpath)
  const incomingPath = normalizeHeadingPathForCompare(metadata.headingPath)
  if (existingPath.length !== incomingPath.length) return false
  for (let i = 0; i < existingPath.length; i += 1) {
    if (existingPath[i] !== incomingPath[i]) return false
  }
  return true
}

async function readRowsForNote(table, noteId) {
  assertSafeNoteId(noteId)
  if (!noteId) return []

  if (typeof table.query === 'function') {
    const chain = table.query()
    if (chain && typeof chain.where === 'function' && typeof chain.toArray === 'function') {
      return chain.where(buildNoteIdEqualsWhere(noteId)).toArray()
    }
  }

  const rowCount = await table.countRows()
  if (rowCount === 0) {
    return []
  }

  if (typeof table.query === 'function') {
    const rows = await table.query().limit(rowCount).toArray()
    return rows.filter((row) => row.noteid === noteId)
  }

  if (typeof table.toArray === 'function') {
    const rows = await table.toArray()
    return rows.filter((row) => row.noteid === noteId)
  }

  return []
}

async function readRowsForNoteFiltered(table, noteId) {
  assertSafeNoteId(noteId)
  if (!noteId) return []

  if (!table || typeof table.query !== 'function') {
    throw new Error('readRowsForNoteFiltered requires a LanceDB table with query()')
  }

  const chain = table.query()
  if (!chain || typeof chain.where !== 'function' || typeof chain.toArray !== 'function') {
    throw new Error('readRowsForNoteFiltered requires query().where().toArray()')
  }

  return chain.where(buildNoteIdEqualsWhere(noteId)).toArray()
}

/**
 * Classify incoming chunks against existing note rows.
 *
 * Row identity = chunkId. Content hash only decides whether a vector can be reused.
 * Identical body text at different positions must not collapse into one row.
 */
function splitCachedDocuments(docs, existingRows) {
  const existingByChunkId = new Map()
  for (const row of existingRows || []) {
    if (typeof row.chunkid === 'string' && row.chunkid.length > 0) {
      existingByChunkId.set(row.chunkid, row)
    }
  }

  const poolByHash = new Map()
  for (const row of existingRows || []) {
    const hash = row.contenthash
    if (typeof hash !== 'string' || hash.length === 0) continue
    const list = poolByHash.get(hash) || []
    list.push(row)
    poolByHash.set(hash, list)
  }

  function claimFromPool(hash, preferredRow = null) {
    if (typeof hash !== 'string' || hash.length === 0) return null
    const list = poolByHash.get(hash)
    if (!list || list.length === 0) return null
    if (preferredRow) {
      const preferredIndex = list.indexOf(preferredRow)
      if (preferredIndex >= 0) {
        list.splice(preferredIndex, 1)
        return preferredRow
      }
    }
    const withVector = list.findIndex((row) => hasReusableVector(row))
    const index = withVector >= 0 ? withVector : 0
    return list.splice(index, 1)[0]
  }

  const cachedDocs = []
  const metadataChangedDocs = []
  const changedDocs = []
  const incomingChunkIds = new Set()
  const replaceChunkIds = new Set()

  for (const doc of docs || []) {
    const chunkId = doc.metadata?.chunkId
    const contentHash = doc.metadata?.contentHash
    if (typeof chunkId === 'string' && chunkId.length > 0) {
      incomingChunkIds.add(chunkId)
    }

    const byId = typeof chunkId === 'string' && chunkId
      ? existingByChunkId.get(chunkId)
      : null

    if (byId && metadataMatchesRow(byId, doc)) {
      claimFromPool(contentHash, byId)
      cachedDocs.push(doc)
      continue
    }

    if (
      byId
      && String(byId.contenthash || '') === String(contentHash || '')
      && hasReusableVector(byId)
    ) {
      claimFromPool(contentHash, byId)
      metadataChangedDocs.push({ doc, existingRow: byId })
      replaceChunkIds.add(chunkId)
      continue
    }

    const donor = claimFromPool(contentHash)
    if (donor && hasReusableVector(donor)) {
      metadataChangedDocs.push({ doc, existingRow: donor })
      if (typeof chunkId === 'string' && existingByChunkId.has(chunkId)) {
        replaceChunkIds.add(chunkId)
      }
      continue
    }

    if (byId && typeof chunkId === 'string') {
      replaceChunkIds.add(chunkId)
    }
    changedDocs.push(doc)
  }

  const staleChunkIds = [...existingByChunkId.keys()].filter((id) => !incomingChunkIds.has(id))

  return {
    cachedDocs,
    metadataChangedDocs,
    changedDocs,
    staleChunkIds,
    replaceChunkIds: [...replaceChunkIds],
    incomingChunkIds: [...incomingChunkIds],
  }
}

/** @deprecated Prefer buildChunkIdsInWhere — kept name for call-site clarity on stale rows. */
function buildStaleChunkDeleteWhere(noteId, staleChunkIds) {
  return buildChunkIdsInWhere(noteId, staleChunkIds)
}

/** @deprecated Prefer buildChunkIdsInWhere for identity-based deletes. */
function buildChangedChunkDeleteWhere(noteId, chunkIds) {
  return buildChunkIdsInWhere(noteId, chunkIds)
}

module.exports = {
  buildChangedChunkDeleteWhere,
  buildStaleChunkDeleteWhere,
  buildChunkIdsInWhere,
  hasReusableVector,
  metadataMatchesRow,
  readRowsForNote,
  readRowsForNoteFiltered,
  splitCachedDocuments,
  escapeSqlString,
  assertSafeNoteId,
}
