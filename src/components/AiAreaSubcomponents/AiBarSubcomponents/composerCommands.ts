/**
 * 输入框内的 `/` 与 `@` 触发逻辑。
 *
 * 2026 年的 agent 输入框不再把提示词和检索范围做成常驻按钮，而是让用户
 * 在打字过程中用触发符唤出面板。这里只负责「光标处是否处在一个触发词里」
 * 以及「选中后如何改写文本」两件纯计算的事，不碰 DOM，可以直接单测。
 */

export type ComposerTriggerType = 'slash' | 'mention'

export interface ComposerTrigger {
  type: ComposerTriggerType
  /** 触发符自身在文本中的下标 */
  start: number
  /** 触发符之后、光标之前的查询词，不含触发符 */
  query: string
}

/** 面板里的一行候选。`/` 和 `@` 共用同一套渲染。 */
export interface PaletteItem {
  key: string
  label: string
  description?: string
}

export interface ComposerTextPatch {
  text: string
  /** 改写后光标应落在的位置 */
  caret: number
}

const TRIGGER_TYPES: Record<string, ComposerTriggerType> = {
  '/': 'slash',
  '@': 'mention',
}

/**
 * 查询词的长度上限。超过就认为用户不是在用命令，而是在正常打字
 * （比如粘进来一段带斜杠的路径），面板该自动消失。
 */
export const MAX_QUERY_LENGTH = 30

function isBoundary(char: string | undefined): boolean {
  return char === undefined || /\s/.test(char)
}

/**
 * 判断光标当前是否处在一个触发词内部。
 *
 * 成立条件：从光标往左找到触发符，中间不能有空白，且触发符本身
 * 必须位于行首或空白之后 —— 否则 `a/b`、`user@host` 这类正常文本
 * 会误触发面板。
 */
export function detectTrigger(text: string, caret: number): ComposerTrigger | null {
  if (caret < 0 || caret > text.length) return null

  const lowerBound = Math.max(0, caret - MAX_QUERY_LENGTH - 1)
  for (let i = caret - 1; i >= lowerBound; i--) {
    const char = text[i]!
    if (/\s/.test(char)) return null

    const type = TRIGGER_TYPES[char]
    if (!type) continue
    if (!isBoundary(text[i - 1])) return null

    return { type, start: i, query: text.slice(i + 1, caret) }
  }
  return null
}

/** 用 replacement 换掉 [trigger.start, caret) 这一段，并给出新的光标位置。 */
export function applyTrigger(
  text: string,
  trigger: ComposerTrigger,
  caret: number,
  replacement: string,
): ComposerTextPatch {
  const head = text.slice(0, trigger.start)
  const tail = text.slice(caret)
  return {
    text: head + replacement + tail,
    caret: head.length + replacement.length,
  }
}

/**
 * 在光标处插入触发符。用于「点按钮唤出面板」这条路径 ——
 * 前面不是行首或空白时要补一个空格，否则插进去的触发符不满足边界条件。
 */
export function insertTrigger(text: string, caret: number, char: string): ComposerTextPatch {
  const head = text.slice(0, caret)
  const tail = text.slice(caret)
  const prefix = isBoundary(head[head.length - 1]) ? '' : ' '
  const inserted = prefix + char
  return {
    text: head + inserted + tail,
    caret: head.length + inserted.length,
  }
}

/** 按查询词做大小写不敏感的子串过滤，并截断到 limit 条。 */
export function filterByQuery<T>(
  items: readonly T[],
  query: string,
  toLabel: (item: T) => string,
  limit = 8,
): T[] {
  const needle = query.trim().toLowerCase()
  const matched = needle
    ? items.filter(item => toLabel(item).toLowerCase().includes(needle))
    : [...items]
  return matched.slice(0, limit)
}

/** 上下键移动高亮项，到头折返。列表为空时固定返回 0。 */
export function moveActiveIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return 0
  return (((current + delta) % length) + length) % length
}
