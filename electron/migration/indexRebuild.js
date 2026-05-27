function needsRebuild(stored, current) {
  if (!stored) return true
  const fields = ['schemaVersion', 'embeddingProvider', 'embeddingModel', 'embeddingDim', 'embeddingDtype', 'embeddingRevision']
  for (const f of fields) {
    if (stored[f] !== current[f]) return true
  }
  return false
}

async function rebuildOneStore({ store, embedClient, onProgress }) {
  const oldRows = await store.readOldRows()
  await store.backupOldDir()
  const newTable = await store.createNewTable()

  const batchSize = 64
  let processed = 0
  const total = oldRows.length
  const newRecords = []
  for (let i = 0; i < oldRows.length; i += batchSize) {
    const batch = oldRows.slice(i, i + batchSize)
    const texts = batch.map((r) => r[store.expectedField])
    const { vectors } = await embedClient.embed(texts)
    for (let j = 0; j < batch.length; j++) {
      newRecords.push({ ...batch[j], vector: vectors[j] })
    }
    processed += batch.length
    onProgress?.({ store: store.name, processed, total })
  }
  if (newRecords.length > 0) await newTable.add(newRecords)

  // sanity: 至少 95% 的行数
  if (total > 0 && newRecords.length < Math.floor(total * 0.95)) {
    await store.restoreFromBackup()
    throw new Error(`sanity check failed for ${store.name}: wrote ${newRecords.length}/${total}`)
  }
  // sanity: 抽 3 条 vector 范数
  for (let i = 0; i < Math.min(3, newRecords.length); i++) {
    const v = newRecords[i].vector || []
    const norm = Math.sqrt(v.reduce((acc, x) => acc + x * x, 0))
    if (!(norm > 0.5 && norm < 1.5)) {
      await store.restoreFromBackup()
      throw new Error(`sanity check failed for ${store.name}: vector norm ${norm} out of [0.5, 1.5]`)
    }
  }
}

async function runIndexRebuild({ stores, embedClient, onProgress, onComplete, onError }) {
  for (const store of stores) {
    try {
      await rebuildOneStore({ store, embedClient, onProgress })
      onComplete?.({ store: store.name })
    } catch (err) {
      onError?.({ store: store.name, error: err.message })
      throw err
    }
  }
}

module.exports = { runIndexRebuild, needsRebuild, rebuildOneStore }
