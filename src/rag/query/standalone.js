const SYSTEM_PROMPT = [
  '你是 query 重写助手。把用户的最新问题改写成一个独立的、能脱离上下文检索的完整问题。',
  '- 只输出改写后的问题，不要解释，不要加引号、序号、Markdown 标记。',
  '- 把指代（"它/那个/这种"）替换为它实际指向的事物。',
  '- 把省略补全（"再举一个例子" → "再举一个 X 的例子"）。',
  '- 若最新问题已经独立（无指代、无省略），原样输出。',
].join('\n')

const DIALOG_ROLES = new Set(['user', 'assistant'])

function isDialogMessage(message) {
  return message
    && typeof message === 'object'
    && DIALOG_ROLES.has(message.role)
    && typeof message.content === 'string'
}

function renderHistoryMessage(message) {
  const speaker = message.role === 'user' ? '用户' : '助手'
  return `${speaker}：${message.content}`
}

function takeRecentTurns(history, maxHistoryTurns) {
  const dialog = history.filter(isDialogMessage)
  const max = Math.max(0, maxHistoryTurns * 2)
  return dialog.slice(-max)
}

function capByChars(rendered, maxHistoryChars) {
  if (rendered.length === 0) return rendered
  const lines = [...rendered]
  let total = lines.reduce((sum, line) => sum + line.length + 1, -1)
  while (lines.length > 0 && total > maxHistoryChars) {
    const dropped = lines.shift()
    total -= dropped.length + 1
  }
  return lines
}

function buildUserPrompt(historyLines, question) {
  if (historyLines.length === 0) return null
  return [
    '对话历史：',
    historyLines.join('\n'),
    '',
    `最新问题：${question}`,
    '',
    '独立问题：',
  ].join('\n')
}

function buildResult({ original, rewritten, ms, skipped, error }) {
  return {
    rewritten,
    original,
    ms,
    skipped,
    error: error ?? null,
  }
}

export function standaloneQuery(options = {}) {
  const { generate } = options
  if (typeof generate !== 'function') {
    throw new Error('standaloneQuery requires a generate({ messages }) => { text } function')
  }
  return runStandaloneQuery(options)
}

async function runStandaloneQuery({
  question,
  history = [],
  generate,
  maxHistoryTurns = 4,
  maxHistoryChars = 1500,
  now = Date.now,
}) {
  const original = typeof question === 'string' ? question : ''
  const trimmedQ = original.trim()

  if (trimmedQ.length === 0) {
    return buildResult({
      original,
      rewritten: original,
      ms: 0,
      skipped: true,
      error: 'empty question',
    })
  }

  const recent = takeRecentTurns(Array.isArray(history) ? history : [], maxHistoryTurns)
  if (recent.length === 0) {
    return buildResult({
      original,
      rewritten: original,
      ms: 0,
      skipped: true,
    })
  }

  const renderedLines = capByChars(recent.map(renderHistoryMessage), maxHistoryChars)
  const userPrompt = buildUserPrompt(renderedLines, original)
  if (!userPrompt) {
    return buildResult({
      original,
      rewritten: original,
      ms: 0,
      skipped: true,
    })
  }

  const t0 = now()
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: userPrompt },
  ]
  let result
  try {
    result = await generate({ messages })
  } catch (err) {
    const t1 = now()
    return buildResult({
      original,
      rewritten: original,
      ms: t1 - t0,
      skipped: false,
      error: err?.message ?? String(err),
    })
  }
  const t1 = now()
  const text = (result?.text ?? '').trim()
  return buildResult({
    original,
    rewritten: text || original,
    ms: t1 - t0,
    skipped: false,
    error: text ? null : 'empty rewrite',
  })
}
