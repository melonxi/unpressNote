function buildSystemPrompt(count) {
  return [
    `你是 query 改写助手。给定一个检索问题，请生成 ${count} 个表述不同但语义相同的改写问题，每行一个。`,
    '- 用同义词或近义词替换关键词。',
    '- 调整语序或问法（陈述 ↔ 疑问 ↔ "如何"/"怎样"）。',
    '- 保持核心实体和限定条件不变。',
    '- 不要解释，不要列点编号，每行一个改写，不加引号或 Markdown 标记。',
    '- 不要输出原问题。',
  ].join('\n')
}

function buildUserPrompt(question) {
  return [
    `原问题：${question}`,
    '',
    '改写：',
  ].join('\n')
}

function parseRewrites(text, { count, original }) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .map((line) => line.replace(/^[-*•·]\s*/, ''))
    .map((line) => line.replace(/^\d+[.)、]\s*/, ''))
    .map((line) => line.replace(/^["「『]|["」』]$/g, '').trim())
    .filter((line) => line.length > 0)

  const seen = new Set([original.trim().toLowerCase()])
  const rewrites = []
  for (const line of lines) {
    const key = line.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    rewrites.push(line)
    if (rewrites.length >= count) break
  }
  return rewrites
}

function buildResult({ original, rewrites, ms, skipped, error }) {
  const queries = [original, ...rewrites]
  return {
    queries,
    rewrites,
    original,
    ms,
    skipped,
    error: error ?? null,
  }
}

export function expandQuery(options = {}) {
  const { generate } = options
  if (typeof generate !== 'function') {
    throw new Error('expandQuery requires a generate({ messages }) => { text } function')
  }
  return runExpandQuery(options)
}

async function runExpandQuery({
  question,
  generate,
  count = 2,
  minLength = 12,
  now = Date.now,
}) {
  const original = typeof question === 'string' ? question : ''
  const trimmedQ = original.trim()

  if (trimmedQ.length === 0) {
    return buildResult({
      original,
      rewrites: [],
      ms: 0,
      skipped: true,
      error: 'empty question',
    })
  }
  if (original.length < minLength) {
    return buildResult({
      original,
      rewrites: [],
      ms: 0,
      skipped: true,
    })
  }

  const messages = [
    { role: 'system', content: buildSystemPrompt(count) },
    { role: 'user', content: buildUserPrompt(original) },
  ]
  const t0 = now()
  let result
  try {
    result = await generate({ messages })
  } catch (err) {
    const t1 = now()
    return buildResult({
      original,
      rewrites: [],
      ms: t1 - t0,
      skipped: false,
      error: err?.message ?? String(err),
    })
  }
  const t1 = now()
  const text = result?.text ?? ''
  const rewrites = parseRewrites(text, { count, original })
  if (rewrites.length === 0 && (typeof text !== 'string' || text.trim().length === 0)) {
    return buildResult({
      original,
      rewrites: [],
      ms: t1 - t0,
      skipped: false,
      error: 'no valid rewrites',
    })
  }
  return buildResult({
    original,
    rewrites,
    ms: t1 - t0,
    skipped: false,
    error: null,
  })
}
