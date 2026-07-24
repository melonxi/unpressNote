type RecordValue = Record<string, unknown>

export interface RebuildStore {
  name: string
  expectedField: string
  readOldRows(): Promise<RecordValue[]>
  backupOldDir(): Promise<void>
  createNewTable(): Promise<{ add(records: RecordValue[]): Promise<void> }>
  restoreFromBackup(): Promise<void>
}

export interface EmbedClient {
  embed(texts: string[]): Promise<{ vectors: Array<ArrayLike<number>> }>
}

export interface RebuildProgress {
  store: string
  processed: number
  total: number
}

export function needsRebuild(stored: RecordValue | null | undefined, current: RecordValue): boolean {
  if (!stored) return true
  const fields = ['schemaVersion', 'embeddingProvider', 'embeddingModel', 'embeddingDim', 'embeddingDtype', 'embeddingRevision']
  for (const field of fields) {
    if (stored[field] !== current[field]) return true
  }
  return false
}

export async function rebuildOneStore({
  store,
  embedClient,
  onProgress = undefined,
}: {
  store: RebuildStore
  embedClient: EmbedClient
  onProgress?: (progress: RebuildProgress) => void
}): Promise<void> {
  const oldRows = await store.readOldRows()
  await store.backupOldDir()
  const newTable = await store.createNewTable()

  const batchSize = 64
  let processed = 0
  const total = oldRows.length
  const newRecords: RecordValue[] = []
  for (let index = 0; index < oldRows.length; index += batchSize) {
    const batch = oldRows.slice(index, index + batchSize)
    const texts = batch.map((row) => String(row[store.expectedField] ?? ''))
    const { vectors } = await embedClient.embed(texts)
    for (let rowIndex = 0; rowIndex < batch.length; rowIndex += 1) {
      newRecords.push({ ...batch[rowIndex], vector: vectors[rowIndex] })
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
  for (let index = 0; index < Math.min(3, newRecords.length); index += 1) {
    const vector = newRecords[index].vector
    const values = vector && typeof vector === 'object' && 'length' in vector
      ? Array.from(vector as ArrayLike<number>)
      : []
    const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0))
    if (!(norm > 0.5 && norm < 1.5)) {
      await store.restoreFromBackup()
      throw new Error(`sanity check failed for ${store.name}: vector norm ${norm} out of [0.5, 1.5]`)
    }
  }
}

export async function runIndexRebuild({
  stores,
  embedClient,
  onProgress = undefined,
  onComplete = undefined,
  onError = undefined,
}: {
  stores: RebuildStore[]
  embedClient: EmbedClient
  onProgress?: (progress: RebuildProgress) => void
  onComplete?: (result: { store: string }) => void
  onError?: (result: { store: string; error: string }) => void
}): Promise<void> {
  for (const store of stores) {
    try {
      await rebuildOneStore({ store, embedClient, onProgress })
      onComplete?.({ store: store.name })
    } catch (error) {
      onError?.({ store: store.name, error: error instanceof Error ? error.message : String(error) })
      throw error
    }
  }
}
