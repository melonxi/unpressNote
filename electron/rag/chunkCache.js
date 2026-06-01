const { assertSafeNoteId } = require('./retrieval/vectorRetriever')

async function readRowsForNote(table, noteId) {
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
  const existingHashes = new Set(
    existingRows
      .map((row) => row.contenthash)
      .filter((hash) => typeof hash === 'string' && hash.length > 0),
  )

  const cachedDocs = []
  const changedDocs = []

  for (const doc of docs) {
    if (existingHashes.has(doc.metadata?.contentHash)) {
      cachedDocs.push(doc)
    } else {
      changedDocs.push(doc)
    }
  }

  return { cachedDocs, changedDocs }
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

module.exports = {
  buildStaleChunkDeleteWhere,
  readRowsForNote,
  readRowsForNoteFiltered,
  splitCachedDocuments,
}
