const PREVIEW_MAX_CHARS = 120

function compactText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

function truncatePreview(text, maxChars = PREVIEW_MAX_CHARS) {
  const compact = compactText(text)
  if (compact.length <= maxChars) return compact
  return `${compact.slice(0, maxChars - 1)}...`
}

function normalizeHeadingPath(headingPath) {
  if (!headingPath) return []
  if (Array.isArray(headingPath)) return headingPath.filter(Boolean).map(String)
  try {
    return Array.from(headingPath).filter(Boolean).map(String)
  } catch {
    return []
  }
}

export function toEvidenceList(results, { getNoteTitle = () => 'Unknown Note' } = {}) {
  if (!Array.isArray(results)) return []

  return results
    .filter((result) => Array.isArray(result) && result.length === 2 && result[0]?.pageContent)
    .map(([doc, score], index) => {
      const metadata = doc.metadata || {}
      const noteId = String(metadata.noteId || '')
      const headingPath = normalizeHeadingPath(metadata.headingPath)
      return {
        citationId: index + 1,
        noteId,
        chunkId: String(metadata.chunkId || `${noteId}::${metadata.chunkIndex ?? index}`),
        chunkIndex: Number.isFinite(metadata.chunkIndex) ? metadata.chunkIndex : index,
        headingPath,
        headingLabel: headingPath.join(' / '),
        blockType: metadata.blockType || '',
        contentHash: metadata.contentHash || '',
        noteTitle: getNoteTitle(noteId) || 'Unknown Note',
        score,
        preview: truncatePreview(doc.pageContent),
        content: String(doc.pageContent),
      }
    })
}

export function buildEvidenceContext(evidence) {
  return evidence.map((item) => {
    const heading = item.headingLabel ? ` / ${item.headingLabel}` : ''
    return [
      `[${item.citationId}] ${item.noteTitle}${heading}`,
      `noteId: ${item.noteId}`,
      `chunkId: ${item.chunkId}`,
      `content: ${item.content}`,
    ].join('\n')
  }).join('\n\n')
}

export function buildGroundedMessages({ history = [], question, evidence }) {
  const evidenceContext = buildEvidenceContext(evidence)
  const systemMessage = {
    role: 'system',
    content: [
      '你是一个个人知识库 RAG 助手。',
      '你只能基于下面编号证据回答用户问题，不能把证据外的信息当作事实。',
      '必须在关键结论后使用引用编号，例如 [1] 或 [1][3]。',
      '只能引用下面证据里的有效 citationId，并且必须用方括号格式；不要用 ①/②、项目序号、笔记名或 chunkId 代替 citationId。',
      '引用必须直接支撑同一句里的关键事实或同一条 claim；不要引用只是主题相关但不直接支撑该句的证据。',
      '如果某个关键事实没有直接支撑它的证据，就删掉这个事实或说明证据不足，不要硬挂引用。',
      '如果证据不足，请直接说明“我不知道”，并简短说明缺少什么证据。',
      '',
      '证据：',
      evidenceContext || '无可用证据。',
    ].join('\n'),
  }

  return [
    ...history,
    systemMessage,
    { role: 'user', content: question },
  ]
}

export function parseCitationMarkers(text) {
  const ids = []
  const seen = new Set()
  const pattern = /\[(\d+)\]/g
  let match

  while ((match = pattern.exec(String(text || ''))) !== null) {
    const id = Number(match[1])
    if (!Number.isFinite(id) || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }

  return ids
}

export function validateCitations(answer, evidence) {
  const citationIds = parseCitationMarkers(answer)
  const byId = new Map(evidence.map((item) => [item.citationId, item]))
  const usedCitations = citationIds
    .map((id) => byId.get(id))
    .filter(Boolean)
  const invalidCitationIds = citationIds.filter((id) => !byId.has(id))

  return {
    citationIds,
    usedCitations,
    invalidCitationIds,
  }
}
