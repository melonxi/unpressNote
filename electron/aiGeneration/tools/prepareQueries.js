/**
 * Query preparation for adaptive RAG: standalone rewrite + multi-query expansion.
 * When both steps need an LLM call, they are merged into one structured generation.
 */

const DIALOG_ROLES = new Set(['user', 'assistant'])
const DEFAULT_EXPAND_COUNT = 2
const DEFAULT_MIN_EXPAND_LENGTH = 12
const DEFAULT_MAX_HISTORY_TURNS = 4
const DEFAULT_MAX_HISTORY_CHARS = 1500

function isDialogMessage(message) {
  return message
    && typeof message === 'object'
    && DIALOG_ROLES.has(message.role)
    && typeof message.content === 'string'
}

function needsRewrite(history) {
  return Array.isArray(history) && history.some(isDialogMessage)
}

function needsExpand(question, minLength = DEFAULT_MIN_EXPAND_LENGTH) {
  return String(question || '').trim().length >= minLength
}

function takeRecentTurns(history, maxHistoryTurns) {
  const dialog = (Array.isArray(history) ? history : []).filter(isDialogMessage)
  return dialog.slice(-Math.max(0, maxHistoryTurns * 2))
}

function capByChars(lines, maxHistoryChars) {
  if (!lines.length) return lines
  const out = [...lines]
  let total = out.reduce((sum, line) => sum + line.length + 1, -1)
  while (out.length > 0 && total > maxHistoryChars) {
    const dropped = out.shift()
    total -= dropped.length + 1
  }
  return out
}

function renderHistoryMessage(message) {
  const speaker = message.role === 'user' ? '用户' : '助手'
  return `${speaker}：${message.content}`
}

function parseCombinedPrepareText(text, { original, expandCount }) {
  const raw = String(text || '').trim()
  if (!raw) return null

  let parsed = null
  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/)
    parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null

  const rewritten = typeof parsed.rewritten === 'string' && parsed.rewritten.trim()
    ? parsed.rewritten.trim()
    : original
  const expansionsRaw = Array.isArray(parsed.expansions)
    ? parsed.expansions
    : Array.isArray(parsed.queries)
      ? parsed.queries
      : []
  const seen = new Set([rewritten.toLowerCase()])
  const expansions = []
  for (const item of expansionsRaw) {
    const value = String(item || '').trim()
    if (!value) continue
    const key = value.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    expansions.push(value)
    if (expansions.length >= expandCount) break
  }
  return {
    rewritten,
    queries: [rewritten, ...expansions],
    expansions,
  }
}

