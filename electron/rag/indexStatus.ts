import fs from 'node:fs'
import { readProfile, type IndexProfile } from '../embedding/indexProfile'
import { RAG_TABLE_NAME } from '../embedding/ragVectorIndex'

interface IndexRow { noteid?: unknown; [field: string]: unknown }

interface IndexTable {
  toArray?(): Promise<IndexRow[]>
  countRows(): Promise<number>
  query(): { limit(limit: number): { toArray(): Promise<IndexRow[]> } }
}

interface VectorDatabase {
  tableNames(): Promise<string[]>
  openTable(name: string): Promise<IndexTable>
}

export interface RagIndexStatus {
  exists: boolean
  tableExists: boolean
  profile: IndexProfile | null
  noteCount: number
  chunkCount: number
  vectorStoreDirectory: string
  lastError: string | null
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function readAllRows(table: IndexTable): Promise<IndexRow[]> {
  if (typeof table.toArray === 'function') return table.toArray()
  const rowCount = await table.countRows()
  return rowCount > 0 ? table.query().limit(rowCount).toArray() : []
}

async function getRagIndexStatus({ db, vectorStoreDirectory }: { db: VectorDatabase; vectorStoreDirectory: string }): Promise<RagIndexStatus> {
  const status: RagIndexStatus = {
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
    status.lastError = errorMessage(error)
  }

  try {
    const tableNames = await db.tableNames()
    status.tableExists = tableNames.includes(RAG_TABLE_NAME)
    if (status.tableExists) {
      const table = await db.openTable(RAG_TABLE_NAME)
      status.chunkCount = await table.countRows()
      const rows = await readAllRows(table)
      status.noteCount = new Set(rows.map((row) => row.noteid).filter((noteId): noteId is string => typeof noteId === 'string' && noteId.length > 0)).size
    }
  } catch (error) {
    status.lastError = status.lastError || errorMessage(error)
  }

  return status
}

export { getRagIndexStatus, readAllRows }
