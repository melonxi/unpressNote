const FlexSearch = require('flexsearch')

const { tokenize: defaultTokenize } = require('./bigramTokenizer')

function whitespaceTokenize(s) {
  return s.split(' ').filter(Boolean)
}

async function buildKeywordIndex({ table, tokenizer = defaultTokenize, now = () => Date.now() }) {
  const index = new FlexSearch.Index({ tokenize: whitespaceTokenize })
  const idToRow = new Map()
  let chunkCount = 0

  const rows = await table.toArray()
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

module.exports = {
  buildKeywordIndex,
}