function buildCombinedMessages({ question, historyLines, expandCount }) {
  const system = [
    '你是检索查询准备助手。同时完成两件事：',
    '1) 把最新问题改写成脱离对话历史也能检索的独立问题（消解指代与省略）。',
    '2) 基于改写后的问题，再给出若干语义相同、表述不同的扩展查询。',
    '只输出 JSON，不要 Markdown 代码围栏，不要解释。',
    `schema: {"rewritten":"string","expansions":["string", "...最多${expandCount}条"]}`,
    '- expansions 不要重复 rewritten，不要输出原问题的逐字拷贝。',
    '- 保持核心实体与限定条件；用同义/换序即可。',
  ].join('\n')

  const user = [
    historyLines.length ? '对话历史：' : null,
    historyLines.length ? historyLines.join('\n') : null,
    historyLines.length ? '' : null,
    `最新问题：${question}`,
    '',
    '输出 JSON：',
  ].filter((line) => line != null).join('\n')

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

async function runCombinedPrepare({
  question,
  history,
  generate,
  expandCount,
  maxHistoryTurns,
  maxHistoryChars,
  now,
  signal,
}) {
  const recent = takeRecentTurns(history, maxHistoryTurns)
  const historyLines = capByChars(recent.map(renderHistoryMessage), maxHistoryChars)
  const messages = buildCombinedMessages({
    question,
    historyLines,
    expandCount,
  })
  const t0 = now()
  const result = await generate({ messages, signal })
  const ms = now() - t0
  const parsed = parseCombinedPrepareText(result?.text, { original: question, expandCount })
  if (!parsed) {
    return { ok: false, ms, error: 'combined prepare parse failed' }
  }
  return { ok: true, ms, ...parsed }
}

/**
 * Prepare rewritten + expanded queries with at most one LLM call when both are needed.
 */
async function prepareQueries({
  question,
  history = [],
  generate = null,
  standaloneQuery = null,
  expandQuery = null,
  expandCount = DEFAULT_EXPAND_COUNT,
  minExpandLength = DEFAULT_MIN_EXPAND_LENGTH,
  maxHistoryTurns = DEFAULT_MAX_HISTORY_TURNS,
  maxHistoryChars = DEFAULT_MAX_HISTORY_CHARS,
  now = Date.now,
  remainingMs = Infinity,
  minCombinedBudgetMs = 400,
  signal = null,
} = {}) {
  const original = typeof question === 'string' ? question : ''
  const trimmed = original.trim()
  const rewriteNeeded = needsRewrite(history)
  const expandNeeded = needsExpand(original, minExpandLength)
  const timings = {}
  const tStart = now()

  if (!trimmed) {
    return {
      rewrittenQuery: original,
      expandedQueries: [original],
      mode: 'skip-all',
      generateCalls: 0,
      timings: { prepareMs: 0 },
      skipped: { rewrite: true, expand: true },
      error: 'empty question',
    }
  }

  // Both stages would call the LLM → one structured generation only.
  // On parse/call failure: degrade to original query (no second/third LLM round-trip).
  if (
    rewriteNeeded
    && expandNeeded
    && typeof generate === 'function'
    && remainingMs >= minCombinedBudgetMs
  ) {
    try {
      const combined = await runCombinedPrepare({
        question: original,
        history,
        generate,
        expandCount,
        maxHistoryTurns,
        maxHistoryChars,
        now,
        signal,
      })
      timings.combinedMs = combined.ms
      timings.prepareMs = now() - tStart
      if (combined.ok) {
        return {
          rewrittenQuery: combined.rewritten,
          expandedQueries: combined.queries,
          mode: 'combined',
          generateCalls: 1,
          timings,
          skipped: { rewrite: false, expand: false },
        }
      }
      // Combined attempt already spent one generation call; do not chain more LLMs.
      return {
        rewrittenQuery: original,
        expandedQueries: [trimmed],
        mode: 'combined-degraded',
        generateCalls: 1,
        timings: {
          ...timings,
          combinedError: combined.error || 'combined prepare parse failed',
        },
        skipped: { rewrite: true, expand: true },
        error: combined.error || 'combined prepare parse failed',
      }
    } catch (error) {
      timings.combinedMs = now() - tStart
      timings.combinedError = String(error?.message || error)
      timings.prepareMs = now() - tStart
      return {
        rewrittenQuery: original,
        expandedQueries: [trimmed],
        mode: 'combined-degraded',
        generateCalls: 1,
        timings,
        skipped: { rewrite: true, expand: true },
        error: String(error?.message || error),
      }
    }
  }

  // Sequential path when only one of rewrite/expand is needed, or generate is unavailable.
  // Injectables keep their own skip rules (and test doubles).
  let rewrittenQuery = original
  let generateCalls = 0
  let rewriteSkipped = true
  let expandSkipped = true

  if (typeof standaloneQuery === 'function') {
    const t0 = now()
    try {
      const standalone = await standaloneQuery({
        question: original,
        history,
        generate,
        signal,
      })
      timings.standaloneMs = now() - t0
      if (standalone && typeof standalone.rewritten === 'string' && standalone.rewritten.trim()) {
        rewrittenQuery = standalone.rewritten.trim()
      }
      // undefined skipped → treat as executed (test doubles / legacy helpers).
      rewriteSkipped = standalone?.skipped === true
      if (standalone && standalone.skipped !== true) generateCalls += 1
    } catch (error) {
      timings.standaloneMs = now() - t0
      timings.standaloneError = String(error?.message || error)
      rewriteSkipped = true
    }
  }

  let expandedQueries = [rewrittenQuery]
  if (typeof expandQuery === 'function') {
    const t0 = now()
    try {
      const expansion = await expandQuery({
        question: rewrittenQuery,
        generate,
        count: expandCount,
        minLength: minExpandLength,
        signal,
      })
      timings.expandMs = now() - t0
      if (expansion && Array.isArray(expansion.queries) && expansion.queries.length > 0) {
        expandedQueries = expansion.queries
      }
      expandSkipped = expansion?.skipped === true
      if (expansion && expansion.skipped !== true) generateCalls += 1
    } catch (error) {
      timings.expandMs = now() - t0
      timings.expandError = String(error?.message || error)
      expandSkipped = true
      // Keep rewrittenQuery as the sole expansion when expand fails.
      expandedQueries = [rewrittenQuery]
    }
  }

  timings.prepareMs = now() - tStart
  let mode = 'sequential'
  if (rewriteSkipped && expandSkipped) mode = 'skip-all'
  else if (rewriteSkipped && !expandSkipped) mode = 'expand-only'
  else if (!rewriteSkipped && expandSkipped) mode = 'rewrite-only'

  return {
    rewrittenQuery,
    expandedQueries,
    mode,
    generateCalls,
    timings,
    skipped: { rewrite: rewriteSkipped, expand: expandSkipped },
  }
}

module.exports = {
  DEFAULT_EXPAND_COUNT,
  DEFAULT_MIN_EXPAND_LENGTH,
  needsRewrite,
  needsExpand,
  parseCombinedPrepareText,
  prepareQueries,
}
