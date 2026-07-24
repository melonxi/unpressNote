/**
 * Single entry for validating external ids and building LanceDB filter predicates.
 * NOTE_ID_PATTERN forbids quotes/spaces so either quote style is injection-safe after assert.
 */

const NOTE_ID_PATTERN = /^[A-Za-z0-9_\-:]+$/

function assertSafeNoteId(noteId) {
  if (noteId == null) return
  if (typeof noteId !== 'string' || !NOTE_ID_PATTERN.test(noteId)) {
    throw new Error('noteId contains unsupported characters for RAG retrieval filter')
  }
}

/** Same character rules for chat ids used in LanceDB filters. */
function assertSafeChatId(chatId) {
  if (chatId == null) return
  if (typeof chatId !== 'string' || !NOTE_ID_PATTERN.test(chatId)) {
    throw new Error('chatId contains unsupported characters for vector store filter')
  }
}

function escapeSqlString(value) {
  return String(value).replace(/'/g, "''")
}

function buildNoteIdEqualsWhere(noteId) {
  assertSafeNoteId(noteId)
  if (noteId == null || noteId === '') {
    throw new Error('noteId is required for filter predicate')
  }
  return `noteid = '${escapeSqlString(noteId)}'`
}

function buildChatIdEqualsWhere(chatId) {
  assertSafeChatId(chatId)
  if (chatId == null || chatId === '') {
    throw new Error('chatId is required for filter predicate')
  }
  return `chatid = '${escapeSqlString(chatId)}'`
}

function buildChunkIdsInWhere(noteId, chunkIds) {
  assertSafeNoteId(noteId)
  const ids = Array.from(chunkIds || []).filter((id) => typeof id === 'string' && id.length > 0)
  if (ids.length === 0) {
    return `${buildNoteIdEqualsWhere(noteId)} AND 1 = 0`
  }
  const list = ids.map((id) => `'${escapeSqlString(id)}'`).join(', ')
  return `${buildNoteIdEqualsWhere(noteId)} AND chunkid IN (${list})`
}

module.exports = {
  NOTE_ID_PATTERN,
  assertSafeNoteId,
  assertSafeChatId,
  escapeSqlString,
  buildNoteIdEqualsWhere,
  buildChatIdEqualsWhere,
  buildChunkIdsInWhere,
}
