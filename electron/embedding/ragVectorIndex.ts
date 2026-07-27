import { validateVectorTableColumns, validateVectorTableDimension } from './vectorTableSchema'
import { compareProfile, readProfile, writeProfile, type IndexProfile } from './indexProfile'
import { decodeHeadingPathFromStorage } from '../rag/headingPathStorage'

export const RAG_TABLE_NAME = 'rag_vectors'
export const RAG_INDEX_SCHEMA_VERSION = 3
export const REQUIRED_RAG_METADATA_COLUMNS = ['chunkid', 'headingpath', 'blocktype', 'tokenestimate', 'contenthash']

export interface EmbeddingIndexConfig {
  model: string
  dtype?: string
  revision?: string
}

interface LanceTable {
  schema(): Promise<{ fields?: Array<{ name?: unknown; type?: { listSize?: unknown } }> }>
}

interface RagVectorRow {
  text?: unknown
  noteid?: unknown
  source?: unknown
  timestamp?: unknown
  chunkindex?: unknown
  chunkid?: unknown
  headingpath?: unknown
  blocktype?: unknown
  tokenestimate?: unknown
  contenthash?: unknown
  _distance?: unknown
}

export interface RagSearchResult {
  pageContent: unknown
  metadata: {
    noteId: unknown
    source: unknown
    timestamp: unknown
    chunkIndex: unknown
    chunkId: unknown
    headingPath: unknown[]
    blockType: unknown
    tokenEstimate: unknown
    contentHash: unknown
  }
}

export interface LoggerLike {
  warn(message: string): void
}

function createRagIndexProfile(embeddingConfig: EmbeddingIndexConfig, embeddingDimension: number, timestamp: string): IndexProfile {
  return {
    schemaVersion: RAG_INDEX_SCHEMA_VERSION,
    embeddingProvider: 'transformers.js',
    embeddingModel: embeddingConfig.model,
    embeddingDim: embeddingDimension,
    embeddingDtype: embeddingConfig.dtype || 'q8',
    embeddingRevision: embeddingConfig.revision || 'unknown',
    createdAt: timestamp,
    updatedAt: timestamp,
    migrationVerifiedOnce: false,
  }
}

function buildProfileMismatchMessage(reasons: string[], vectorStoreDirectory: string): string {
  return (
    'Existing LanceDB rag_vectors index profile does not match the current embedding configuration:\n' +
    `${reasons.map((reason) => `  - ${reason}`).join('\n')}\n` +
    'Delete the directory below and restart the app to rebuild:\n' +
    `  ${vectorStoreDirectory}`
  )
}

function normalizeHeadingPath(value: unknown): unknown[] {
  if (value == null) return []
  if (Array.isArray(value)) return decodeHeadingPathFromStorage(value)
  if (typeof value === 'string') return decodeHeadingPathFromStorage([value])
  if (typeof value !== 'object' || typeof (value as Iterable<unknown>)[Symbol.iterator] !== 'function') return []
  return decodeHeadingPathFromStorage(Array.from(value as Iterable<unknown>))
}

function mapRagSearchResultItem(item: RagVectorRow): [RagSearchResult, unknown] {
  return [{
    pageContent: item.text,
    metadata: {
      noteId: item.noteid,
      source: item.source,
      timestamp: item.timestamp,
      chunkIndex: item.chunkindex,
      chunkId: item.chunkid,
      headingPath: normalizeHeadingPath(item.headingpath),
      blockType: item.blocktype,
      tokenEstimate: item.tokenestimate,
      contentHash: item.contenthash,
    },
  }, item._distance]
}

async function ensureRagIndexProfile({
  table,
  tableName = RAG_TABLE_NAME,
  vectorStoreDirectory,
  embeddingConfig,
  embeddingDimension,
  timestamp = new Date().toISOString(),
  logger = console,
}: {
  table: LanceTable
  tableName?: string
  vectorStoreDirectory: string
  embeddingConfig: EmbeddingIndexConfig
  embeddingDimension: number
  timestamp?: string
  logger?: LoggerLike
}): Promise<IndexProfile> {
  await validateVectorTableDimension(table, tableName, embeddingDimension)
  await validateVectorTableColumns(table, tableName, REQUIRED_RAG_METADATA_COLUMNS, vectorStoreDirectory)

  const currentProfile = createRagIndexProfile(embeddingConfig, embeddingDimension, timestamp)
  const storedProfile = readProfile(vectorStoreDirectory)
  if (storedProfile === null) {
    logger.warn(
      'Created missing rag_vectors index profile for an existing LanceDB table. ' +
      'If the embedding model was changed recently, delete this directory and rebuild to avoid mixed embeddings:\n' +
      `  ${vectorStoreDirectory}`,
    )
    writeProfile(vectorStoreDirectory, currentProfile)
    return currentProfile
  }
  const comparison = compareProfile(storedProfile, currentProfile)
  if (!comparison.match) throw new Error(buildProfileMismatchMessage(comparison.reasons, vectorStoreDirectory))
  return storedProfile
}

export {
  buildProfileMismatchMessage,
  createRagIndexProfile,
  ensureRagIndexProfile,
  mapRagSearchResultItem,
  normalizeHeadingPath,
}
