import fsp from 'node:fs/promises'
// @lancedb/lancedb 标记了 __esModule 却没有 default 导出，默认导入会得到 undefined，必须用命名空间导入。
import * as lancedb from '@lancedb/lancedb'
import { readProfile, writeProfile, type IndexProfile } from '../embedding/indexProfile'

export const STORE_DEFS = {
  rag: { tableName: 'rag_vectors', textField: 'text' },
  chat: { tableName: 'chat_vectors', textField: 'content' },
  note: { tableName: 'notes', textField: 'content' },
} as const
type StoreName = keyof typeof STORE_DEFS
type RecordValue = Record<string, unknown>
interface VectorStore { vectorStoreDirectory: string; embeddings?: { config?: RecordValue }; initialize(config: RecordValue): Promise<unknown>; table: { add(rows: RecordValue[]): Promise<unknown> } | null }

export function buildRebuildStoreAdapter(name: string, vectorStore: VectorStore) {
  if (!(name in STORE_DEFS)) return null
  const definition = STORE_DEFS[name as StoreName]; const directory = vectorStore.vectorStoreDirectory
  return {
    name, expectedField: definition.textField,
    async readOldRows(): Promise<RecordValue[]> { const db = await lancedb.connect(`${directory}.bak`); const table = await db.openTable(definition.tableName); const count = await table.countRows(); return count === 0 ? [] : await table.query().limit(count).toArray() as RecordValue[] },
    async backupOldDir(): Promise<void> { await fsp.rename(directory, `${directory}.bak`); await fsp.mkdir(directory, { recursive: true }) },
    async createNewTable() { await vectorStore.initialize(vectorStore.embeddings?.config || { interfaceType: 'transformers' }); return vectorStore.table },
    async restoreFromBackup(): Promise<void> { await fsp.rm(directory, { recursive: true, force: true }); await fsp.rename(`${directory}.bak`, directory) },
    async writeProfile(): Promise<void> {},
  }
}

export function checkAnyStoreNeedsRebuild(directories: string[]): boolean {
  for (const directory of directories) { let profile: IndexProfile | null; try { profile = readProfile(directory) } catch { return true }; if (!profile) continue; if (profile.embeddingProvider !== 'transformers.js' || profile.schemaVersion !== 3) return true }
  return false
}

export async function purgeStaleBackupsAfterVerifiedRetrieval(vectorStoreDirs: string[]): Promise<void> {
  for (const directory of vectorStoreDirs) {
    let profile: IndexProfile | null; try { profile = readProfile(directory) } catch { continue }; if (!profile || profile.migrationVerifiedOnce) continue
    const backupDirectory = `${directory}.bak`
    try { if (!(await fsp.stat(backupDirectory)).isDirectory()) continue } catch { writeProfile(directory, { ...profile, migrationVerifiedOnce: true }); continue }
    await fsp.rm(backupDirectory, { recursive: true, force: true }); writeProfile(directory, { ...profile, migrationVerifiedOnce: true })
  }
}
