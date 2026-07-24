// Word-level 文本 diff（纯函数，用于改写预览）。
//
// 场景：有原文 original 和改写 revised 两段纯文本，需要在“文档尚未改动”的
// reviewing 阶段展示 word-level 增删预览。prosemirror-changeset 面向的是
// “一串已发生的 steps”，不适配“两段文本的预览 diff”，因此这里用一个
// 经典 LCS word-diff，完全掌控中英文分词。
//
// 输出为 token 段序列：{ type: 'keep' | 'del' | 'ins', text }
// - keep：两侧共有（保留）
// - del：仅原文有（将被删除）
// - ins：仅改写有（新增）

// 分词：英文/数字/下划线连续段作为一个 word，其余（含中文、标点、空白）按单字符。
// 中文按字符粒度 diff 更贴合直觉；英文按词更可读。
export type DiffSegmentType = 'keep' | 'del' | 'ins'

export interface DiffSegment {
  type: DiffSegmentType
  text: string
}

export function tokenize(text: unknown): string[] {
  const tokens: string[] = []
  const re = /[A-Za-z0-9_]+|\s+|[^A-Za-z0-9_\s]/g
  let m
  while ((m = re.exec(String(text ?? ''))) !== null) {
    tokens.push(m[0])
  }
  return tokens
}

// 经典 LCS 动态规划，返回原文与改写 token 序列的最长公共子序列长度表。
function lcsTable(a: readonly string[], b: readonly string[]): number[][] {
  const n = a.length
  const k = b.length
  const dp = Array.from({ length: n + 1 }, () => new Array(k + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = k - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  return dp
}

// 计算 word-level diff 段序列。相邻同类型段会被合并，便于渲染。
export function diffWords(original: unknown, revised: unknown): DiffSegment[] {
  const a = tokenize(original)
  const b = tokenize(revised)
  const dp = lcsTable(a, b)
  const segments: DiffSegment[] = []

  const push = (type: DiffSegmentType, text: string): void => {
    if (!text) return
    const last = segments[segments.length - 1]
    if (last && last.type === type) {
      last.text += text
    } else {
      segments.push({ type, text })
    }
  }

  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push('keep', a[i])
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push('del', a[i])
      i++
    } else {
      push('ins', b[j])
      j++
    }
  }
  while (i < a.length) {
    push('del', a[i])
    i++
  }
  while (j < b.length) {
    push('ins', b[j])
    j++
  }

  return segments
}

// 汇总 diff 是否包含实际改动（有 del 或 ins）。
export function hasChanges(segments: readonly DiffSegment[]): boolean {
  return segments.some((s) => s.type === 'del' || s.type === 'ins')
}
