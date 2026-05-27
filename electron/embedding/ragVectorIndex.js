const {
  validateVectorTableColumns,
  validateVectorTableDimension,
} = require('./vectorTableSchema')
const {
  compareProfile,
  readProfile,
  writeProfile,
} = require('./indexProfile')

const RAG_TABLE_NAME = 'rag_vectors'
const RAG_INDEX_SCHEMA_VERSION = 3
const REQUIRED_RAG_METADATA_COLUMNS = ['chunkid', 'headingpath', 'blocktype', 'tokenestimate', 'contenthash']

function createRagIndexProfile(embeddingConfig, embeddingDimension, timestamp) {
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

function buildProfileMismatchMessage(reasons, vectorStoreDirectory) {
  return (
    'Existing LanceDB rag_vectors index profile does not match the current embedding configuration:\n' +
    `${reasons.map((reason) => `  - ${reason}`).join('\n')}\n` +
    'Delete the directory below and restart the app to rebuild:\n' +
    `  ${vectorStoreDirectory}`
  )
}

function normalizeHeadingPath(value) {
  if (value == null) {
    return []
  }
  if (Array.isArray(value)) {
    return value
  }
  if (typeof value === 'string') {
    return [value]
  }
  if (typeof value[Symbol.iterator] !== 'function') {
    return []
  }
  return Array.from(value)
}

function mapRagSearchResultItem(item) {
  return [
    {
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
    },
    item._distance,
  ]
}

async function ensureRagIndexProfile({
  table,
  tableName = RAG_TABLE_NAME,
  vectorStoreDirectory,
  embeddingConfig,
  embeddingDimension,
  timestamp = new Date().toISOString(),
  logger = console,
}) {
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
  if (!comparison.match) {
    throw new Error(buildProfileMismatchMessage(comparison.reasons, vectorStoreDirectory))
  }

  return storedProfile
}

module.exports = {
  RAG_INDEX_SCHEMA_VERSION,
  RAG_TABLE_NAME,
  REQUIRED_RAG_METADATA_COLUMNS,
  buildProfileMismatchMessage,
  createRagIndexProfile,
  ensureRagIndexProfile,
  mapRagSearchResultItem,
  normalizeHeadingPath,
}
