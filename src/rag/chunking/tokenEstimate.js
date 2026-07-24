/**
 * Lightweight token budget estimates for CJK-heavy personal notes.
 *
 * Calibrated roughly for bge-m3-class tokenizers on Chinese text
 * (~1 token / CJK char; ~4 ASCII chars / token). Prefer slight over-estimate
 * so chunk and expansion budgets do not silently overrun.
 *
 * profile:
 *   - 'embedding': used by chunker (default)
 *   - 'generation': used by context expansion / prompt budgets
 */

const PROFILES = {
  embedding: { cjkWeight: 1, asciiWeight: 0.25, otherWeight: 0.5 },
  // Generation models often pack CJK similarly; keep same defaults until calibrated per model.
  generation: { cjkWeight: 1, asciiWeight: 0.25, otherWeight: 0.5 },
}

function isCjkCodePoint(cp) {
  return (
    (cp >= 0x3400 && cp <= 0x4dbf)
    || (cp >= 0x4e00 && cp <= 0x9fff)
    || (cp >= 0xf900 && cp <= 0xfaff)
  )
}

function isAsciiAlnumOrSpace(cp) {
  return (
    cp === 0x20
    || cp === 0x09
    || cp === 0x0a
    || cp === 0x0d
    || (cp >= 0x30 && cp <= 0x39)
    || (cp >= 0x41 && cp <= 0x5a)
    || (cp >= 0x61 && cp <= 0x7a)
  )
}

export function getTokenEstimateProfile(name = 'embedding') {
  return PROFILES[name] || PROFILES.embedding
}

export function estimateTokens(text, options = {}) {
  if (!text) return 0
  const profile = typeof options === 'string'
    ? getTokenEstimateProfile(options)
    : { ...getTokenEstimateProfile(options.profile), ...options }

  const cjkWeight = Number(profile.cjkWeight) || 1
  const asciiWeight = Number(profile.asciiWeight) || 0.25
  const otherWeight = Number(profile.otherWeight) || 0.5

  let total = 0
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0)
    if (isCjkCodePoint(cp)) total += cjkWeight
    else if (isAsciiAlnumOrSpace(cp)) total += asciiWeight
    else total += otherWeight
  }
  return Math.max(0, Math.ceil(total))
}

/**
 * Upper bound on characters that could still fit under a token budget
 * when text is pure ASCII (lightest density). Used only as a scan limit;
 * callers must still measure with estimateTokens on real slices.
 */
export function maxScanCharsForTokenBudget(tokenBudget, options = {}) {
  const profile = typeof options === 'string'
    ? getTokenEstimateProfile(options)
    : { ...getTokenEstimateProfile(options.profile), ...options }
  const asciiWeight = Number(profile.asciiWeight) || 0.25
  const budget = Math.max(0, Number(tokenBudget) || 0)
  return Math.max(1, Math.ceil(budget / asciiWeight))
}

/**
 * Conservative char length for pure-CJK density (heaviest common density).
 * Useful when a single linear window is required.
 */
export function minCharsForTokenBudget(tokenBudget, options = {}) {
  const profile = typeof options === 'string'
    ? getTokenEstimateProfile(options)
    : { ...getTokenEstimateProfile(options.profile), ...options }
  const cjkWeight = Number(profile.cjkWeight) || 1
  const budget = Math.max(0, Number(tokenBudget) || 0)
  return Math.max(1, Math.floor(budget / cjkWeight))
}
