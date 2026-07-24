export interface RagDisplayDocument {
  pageContent?: unknown
}

function pageContentOf(value: unknown): unknown {
  if (!value || typeof value !== 'object' || !('pageContent' in value)) return undefined
  return value.pageContent
}

export function formatRagScore(score: unknown): string {
  return typeof score === 'number' && Number.isFinite(score) ? score.toFixed(4) : 'n/a'
}

export function formatRagResultForDisplay(result: unknown): string {
  if (!Array.isArray(result) || result.length !== 2) {
    return '[Error: Invalid result format] Unable to process this result'
  }
  const [document, score] = result
  return `[Score: ${formatRagScore(score)}] ${pageContentOf(document) || ''}`
}
