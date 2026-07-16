const { assertSafeNoteId } = require('./retrieval/vectorRetriever')

async function readRowsForNote(table, noteId) {
  assertSafeNoteId(noteId)
  if (!noteId) return []

  if (typeof table.query === 'function') {
    const chain = table.query()
    if (chain && typeof chain.where === 'function' && typeof chain.toArray === 'function') {
      return chain.where(`noteid = "${noteId}"`).toArray()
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

  return chain.where(`noteid = "${noteId}"`).toArray()
}

function splitCachedDocuments(docs, existingRows) {
  const existingByHash = new Map()
  for (const row of existingRows) {
    if (typeof row.contenthash === 'string' && row.contenthash.length > 0) {
      existingByHash.set(row.contenthash, row)
    }
  }

  const cachedDocs = []
  const metadataChangedDocs = []
  const changedDocs = []

  for (const doc of docs) {
    const existing = existingByHash.get(doc.metadata?.contentHash)
    if (!existing) {
      changedDocs.push(doc)
    } else if (existing.source === doc.metadata?.source) {
      cachedDocs.push(doc)
    } else {
      metadataChangedDocs.push({ doc, existingRow: existing })
    }
  }

  return { cachedDocs, metadataChangedDocs, changedDocs }
}

function escapeSqlString(value) {
  return String(value).replace(/'/g, "''")
}

function buildStaleChunkDeleteWhere(noteId, incomingContentHashes) {
  const hashes = Array.from(incomingContentHashes)
  if (hashes.length === 0) {
    return `noteid = '${escapeSqlString(noteId)}'`
  }

  const hashList = hashes.map((hash) => `'${escapeSqlString(hash)}'`).join(', ')
  return `noteid = '${escapeSqlString(noteId)}' AND contenthash NOT IN (${hashList})`
}

function buildChangedChunkDeleteWhere(noteId, changedContentHashes) {
  const hashes = Array.from(changedContentHashes)
  if (hashes.length === 0) {
    return `noteid = '${escapeSqlString(noteId)}' AND 1 = 0`
  }

  const hashList = hashes.map((hash) => `'${escapeSqlString(hash)}'`).join(', ')
  return `noteid = '${escapeSqlString(noteId)}' AND contenthash IN (${hashList})`
}

module.exports = {
  buildChangedChunkDeleteWhere,
  buildStaleChunkDeleteWhere,
  readRowsForNote,
  readRowsForNoteFiltered,
  splitCachedDocuments,
}
