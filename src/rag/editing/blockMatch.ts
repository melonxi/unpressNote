// blockMatch：把 agent 提供的"原文段落"定位到 TipTap 文档的顶层 block 范围（里程碑 6 切片 A）。
//
// proposeEditNote 的锚点是 originalText —— agent 从 searchNotes 证据的 content 里
// 逐字摘出的连续原文。证据文本是 tiptapChunker 提取的（extractPlainText + 空白归一 +
// list/quote/code/table 的固定渲染形态），所以这里用同一套渲染逻辑把文档顶层 block
// 还原成同形态文本，再做归一化匹配，两侧天然对齐。
//
// 不用 chunkId 定位：索引与编辑不同步（活索引未落地），chunkId 可能过时；
// 文本匹配的失败模式恰好是正确语义——原文已不在文档里，就不该盲改。
//
// 返回值：
//   { status: 'ok', start, end }   —— doc.content 上的闭区间 [start, end]，替换这段
//   { status: 'not_found' }        —— 找不到匹配（内容可能已被编辑）
//   { status: 'ambiguous', count } —— 多处匹配，无法确定目标

import type { JSONContent } from '@tiptap/core'

import {
  extractPlainText,
  normalizeWhitespace,
  headingPrefix,
  renderList,
  renderTable,
} from '../chunking/tiptapChunker.js'

export interface BlockRangeMatch {
  status: 'ok'
  start: number
  end: number
}

export interface BlockRangeNotFound {
  status: 'not_found'
}

export interface BlockRangeAmbiguous {
  status: 'ambiguous'
  count: number
}

export type BlockRangeResult = BlockRangeMatch | BlockRangeNotFound | BlockRangeAmbiguous

interface BlockRangeIndices {
  start: number
  end: number
}

function isJsonContent(value: unknown): value is JSONContent {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

// 把单个顶层 block 渲染成与 chunker 一致的文本形态。
// 与 collectUnits 的差异：heading 在 chunker 里进 headingPath（以 `# 标题` 形态
// 出现在 chunk 首部），这里同样渲染成 `# 标题`，让含标题的 originalText 也能对齐。
// 未知类型返回 ''（占位，保持下标与 doc.content 对齐）。
export function renderBlockText(node: unknown): string {
  if (!isJsonContent(node)) return ''

  switch (node.type) {
    case 'heading': {
      const level = Math.max(1, Math.min(Number(node.attrs?.level) || 1, 6))
      const text = normalizeWhitespace(extractPlainText(node))
      return text ? `${headingPrefix(level)} ${text}` : ''
    }
    case 'paragraph':
      return normalizeWhitespace(extractPlainText(node))
    case 'bulletList':
      return normalizeWhitespace(renderList(node, false))
    case 'orderedList':
      return normalizeWhitespace(renderList(node, true))
    case 'codeBlock': {
      const text = extractPlainText(node).trim()
      return text ? `\`\`\`\n${text}\n\`\`\`` : ''
    }
    case 'blockquote': {
      const text = normalizeWhitespace(extractPlainText(node))
      return text ? `> ${text}` : ''
    }
    case 'table':
      return normalizeWhitespace(renderTable(node))
    default:
      return ''
  }
}

// 匹配用归一化：所有空白折叠为单空格。渲染/证据两侧的换行、缩进差异都被抹平，
// 只留内容本身参与比较。
export function normalizeForMatch(text: unknown): string {
  return String(text || '').replace(/\s+/g, ' ').trim()
}

// 剥掉 originalText 开头的标题上下文行。chunk 的 pageContent 首部固定带
// `# 标题` 形态的 heading 上下文，agent 复制证据时很可能一起带上；
// 若全文匹配失败，剥掉这些行再试一次。
export function stripLeadingHeadingLines(text: unknown): string {
  const lines = String(text || '').split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i].trim()
    if (line === '' || /^#{1,6}\s+\S/.test(line)) {
      i += 1
    } else {
      break
    }
  }
  return lines.slice(i).join('\n')
}

// 在 blocks 的归一化文本序列上找与 target 相等的连续窗口（忽略窗口内的空 block）。
function findWindows(blockNorms: readonly string[], target: string): BlockRangeIndices[] {
  const matches: BlockRangeIndices[] = []
  if (!target) return matches

  for (let start = 0; start < blockNorms.length; start++) {
    if (!blockNorms[start]) continue

    let acc = ''
    for (let j = start; j < blockNorms.length; j++) {
      const norm = blockNorms[j]
      if (!norm) continue
      acc = acc ? `${acc} ${norm}` : norm
      if (acc === target) {
        matches.push({ start, end: j })
        break
      }
      if (acc.length > target.length) break
    }
  }
  return matches
}

// 主入口：在 TipTap doc JSON 的顶层 content 上定位 originalText 覆盖的 block 范围。
export function findBlockRange(docJson: unknown, originalText: unknown): BlockRangeResult {
  const blocks = isJsonContent(docJson) && Array.isArray(docJson.content) ? docJson.content : []
  if (!blocks.length) return { status: 'not_found' }

  const blockNorms = blocks.map((node) => normalizeForMatch(renderBlockText(node)))

  const attempts = [normalizeForMatch(originalText)]
  const stripped = normalizeForMatch(stripLeadingHeadingLines(originalText))
  if (stripped && stripped !== attempts[0]) {
    attempts.push(stripped)
  }

  for (const target of attempts) {
    if (!target) continue
    const matches = findWindows(blockNorms, target)
    if (matches.length === 1) {
      return { status: 'ok', start: matches[0].start, end: matches[0].end }
    }
    if (matches.length > 1) {
      return { status: 'ambiguous', count: matches.length }
    }
  }

  return { status: 'not_found' }
}
