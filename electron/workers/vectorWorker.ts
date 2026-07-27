import {
  createTransformersEmbeddings,
  type TransformersEmbeddingConfig,
} from '../embedding/transformersEmbeddings'
import { encodeHeadingPathForStorage } from '../rag/headingPathStorage'

export interface RagIndexDocument {
  pageContent: string
  metadata?: Record<string, unknown>
}

export interface NormalizedDocumentMetadata {
  noteid: string
  source: unknown
  timestamp: number
  chunkindex: number
  chunkid: string
  headingpath: unknown[]
  blocktype: string
  tokenestimate: number
  contenthash: string
}

export interface RagIndexRecord extends NormalizedDocumentMetadata {
  vector: number[]
  text: string
}

export interface DocumentEmbeddings {
  embedDocuments(texts: string[]): Promise<number[][]>
}

export interface RagIndexTable {
  add(records: unknown): Promise<unknown>
  schema?(): Promise<unknown>
}

export type VectorWorkerProgress =
  | { stage: 'embedding'; progress: number }
  | { stage: 'done' }

export interface ProcessDocumentsInlineInput {
  docs?: RagIndexDocument[]
  embeddingConfig?: TransformersEmbeddingConfig | null
  table: RagIndexTable
  onProgress?: (event: VectorWorkerProgress) => void
  embeddings?: DocumentEmbeddings
}

function requireMetadataValue(metadata: Record<string, unknown>, field: string, index: number): unknown {
  if (metadata[field] === undefined || metadata[field] === null || metadata[field] === '') {
    throw new Error(`Document ${index} metadata.${field} is required for RAG indexing`)
  }
  return metadata[field]
}

function requireFiniteMetadataNumber(metadata: Record<string, unknown>, field: string, index: number): number {
  const value = requireMetadataValue(metadata, field, index)
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Document ${index} metadata.${field} must be a finite number for RAG indexing`)
  }
  return value
}

export function normalizeDocumentMetadata(doc: RagIndexDocument, index: number): NormalizedDocumentMetadata {
  const metadata = doc.metadata ?? {}
  return {
    noteid: String(requireMetadataValue(metadata, 'noteId', index)),
    source: requireMetadataValue(metadata, 'source', index),
    timestamp: requireFiniteMetadataNumber(metadata, 'timestamp', index),
    chunkindex: requireFiniteMetadataNumber(metadata, 'chunkIndex', index),
    chunkid: String(requireMetadataValue(metadata, 'chunkId', index)),
    headingpath: encodeHeadingPathForStorage(metadata.headingPath),
    blocktype: String(requireMetadataValue(metadata, 'blockType', index)),
    tokenestimate: requireFiniteMetadataNumber(metadata, 'tokenEstimate', index),
    contenthash: String(requireMetadataValue(metadata, 'contentHash', index)),
  }
}

async function toTypedLanceRecords(table: RagIndexTable, records: RagIndexRecord[]): Promise<unknown> {
  if (typeof table.schema !== 'function') return records
  const schema = await table.schema()
  if (!schema) return records
  const lance = require('@lancedb/lancedb') as { makeArrowTable?: (rows: RagIndexRecord[], options: { schema: unknown }) => unknown }
  return typeof lance.makeArrowTable === 'function'
    ? lance.makeArrowTable(records, { schema })
    : records
}

export async function processDocumentsInline({
  docs,
  embeddingConfig,
  table,
  onProgress,
  embeddings: injectedEmbeddings,
}: ProcessDocumentsInlineInput): Promise<{ added: number }> {
  if (!docs || docs.length === 0) throw new Error('No documents provided')
  const embeddings = injectedEmbeddings ?? createTransformersEmbeddings(embeddingConfig ?? null)
  const batchSize = 32
  const batches: RagIndexDocument[][] = []
  for (let index = 0; index < docs.length; index += batchSize) batches.push(docs.slice(index, index + batchSize))

  const allVectors: number[][] = []
  for (let index = 0; index < batches.length; index += 1) {
    const batch = batches[index]
    if (process.env.AIDOC_EVAL_MODE === 'obbase-real') {
      console.log(
        `rag_vectors embedding batch ${index + 1}/${batches.length}: firstChunk=${batch[0]?.metadata?.chunkId}, docs=${batch.length}`,
      )
    }
    const vectors = await embeddings.embedDocuments(batch.map((document) => document.pageContent))
    allVectors.push(...vectors)
    onProgress?.({ stage: 'embedding', progress: (index + 1) / batches.length })
  }

  const normalized = docs.map(normalizeDocumentMetadata)
  const records: RagIndexRecord[] = docs.map((document, index) => ({
    vector: allVectors[index],
    text: document.pageContent,
    ...normalized[index],
  }))
  await table.add(await toTypedLanceRecords(table, records))
  onProgress?.({ stage: 'done' })
  return { added: records.length }
}
