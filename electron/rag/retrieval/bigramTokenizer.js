const CJK_RANGES = [
  [0x3400, 0x4dbf],   // CJK Extension A
  [0x4e00, 0x9fff],   // CJK Unified Ideographs (Basic)
  [0xf900, 0xfaff],   // CJK Compatibility Ideographs
]

function isCjkCodePoint(cp) {
  for (const [lo, hi] of CJK_RANGES) {
    if (cp >= lo && cp <= hi) return true
  }
  return false
}

function isAsciiAlnumExtended(cp) {
  // 0-9, A-Z, a-z, '_', '-'
  return (
    (cp >= 0x30 && cp <= 0x39) ||
    (cp >= 0x41 && cp <= 0x5a) ||
    (cp >= 0x61 && cp <= 0x7a) ||
    cp === 0x5f ||
    cp === 0x2d
  )
}

function emitAsciiToken(buffer, out) {
  if (buffer.length === 0) return
  out.push(buffer.toLowerCase())
}

function emitCjkBigrams(buffer, out) {
  if (buffer.length === 0) return
  if (buffer.length === 1) {
    out.push(buffer)
    return
  }
  for (let i = 0; i + 1 < buffer.length; i++) {
    out.push(buffer.slice(i, i + 2))
  }
}

function tokenize(text) {
  if (typeof text !== 'string' || text.length === 0) return []

  const out = []
  let asciiBuf = ''
  let cjkBuf = ''

  for (const ch of text) {
    const cp = ch.codePointAt(0)
    if (isAsciiAlnumExtended(cp)) {
      if (cjkBuf) {
        emitCjkBigrams(cjkBuf, out)
        cjkBuf = ''
      }
      asciiBuf += ch
    } else if (isCjkCodePoint(cp)) {
      if (asciiBuf) {
        emitAsciiToken(asciiBuf, out)
        asciiBuf = ''
      }
      cjkBuf += ch
    } else {
      if (asciiBuf) {
        emitAsciiToken(asciiBuf, out)
        asciiBuf = ''
      }
      if (cjkBuf) {
        emitCjkBigrams(cjkBuf, out)
        cjkBuf = ''
      }
    }
  }
  emitAsciiToken(asciiBuf, out)
  emitCjkBigrams(cjkBuf, out)
  return out
}

module.exports = {
  CJK_RANGES,
  tokenize,
}
