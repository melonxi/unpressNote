export function formatRagScore(score) {
  return Number.isFinite(score) ? score.toFixed(4) : 'n/a'
}

export function formatRagResultForDisplay(result) {
  if (!Array.isArray(result) || result.length !== 2) {
    return '[Error: Invalid result format] Unable to process this result'
  }
  const [document, score] = result
  return `[Score: ${formatRagScore(score)}] ${document?.pageContent || ''}`
}
