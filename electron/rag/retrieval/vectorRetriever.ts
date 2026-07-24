import { mapRagSearchResultItem, normalizeHeadingPath } from '../../embedding/ragVectorIndex'
import type { RagCandidate, RagMetadata } from './types'

const { NOTE_ID_PATTERN, assertSafeNoteId, buildNoteIdEqualsWhere } = require('../noteIdSql') as {
  NOTE_ID_PATTERN: RegExp
  assertSafeNoteId(noteId?: string | null): void
  buildNoteIdEqualsWhere(noteId: string): string
}

export const TRACE_PREVIEW_MAX_CHARS = 200

interface SearchChain {
  distanceType(name: string): SearchChain
  limit(limit: number): SearchChain
  where(filter: string): SearchChain
  toArray(): Promise<unknown[]>
}

interface VectorTable { search(vector: number[]): SearchChain }
interface Embeddings { config: { interfaceType?: string; model?: string }; embedQuery(query: string): Promise<number[]> }

function buildPreview(text: unknown): string {
  if (typeof text !== 'string') return ''
  const collapsed = text.replace(/\s+/g, ' ').trim()
  return collapsed.length <= TRACE_PREVIEW_MAX_CHARS ? collapsed : `${collapsed.slice(0, TRACE_PREVIEW_MAX_CHARS)}...`
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function formatYyyymmddUtc(date: Date): string {
  return `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}`
}

function buildTraceId({ questionId, timestamp }: { questionId?: string | null; timestamp: number }): string {
  return `rt-${formatYyyymmddUtc(new Date(timestamp))}-${questionId || String(timestamp)}`
}

function asCandidate(row: unknown, index: number): RagCandidate {
  const [document, rawDistance] = mapRagSearchResultItem(row as Parameters<typeof mapRagSearchResultItem>[0])
  const distance = Number(rawDistance)
  const metadata = document.metadata as RagMetadata
  return {
    rank: index + 1,
    distance: Number.isFinite(distance) ? distance : null,
    displaySimilarity: Number.isFinite(distance) ? 1 - distance : 0,
    pageContent: typeof document.pageContent === 'string' ? document.pageContent : String(document.pageContent ?? ''),
    metadata: { ...metadata, headingPath: normalizeHeadingPath(metadata.headingPath) as string[] },
  }
}

async function retrieveVectorCandidates({
  query,
  queryVector = null,
  k = 5,
  noteId = null,
  table,
  embeddings,
  questionId = null,
  now = () => Date.now(),
}: {
  query: string
  queryVector?: number[] | null
  k?: number
  noteId?: string | null
  table: VectorTable
  embeddings: Embeddings
  questionId?: string | null
  now?: () => number
}): Promise<{ candidates: RagCandidate[]; trace: Record<string, unknown> }> {
  assertSafeNoteId(noteId)
  const startedAt = now()
  const resolvedVector = queryVector ?? await embeddings.embedQuery(query)
  const afterEmbedding = now()
  let searchChain = table.search(resolvedVector).distanceType('cosine').limit(k)
  if (noteId) searchChain = searchChain.where(buildNoteIdEqualsWhere(noteId))
  const searchStartedAt = now()
  const rows = await searchChain.toArray()
  const searchFinishedAt = now()
  const candidates = rows.map(asCandidate)
  const finishedAt = now()
  return {
    candidates,
    trace: {
      traceId: buildTraceId({ questionId, timestamp: finishedAt }),
      retriever: 'vector',
      query,
      k,
      noteId,
      embedding: {
        provider: embeddings.config.interfaceType,
        model: embeddings.config.model,
        dim: resolvedVector.length,
      },
      timings: { embedMs: queryVector === null ? afterEmbedding - startedAt : 0, searchMs: searchFinishedAt - searchStartedAt, totalMs: finishedAt - startedAt },
      candidates: candidates.map((candidate) => ({
        rank: candidate.rank,
        noteId: candidate.metadata?.noteId,
        chunkId: candidate.metadata?.chunkId,
        headingPath: candidate.metadata?.headingPath,
        blockType: candidate.metadata?.blockType,
        distance: candidate.distance,
        displaySimilarity: candidate.displaySimilarity,
        contentHash: candidate.metadata?.contentHash,
        preview: buildPreview(candidate.pageContent),
      })),
    },
  }
}

export { NOTE_ID_PATTERN, assertSafeNoteId, buildPreview, buildTraceId, retrieveVectorCandidates }
