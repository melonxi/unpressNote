const { hashStable, normalizeString } = require('./evidenceContracts')

const CATALOG_SCHEMA_VERSION = 1

function normalizeCatalog(input = []) {
  const seen = new Set()
  const documents = []
  for (const item of (Array.isArray(input) ? input : [])) {
    const id = normalizeString(item?.id || item?.noteId)
    if (!id || seen.has(id)) continue
    seen.add(id)
    documents.push({
      id,
      title: normalizeString(item?.title) || id,
      parentId: normalizeString(item?.parentId ?? item?.parent_id) || null,
      updatedAt: normalizeString(item?.updatedAt ?? item?.updated_at) || null,
      path: normalizeString(item?.path) || null,
    })
  }
  documents.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
  const corpusRevision = hashStable(documents.map((document) => [
    document.id,
    document.updatedAt,
    document.title,
  ]))
  return { schemaVersion: CATALOG_SCHEMA_VERSION, documents, corpusRevision }
}

function encodeCatalogCursor(value) {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

function decodeCatalogCursor(value) {
  try {
    const parsed = JSON.parse(Buffer.from(String(value || ''), 'base64url').toString('utf8'))
    if (!parsed || parsed.v !== 1 || !Number.isInteger(parsed.offset) || parsed.offset < 0) return null
    return parsed
  } catch {
    return null
  }
}

module.exports = {
  CATALOG_SCHEMA_VERSION,
  decodeCatalogCursor,
  encodeCatalogCursor,
  normalizeCatalog,
}
