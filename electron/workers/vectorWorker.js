const { createTransformersEmbeddings } = require('../embedding/transformersEmbeddings')

function requireMetadataValue(metadata, field, index) {
  if (metadata[field] === undefined || metadata[field] === null || metadata[field] === '') {
    throw new Error(`Document ${index} metadata.${field} is required for RAG indexing`)
  }
  return metadata[field]
}

function requireFiniteMetadataNumber(metadata, field, index) {
  const value = requireMetadataValue(metadata, field, index)
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Document ${index} metadata.${field} must be a finite number for RAG indexing`)
  }
  return value
}

function normalizeDocumentMetadata(doc, index) {
  const metadata = doc.metadata || {}
  return {
    noteid: requireMetadataValue(metadata, 'noteId', index).toString(),
    source: requireMetadataValue(metadata, 'source', index),
    timestamp: requireFiniteMetadataNumber(metadata, 'timestamp', index),
    chunkindex: requireFiniteMetadataNumber(metadata, 'chunkIndex', index),
    chunkid: requireMetadataValue(metadata, 'chunkId', index).toString(),
    headingpath: Array.isArray(metadata.headingPath) ? metadata.headingPath : [],
    blocktype: requireMetadataValue(metadata, 'blockType', index).toString(),
    tokenestimate: requireFiniteMetadataNumber(metadata, 'tokenEstimate', index),
    contenthash: requireMetadataValue(metadata, 'contentHash', index).toString(),
  }
}

async function processDocumentsInline({ docs, embeddingConfig, table, onProgress, embeddings: injectedEmbeddings }) {
  if (!docs || !docs.length) throw new Error('No documents provided')
  const embeddings = injectedEmbeddings || createTransformersEmbeddings(embeddingConfig)
  const batchSize = 32
  const batches = []
  for (let i = 0; i < docs.length; i += batchSize) batches.push(docs.slice(i, i + batchSize))

  const allVectors = []
  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i]
    if (process.env.AIDOC_EVAL_MODE === 'obbase-real') {
      console.log(
        `rag_vectors embedding batch ${i + 1}/${batches.length}: firstChunk=${batch[0]?.metadata?.chunkId}, docs=${batch.length}`,
      )
    }
    const v = await embeddings.embedDocuments(batch.map((d) => d.pageContent))
    allVectors.push(...v)
    onProgress?.({ stage: 'embedding', progress: (i + 1) / batches.length })
  }

  const normalized = docs.map(normalizeDocumentMetadata)
  const records = docs.map((doc, i) => ({
    vector: allVectors[i],
    text: doc.pageContent,
    ...normalized[i],
  }))
  await table.add(records)
  onProgress?.({ stage: 'done' })
  return { added: records.length }
}

module.exports = {
  normalizeDocumentMetadata,
  processDocumentsInline,
}
