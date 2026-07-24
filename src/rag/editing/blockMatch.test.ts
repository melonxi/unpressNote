import test from 'node:test'
import assert from 'node:assert/strict'
import type { JSONContent } from '@tiptap/core'

import {
  renderBlockText,
  normalizeForMatch,
  stripLeadingHeadingLines,
  findBlockRange,
} from './blockMatch'

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const h = (level: number, text: string): JSONContent => ({
  type: 'heading',
  attrs: { level },
  content: [{ type: 'text', text }],
})
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })

test('renderBlockText 与 chunker 渲染形态一致', () => {
  assert.equal(renderBlockText(p('小 chunk 负责找准')), '小 chunk 负责找准')
  assert.equal(renderBlockText(h(2, '检索策略')), '## 检索策略')
  assert.equal(
    renderBlockText({
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [p('第一点')] },
        { type: 'listItem', content: [p('第二点')] },
      ],
    }),
    '- 第一点\n- 第二点',
  )
  assert.equal(
    renderBlockText({
      type: 'orderedList',
      content: [{ type: 'listItem', content: [p('唯一项')] }],
    }),
    '1. 唯一项',
  )
  assert.equal(
    renderBlockText({ type: 'codeBlock', content: [{ type: 'text', text: 'const a = 1' }] }),
    '```\nconst a = 1\n```',
  )
  assert.equal(
    renderBlockText({ type: 'blockquote', content: [p('引用内容')] }),
    '> 引用内容',
  )
  assert.equal(renderBlockText({ type: 'horizontalRule' }), '')
  assert.equal(renderBlockText(null), '')
})

test('normalizeForMatch 折叠所有空白', () => {
  assert.equal(normalizeForMatch('  a\n\nb\tc  '), 'a b c')
  assert.equal(normalizeForMatch(null), '')
})

test('stripLeadingHeadingLines 剥掉开头的标题上下文行', () => {
  assert.equal(stripLeadingHeadingLines('# 标题\n## 子标题\n\n正文段落'), '正文段落')
  assert.equal(stripLeadingHeadingLines('正文在前\n# 后面的标题'), '正文在前\n# 后面的标题')
  assert.equal(stripLeadingHeadingLines('# 只有标题'), '')
})

test('findBlockRange 单个 block 精确匹配', () => {
  const d = doc(p('第一段'), p('第二段目标内容'), p('第三段'))
  assert.deepEqual(findBlockRange(d, '第二段目标内容'), { status: 'ok', start: 1, end: 1 })
})

test('findBlockRange 匹配连续多个 block 的窗口', () => {
  const d = doc(p('开头'), p('目标甲'), p('目标乙'), p('结尾'))
  assert.deepEqual(findBlockRange(d, '目标甲\n\n目标乙'), { status: 'ok', start: 1, end: 2 })
})

test('findBlockRange 容忍空白差异（换行/多空格）', () => {
  const d = doc(p('小 chunk 负责找准'), p('大上下文负责讲全'))
  assert.deepEqual(
    findBlockRange(d, '小  chunk 负责找准\n大上下文负责讲全'),
    { status: 'ok', start: 0, end: 1 },
  )
})

test('findBlockRange 剥离证据自带的 heading 上下文后匹配', () => {
  const d = doc(h(1, '总纲'), p('前一段'), p('要改的正文'))
  // chunk pageContent 形态：'# 检索\n\n要改的正文'，但文档里标题其实是"总纲"下的别的结构
  assert.deepEqual(
    findBlockRange(d, '# 检索\n\n要改的正文'),
    { status: 'ok', start: 2, end: 2 },
  )
})

test('findBlockRange 含 heading 的窗口整体匹配（不剥离时优先全文匹配）', () => {
  const d = doc(h(1, '总纲'), p('正文一'))
  assert.deepEqual(findBlockRange(d, '# 总纲\n\n正文一'), { status: 'ok', start: 0, end: 1 })
})

test('findBlockRange 跳过窗口中间的空 block（如分割线）', () => {
  const d = doc(p('上半'), { type: 'horizontalRule' }, p('下半'))
  assert.deepEqual(findBlockRange(d, '上半\n\n下半'), { status: 'ok', start: 0, end: 2 })
})

test('findBlockRange 匹配 list / code / blockquote 形态', () => {
  const d = doc(
    {
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [p('要点一')] },
        { type: 'listItem', content: [p('要点二')] },
      ],
    },
    { type: 'codeBlock', content: [{ type: 'text', text: 'const a = 1' }] },
  )
  assert.deepEqual(findBlockRange(d, '- 要点一\n- 要点二'), { status: 'ok', start: 0, end: 0 })
  assert.deepEqual(findBlockRange(d, '```\nconst a = 1\n```'), { status: 'ok', start: 1, end: 1 })
})

test('findBlockRange 找不到时返回 not_found', () => {
  const d = doc(p('第一段'), p('第二段'))
  assert.deepEqual(findBlockRange(d, '不存在的内容'), { status: 'not_found' })
  assert.deepEqual(findBlockRange(d, ''), { status: 'not_found' })
  assert.deepEqual(findBlockRange(null, '第一段'), { status: 'not_found' })
  assert.deepEqual(findBlockRange({ type: 'doc', content: [] }, 'x'), { status: 'not_found' })
})

test('findBlockRange 多处匹配返回 ambiguous', () => {
  const d = doc(p('重复段'), p('中间'), p('重复段'))
  assert.deepEqual(findBlockRange(d, '重复段'), { status: 'ambiguous', count: 2 })
})

test('findBlockRange 部分子串不算匹配（只支持整 block 替换）', () => {
  const d = doc(p('这一段包含目标词但还有别的内容'))
  assert.deepEqual(findBlockRange(d, '目标词'), { status: 'not_found' })
})
