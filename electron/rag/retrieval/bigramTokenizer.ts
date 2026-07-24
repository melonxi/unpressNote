export const CJK_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xf900, 0xfaff],
]

function isCjkCodePoint(codePoint: number): boolean {
  return CJK_RANGES.some(([lower, upper]) => codePoint >= lower && codePoint <= upper)
}

function isAsciiAlnumExtended(codePoint: number): boolean {
  return (
    (codePoint >= 0x30 && codePoint <= 0x39) ||
    (codePoint >= 0x41 && codePoint <= 0x5a) ||
    (codePoint >= 0x61 && codePoint <= 0x7a) ||
    codePoint === 0x5f || codePoint === 0x2d
  )
}

function emitAsciiToken(buffer: string, output: string[]): void {
  if (buffer.length > 0) output.push(buffer.toLowerCase())
}

function emitCjkBigrams(buffer: string, output: string[]): void {
  if (buffer.length === 0) return
  if (buffer.length === 1) {
    output.push(buffer)
    return
  }
  for (let index = 0; index + 1 < buffer.length; index += 1) output.push(buffer.slice(index, index + 2))
}

function tokenize(text: unknown): string[] {
  if (typeof text !== 'string' || text.length === 0) return []
  const output: string[] = []
  let asciiBuffer = ''
  let cjkBuffer = ''
  for (const character of text) {
    const codePoint = character.codePointAt(0)
    if (codePoint === undefined) continue
    if (isAsciiAlnumExtended(codePoint)) {
      if (cjkBuffer) {
        emitCjkBigrams(cjkBuffer, output)
        cjkBuffer = ''
      }
      asciiBuffer += character
    } else if (isCjkCodePoint(codePoint)) {
      if (asciiBuffer) {
        emitAsciiToken(asciiBuffer, output)
        asciiBuffer = ''
      }
      cjkBuffer += character
    } else {
      if (asciiBuffer) {
        emitAsciiToken(asciiBuffer, output)
        asciiBuffer = ''
      }
      if (cjkBuffer) {
        emitCjkBigrams(cjkBuffer, output)
        cjkBuffer = ''
      }
    }
  }
  emitAsciiToken(asciiBuffer, output)
  emitCjkBigrams(cjkBuffer, output)
  return output
}

export { tokenize }
