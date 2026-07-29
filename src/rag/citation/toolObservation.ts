import type { EvidenceItem } from './grounding'

/*
 * Agentic tools answer with a KnowledgeObservation (schemaVersion 3): evidence
 * lives under `data.items` and uses the model-facing field names (`text`,
 * `location`, `anchor.chunkId`). The chat UI stores evidence as EvidenceItem,
 * so tool results have to be translated before they reach a message.
 */

const PREVIEW_MAX_CHARS = 120

interface ObservationEvidenceItem {
  citationId?: unknown
  noteId?: unknown
  noteTitle?: unknown
  location?: unknown
  text?: unknown
  anchor?: { chunkId?: unknown } | null
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function truncatePreview(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim()
  return compact.length <= PREVIEW_MAX_CHARS ? compact : `${compact.slice(0, PREVIEW_MAX_CHARS - 1)}...`
}

function toEvidenceItem(value: unknown): EvidenceItem | null {
  const item = asRecord(value) as ObservationEvidenceItem
  const citationId = Number(item.citationId)
  const noteId = stringValue(item.noteId)
  if (!Number.isInteger(citationId) || citationId <= 0 || !noteId) return null

  const location = stringValue(item.location)
  const content = stringValue(item.text)
  return {
    citationId,
    noteId,
    chunkId: stringValue(asRecord(item.anchor).chunkId),
    headingPath: location ? location.split(' / ').filter(Boolean) : [],
    headingLabel: location,
    noteTitle: stringValue(item.noteTitle) || noteId,
    preview: truncatePreview(content),
    content,
  }
}

export function evidenceFromToolResult(result: unknown): EvidenceItem[] {
  const items = asRecord(asRecord(result).data).items
  if (!Array.isArray(items)) return []
  return items
    .map(toEvidenceItem)
    .filter((item): item is EvidenceItem => item !== null)
}

/*
 * citationId is issued once per unique chunk for the whole agent run, so the
 * same id reappearing in a later tool result is the same evidence, not a new
 * one. Later copies win: they may carry a longer excerpt.
 */
export function mergeEvidenceByCitationId(
  existing: readonly EvidenceItem[],
  incoming: readonly EvidenceItem[],
): EvidenceItem[] {
  const byCitationId = new Map<number, EvidenceItem>()
  for (const item of [...existing, ...incoming]) {
    byCitationId.set(item.citationId, item)
  }
  return [...byCitationId.values()].sort((a, b) => a.citationId - b.citationId)
}
