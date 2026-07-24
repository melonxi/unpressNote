/**
 * CJS mirror of src/rag/chunking/tokenEstimate.ts — keep algorithms in sync
 * (covered by electron/rag/tokenEstimate.contract.test.ts).
 */

interface TokenEstimateProfile {
  cjkWeight: number
  asciiWeight: number
  otherWeight: number
}

type TokenEstimateOptions = Partial<TokenEstimateProfile> & { profile?: keyof typeof PROFILES }

const PROFILES = {
  embedding: { cjkWeight: 1, asciiWeight: 0.25, otherWeight: 0.5 },
  generation: { cjkWeight: 1, asciiWeight: 0.25, otherWeight: 0.5 },
} as const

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

function getTokenEstimateProfile(name: keyof typeof PROFILES | string = 'embedding'): TokenEstimateProfile {
  return PROFILES[name as keyof typeof PROFILES] || PROFILES.embedding
}

function resolveProfile(options: TokenEstimateOptions | string = {}): TokenEstimateProfile {
  return typeof options === 'string'
    ? getTokenEstimateProfile(options)
    : { ...getTokenEstimateProfile(options.profile || 'embedding'), ...options }
}

function estimateTokens(text: unknown, options: TokenEstimateOptions | string = {}): number {
  if (!text) return 0
  const profile = resolveProfile(options)
  const cjkWeight = Number(profile.cjkWeight) || 1
  const asciiWeight = Number(profile.asciiWeight) || 0.25
  const otherWeight = Number(profile.otherWeight) || 0.5

  let total = 0
  for (const character of String(text)) {
    const codePoint = character.codePointAt(0) ?? 0
    if (isCjkCodePoint(codePoint)) total += cjkWeight
    else if (isAsciiAlnumOrSpace(codePoint)) total += asciiWeight
    else total += otherWeight
  }
  return Math.max(0, Math.ceil(total))
}

function maxScanCharsForTokenBudget(tokenBudget: unknown, options: TokenEstimateOptions | string = {}): number {
  const profile = resolveProfile(options)
  const asciiWeight = Number(profile.asciiWeight) || 0.25
  const budget = Math.max(0, Number(tokenBudget) || 0)
  return Math.max(1, Math.ceil(budget / asciiWeight))
}

function minCharsForTokenBudget(tokenBudget: unknown, options: TokenEstimateOptions | string = {}): number {
  const profile = resolveProfile(options)
  const cjkWeight = Number(profile.cjkWeight) || 1
  const budget = Math.max(0, Number(tokenBudget) || 0)
  return Math.max(1, Math.floor(budget / cjkWeight))
}

export {
  getTokenEstimateProfile,
  estimateTokens,
  maxScanCharsForTokenBudget,
  minCharsForTokenBudget,
}
