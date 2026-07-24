import CryptoJS from 'crypto-js'

/** SHA256 hex prefix length: 32 hex chars = 128 bits. */
export const CONTENT_HASH_HEX_LENGTH = 32
/** Legacy format used through P1-6 (8 hex = 32 bits). */
export const LEGACY_CONTENT_HASH_HEX_LENGTH = 8

export interface ContentHashOptions {
  length?: number
}

export function stableContentHash(
  text: unknown,
  { length = CONTENT_HASH_HEX_LENGTH }: ContentHashOptions = {},
): string {
  const hexLen = Number.isInteger(length) && length > 0 ? length : CONTENT_HASH_HEX_LENGTH
  return CryptoJS.SHA256(String(text)).toString().slice(0, hexLen)
}

export function isLegacyContentHash(hash: unknown): hash is string {
  return typeof hash === 'string'
    && /^[a-f0-9]+$/i.test(hash)
    && hash.length === LEGACY_CONTENT_HASH_HEX_LENGTH
}

export function isCurrentContentHash(hash: unknown): hash is string {
  return typeof hash === 'string'
    && /^[a-f0-9]+$/i.test(hash)
    && hash.length === CONTENT_HASH_HEX_LENGTH
}
