import { parseCitationMarkers } from './grounding'

export interface PresentableCitation {
  citationId?: unknown
  chunkId?: unknown
  noteId?: unknown
  chunkIndex?: unknown
}

export interface CitationBearingMessage<TCitation extends PresentableCitation> {
  content?: unknown
  citations?: TCitation[] | null
  ragInfo?: TCitation[] | null
  toolCalls?: Array<{ evidence?: TCitation[] | null }> | null
}

export function normalizeCitationId(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null
  }
  const match = String(value ?? '').trim().match(/^\[?(\d+)\]?$/)
  if (!match) return null
  const citationId = Number(match[1])
  return Number.isInteger(citationId) && citationId > 0 ? citationId : null
}

export function citationEvidenceKey(citation: PresentableCitation): string {
  const citationId = normalizeCitationId(citation.citationId)
  if (citationId != null) return `citation-${citationId}`
  return `chunk-${String(citation.chunkId || citation.noteId || 'unknown')}-${String(citation.chunkIndex ?? 'unknown')}`
}

export function collectMessageEvidence<TCitation extends PresentableCitation>(
  message: CitationBearingMessage<TCitation>,
): TCitation[] {
  const sources = [
    ...(Array.isArray(message.citations) ? message.citations : []),
    ...(Array.isArray(message.ragInfo) ? message.ragInfo : []),
    ...(Array.isArray(message.toolCalls)
      ? message.toolCalls.flatMap((call) => Array.isArray(call?.evidence) ? call.evidence : [])
      : []),
  ]
  const unique = new Map<string, TCitation>()
  for (const citation of sources) {
    const key = citationEvidenceKey(citation)
    const existing = unique.get(key)
    // The top-level citations are the renderer's preferred public shape. Tool
    // evidence fills fields that may be missing on older persisted messages.
    unique.set(key, existing ? { ...citation, ...existing } : citation)
  }
  return [...unique.values()]
}

export function partitionCitationEvidence<TCitation extends PresentableCitation>(
  answer: unknown,
  evidence: readonly TCitation[],
): { cited: TCitation[]; candidates: TCitation[]; invalidCitationIds: number[] } {
  const byId = new Map<number, TCitation>()
  for (const citation of evidence) {
    const citationId = normalizeCitationId(citation.citationId)
    if (citationId != null && !byId.has(citationId)) byId.set(citationId, citation)
  }
  const markers = parseCitationMarkers(answer)
  const cited = markers
    .map((citationId) => byId.get(citationId))
    .filter((citation): citation is TCitation => Boolean(citation))
  const citedIds = new Set(cited.map((citation) => normalizeCitationId(citation.citationId)))
  return {
    cited,
    candidates: evidence.filter((citation) => !citedIds.has(normalizeCitationId(citation.citationId))),
    invalidCitationIds: markers.filter((citationId) => !byId.has(citationId)),
  }
}

