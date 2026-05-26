const path = require('node:path')
const fsp = require('node:fs/promises')
const lancedb = require('@lancedb/lancedb')
const { readProfile, writeProfile } = require('../embedding/indexProfile')

const STORE_DEFS = {
  rag:  { tableName: 'rag_vectors',  textField: 'text' },
  chat: { tableName: 'chat_vectors', textField: 'content' },
  note: { tableName: 'notes',        textField: 'content' },
}

function buildRebuildStoreAdapter(name, vectorStore) {
  const def = STORE_DEFS[name]
  if (!def) return null
  const dir = vectorStore.vectorStoreDirectory
  return {
    name,
    expectedField: def.textField,
    async readOldRows() {
      const bakDir = `${dir}.bak`
      const db = await lancedb.connect(bakDir)
      const table = await db.openTable(def.tableName)
      const count = await table.countRows()
      if (count === 0) return []
      return await table.query().limit(count).toArray()
    },
    async backupOldDir() {
      await fsp.rename(dir, `${dir}.bak`)
      await fsp.mkdir(dir, { recursive: true })
    },
    async createNewTable() {
      await vectorStore.initialize(vectorStore.embeddings?.config || { interfaceType: 'transformers' })
      return vectorStore.table
    },
    async restoreFromBackup() {
      await fsp.rm(dir, { recursive: true, force: true })
      await fsp.rename(`${dir}.bak`, dir)
    },
    async writeProfile() { /* initialize() 内会写新 profile */ },
  }
}

function checkAnyStoreNeedsRebuild(dirs) {
  for (const dir of dirs) {
    let p
    try { p = readProfile(dir) } catch (_) { return true }
    if (!p) continue
    if (p.embeddingProvider !== 'transformers.js') return true
    if (p.schemaVersion !== 3) return true
  }
  return false
}

async function purgeStaleBackupsAfterVerifiedRetrieval(vectorStoreDirs) {
  for (const dir of vectorStoreDirs) {
    let profile
    try { profile = readProfile(dir) } catch (_) { continue }
    if (!profile) continue
    if (profile.migrationVerifiedOnce) continue
    const bakDir = `${dir}.bak`
    try {
      const stat = await fsp.stat(bakDir)
      if (!stat.isDirectory()) continue
    } catch (_) {
      // 没有 .bak，标 verified 即可避免下次重复扫
      writeProfile(dir, { ...profile, migrationVerifiedOnce: true })
      continue
    }
    await fsp.rm(bakDir, { recursive: true, force: true })
    writeProfile(dir, { ...profile, migrationVerifiedOnce: true })
  }
}

module.exports = {
  STORE_DEFS,
  buildRebuildStoreAdapter,
  checkAnyStoreNeedsRebuild,
  purgeStaleBackupsAfterVerifiedRetrieval,
}
