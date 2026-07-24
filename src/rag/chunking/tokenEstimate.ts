/**
 * Lightweight token budget estimates for CJK-heavy personal notes.
 *
 * Calibrated roughly for bge-m3-class tokenizers on Chinese text
 * (~1 token / CJK char; ~4 ASCII chars / token). Prefer slight over-estimate
 * so chunk and expansion budgets do not silently overrun.
 */

export type TokenEstimateProfileName = 'embedding' | 'generation'

export interface TokenEstimateProfile {
  cjkWeight: number
  asciiWeight: number
  otherWeight: number
}

export interface TokenEstimateOptions extends Partial<TokenEstimateProfile> {
  profile?: TokenEstimateProfileName | string
}

export type TokenEstimateInput = TokenEstimateProfileName | TokenEstimateOptions

const PROFILES: Record<TokenEstimateProfileName, TokenEstimateProfile> = {
  embedding: { cjkWeight: 1, asciiWeight: 0.25, otherWeight: 0.5 },
  generation: { cjkWeight: 1, asciiWeight: 0.25, otherWeight: 0.5 },
}

function isCjkCodePoint(codePoint: number): boolean {
  return (
    (codePoint >= 0x3400 && codePoint <= 0x4dbf)
    || (codePoint >= 0x4e00 && codePoint <= 0x9fff)
    || (codePoint >= 0xf900 && codePoint <= 0xfaff)
  )
}

function isAsciiAlnumOrSpace(codePoint: number): boolean {
  return (
    codePoint === 0x20
    || codePoint === 0x09
    || codePoint === 0x0a
    || codePoint === 0x0d
    || (codePoint >= 0x30 && codePoint <= 0x39)
    || (codePoint >= 0x41 && codePoint <= 0x5a)
    || (codePoint >= 0x61 && codePoint <= 0x7a)
  )
}

export function getTokenEstimateProfile(name: string = 'embedding'): TokenEstimateProfile {
  return PROFILES[name as TokenEstimateProfileName] ?? PROFILES.embedding
}

function resolveProfile(options: TokenEstimateInput = {}): TokenEstimateProfile {
  if (typeof options === 'string') return getTokenEstimateProfile(options)
  return { ...getTokenEstimateProfile(options.profile), ...options }
}

export function estimateTokens(text: unknown, options: TokenEstimateInput = {}): number {
  if (!text) return 0
  const profile = resolveProfile(options)
  const cjkWeight = Number(profile.cjkWeight) || 1
  const asciiWeight = Number(profile.asciiWeight) || 0.25
  const otherWeight = Number(profile.otherWeight) || 0.5

  let total = 0
  for (const character of String(text)) {
    const codePoint = character.codePointAt(0)
    if (codePoint === undefined) continue
    if (isCjkCodePoint(codePoint)) total += cjkWeight
    else if (isAsciiAlnumOrSpace(codePoint)) total += asciiWeight
    else total += otherWeight
  }
  return Math.max(0, Math.ceil(total))
}

/**
 * Upper bound on characters that could still fit under a token budget when text
 * is pure ASCII. Callers still measure real slices with `estimateTokens`.
 */
export function maxScanCharsForTokenBudget(tokenBudget: unknown, options: TokenEstimateInput = {}): number {
  const asciiWeight = Number(resolveProfile(options).asciiWeight) || 0.25
  const budget = Math.max(0, Number(tokenBudget) || 0)
  return Math.max(1, Math.ceil(budget / asciiWeight))
}

/**
 * Conservative char length for pure-CJK density (the heaviest common density).
 */
export function minCharsForTokenBudget(tokenBudget: unknown, options: TokenEstimateInput = {}): number {
  const cjkWeight = Number(resolveProfile(options).cjkWeight) || 1
  const budget = Math.max(0, Number(tokenBudget) || 0)
  return Math.max(1, Math.floor(budget / cjkWeight))
}
