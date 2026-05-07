const FlexSearch = require('flexsearch')

const { tokenize: defaultTokenize } = require('./bigramTokenizer')
const { mapRagSearchResultItem, normalizeHeadingPath } = require('../../embedding/ragVectorIndex')
const { buildPreview, buildTraceId } = require('./vectorRetriever')

function whitespaceTokenize(s) {
  return s.split(' ').filter(Boolean)
}

async function buildKeywordIndex({ table, tokenizer = defaultTokenize, now = () => Date.now() }) {
  const index = new FlexSearch.Index({ tokenize: whitespaceTokenize })
  const idToRow = new Map()
  let chunkCount = 0

  const rows = typeof table.toArray === 'function'
    ? await table.toArray()
    : await (async () => {
        const rowCount = await table.countRows()
        return rowCount > 0 ? table.query().limit(rowCount).toArray() : []
      })()
  for (const row of rows) {
    const id = row?.chunkid
    if (typeof id !== 'string' || id.length === 0) continue
    idToRow.set(id, row)
    const tokens = tokenizer(row.text || '')
    if (tokens.length > 0) {
      index.add(id, tokens.join(' '))
      chunkCount += 1
    }
  }

  return { index, idToRow, chunkCount, builtAtMs: now() }
}

async function retrieveKeywordCandidates({
  query,
  k = 5,
  noteId = null,
  keywordIndex,
  tokenizer = defaultTokenize,
  questionId = null,
  now = () => Date.now(),
}) {
  const t0 = now()
  const tokens = tokenizer(query || '')
  const tTok = now()

  const staleIds = []
  let rawIds = []

  if (tokens.length > 0) {
    const queryString = tokens.join(' ')
    rawIds = keywordIndex.index.search(queryString, k * 4) || []
  }
  const tSearch = now()

  const candidates = []
  for (const id of rawIds) {
    const row = keywordIndex.idToRow.get(id)
    if (!row) {
      staleIds.push(id)
      continue
    }
    const [document] = mapRagSearchResultItem(row)
    if (noteId && document.metadata.noteId !== noteId) continue
    candidates.push({
      rank: candidates.length + 1,
      distance: null,
      displaySimilarity: null,
      pageContent: document.pageContent,
      metadata: {
        ...document.metadata,
        headingPath: normalizeHeadingPath(document.metadata.headingPath),
      },
    })
    if (candidates.length >= k) break
  }

  const tEnd = now()

  const trace = {
    traceId: buildTraceId({ questionId, timestamp: tEnd }),
    retriever: 'keyword',
    query,
    k,
    noteId,
    tokenCount: tokens.length,
    staleIds,
    timings: {
      tokenizeMs: tTok - t0,
      searchMs: tSearch - tTok,
      totalMs: tEnd - t0,
    },
    candidates: candidates.map((c) => ({
      rank: c.rank,
      noteId: c.metadata.noteId,
      chunkId: c.metadata.chunkId,
      headingPath: c.metadata.headingPath,
      blockType: c.metadata.blockType,
      distance: null,
      displaySimilarity: null,
      contentHash: c.metadata.contentHash,
      preview: buildPreview(c.pageContent),
    })),
  }

  return { candidates, trace }
}

module.exports = {
  buildKeywordIndex,
  retrieveKeywordCandidates,
}
