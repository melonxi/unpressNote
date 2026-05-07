const fs = require('node:fs')

const { readProfile } = require('../embedding/indexProfile')
const { RAG_TABLE_NAME } = require('../embedding/ragVectorIndex')

async function readAllRows(table) {
  if (typeof table.toArray === 'function') {
    return table.toArray()
  }
  const rowCount = await table.countRows()
  return rowCount > 0 ? table.query().limit(rowCount).toArray() : []
}

async function getRagIndexStatus({ db, vectorStoreDirectory }) {
  const status = {
    exists: fs.existsSync(vectorStoreDirectory),
    tableExists: false,
    profile: null,
    noteCount: 0,
    chunkCount: 0,
    vectorStoreDirectory,
    lastError: null,
  }

  try {
    status.profile = readProfile(vectorStoreDirectory)
  } catch (error) {
    status.lastError = error.message
  }

  try {
    const tableNames = await db.tableNames()
    status.tableExists = tableNames.includes(RAG_TABLE_NAME)

    if (status.tableExists) {
      const table = await db.openTable(RAG_TABLE_NAME)
      status.chunkCount = await table.countRows()
      const rows = await readAllRows(table)
      status.noteCount = new Set(
        rows.map((row) => row.noteid).filter((noteId) => typeof noteId === 'string' && noteId.length > 0),
      ).size
    }
  } catch (error) {
    status.lastError = status.lastError || error.message
  }

  return status
}

module.exports = {
  getRagIndexStatus,
  readAllRows,
}
