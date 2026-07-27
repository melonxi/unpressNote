/**
 * 工具活动区的展开状态。
 *
 * 对齐 craft 的 useTurnCardExpansion：默认折叠，只把「已展开」的 id 落盘，
 * 按会话分桶，并以 lastAccessed 做 LRU 裁剪（上限 100 个会话），
 * 避免长期使用后 localStorage 里堆满早已删除的会话。
 *
 * 本模块是纯函数，不碰 localStorage —— 读写由 ./turnExpansionStorage 负责，
 * 这样裁剪与切换逻辑可以直接单测。
 */

export interface TurnExpansionEntry {
  /** 已展开的活动区 id。折叠是默认值，因此不落盘。 */
  turns: string[]
  lastAccessed: number
}

export type TurnExpansionMap = Record<string, TurnExpansionEntry>

export const MAX_TRACKED_SESSIONS = 100

/** 解析持久化内容。任何异常都回落到空表 —— 展开状态丢了不影响功能。 */
export function parseExpansion(raw: string | null): TurnExpansionMap {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: TurnExpansionMap = {}
    for (const [sessionId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue
      const entry = value as Partial<TurnExpansionEntry>
      if (!Array.isArray(entry.turns)) continue
      result[sessionId] = {
        turns: entry.turns.filter((id): id is string => typeof id === 'string'),
        lastAccessed: typeof entry.lastAccessed === 'number' ? entry.lastAccessed : 0,
      }
    }
    return result
  } catch {
    return {}
  }
}

/** 超出上限时丢掉 lastAccessed 最旧的会话。 */
export function pruneExpansion(
  map: TurnExpansionMap,
  max = MAX_TRACKED_SESSIONS,
): TurnExpansionMap {
  const entries = Object.entries(map)
  if (entries.length <= max) return map
  entries.sort((a, b) => a[1].lastAccessed - b[1].lastAccessed)
  return Object.fromEntries(entries.slice(entries.length - max))
}

export function isTurnExpanded(
  map: TurnExpansionMap,
  sessionId: string,
  turnId: string,
): boolean {
  return map[sessionId]?.turns.includes(turnId) ?? false
}

/** 切换某个活动区的展开状态，顺带刷新该会话的 lastAccessed。 */
export function toggleTurn(
  map: TurnExpansionMap,
  sessionId: string,
  turnId: string,
  now: number,
): TurnExpansionMap {
  const current = map[sessionId]?.turns ?? []
  const turns = current.includes(turnId)
    ? current.filter(id => id !== turnId)
    : [...current, turnId]

  const next: TurnExpansionMap = { ...map, [sessionId]: { turns, lastAccessed: now } }
  // 该会话已无展开项时整条删除，别把空壳留在存储里占 LRU 名额。
  if (turns.length === 0) delete next[sessionId]
  return pruneExpansion(next)
}
