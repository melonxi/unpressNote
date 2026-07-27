import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MAX_QUERY_LENGTH,
  applyTrigger,
  detectTrigger,
  filterByQuery,
  insertTrigger,
  moveActiveIndex,
} from './composerCommands'

test('行首的 / 触发斜杠命令，query 为触发符之后的内容', () => {
  const trigger = detectTrigger('/翻', 2)
  assert.deepEqual(trigger, { type: 'slash', start: 0, query: '翻' })
})

test('空白之后的 @ 触发笔记引用', () => {
  const text = '帮我看看 @周报'
  const trigger = detectTrigger(text, text.length)
  assert.equal(trigger?.type, 'mention')
  assert.equal(trigger?.query, '周报')
})

test('刚打下触发符时 query 为空，面板应展示全部候选', () => {
  assert.deepEqual(detectTrigger('@', 1), { type: 'mention', start: 0, query: '' })
})

test('紧跟在非空白字符后的触发符不算命令', () => {
  assert.equal(detectTrigger('a/b', 3), null)
  assert.equal(detectTrigger('user@host', 9), null)
})

test('查询词里出现空白即视为命令结束', () => {
  assert.equal(detectTrigger('/翻译 这段话', 7), null)
})

test('查询词超长时不再触发，避免粘贴长路径误弹面板', () => {
  const long = '/' + 'a'.repeat(MAX_QUERY_LENGTH + 1)
  assert.equal(detectTrigger(long, long.length), null)
})

test('光标在触发词左侧时不触发', () => {
  assert.equal(detectTrigger('/翻译', 0), null)
})

test('换行也是边界：新行开头的 / 能触发', () => {
  const text = '第一行\n/总'
  const trigger = detectTrigger(text, text.length)
  assert.equal(trigger?.type, 'slash')
  assert.equal(trigger?.start, 4)
})

test('applyTrigger 用选中内容替换触发词，光标落在替换文本之后', () => {
  const text = '开头 /翻 结尾'
  const trigger = detectTrigger(text, 5)
  assert.ok(trigger)
  const patch = applyTrigger(text, trigger, 5, '请翻译以下内容：')
  assert.equal(patch.text, '开头 请翻译以下内容： 结尾')
  assert.equal(patch.caret, 11)
})

test('applyTrigger 传空串等于删掉触发词（@ 选中后转成 chip 的路径）', () => {
  const text = '总结 @周报'
  const trigger = detectTrigger(text, text.length)
  assert.ok(trigger)
  const patch = applyTrigger(text, trigger, text.length, '')
  assert.equal(patch.text, '总结 ')
  assert.equal(patch.caret, 3)
})

test('insertTrigger 在非空白字符后会补一个空格', () => {
  assert.deepEqual(insertTrigger('总结', 2, '@'), { text: '总结 @', caret: 4 })
})

test('insertTrigger 在行首或空白后直接插入', () => {
  assert.deepEqual(insertTrigger('', 0, '@'), { text: '@', caret: 1 })
  assert.deepEqual(insertTrigger('总结 ', 3, '@'), { text: '总结 @', caret: 4 })
})

test('insertTrigger 保留光标右侧的内容', () => {
  assert.deepEqual(insertTrigger('ab', 0, '/'), { text: '/ab', caret: 1 })
})

test('filterByQuery 大小写不敏感且遵守条数上限', () => {
  const items = ['Alpha', 'alpine', 'Beta']
  assert.deepEqual(filterByQuery(items, 'AL', x => x), ['Alpha', 'alpine'])
  assert.deepEqual(filterByQuery(items, '', x => x, 2), ['Alpha', 'alpine'])
})

test('filterByQuery 无匹配时返回空列表', () => {
  assert.deepEqual(filterByQuery(['Alpha'], 'zzz', x => x), [])
})

test('moveActiveIndex 到头折返', () => {
  assert.equal(moveActiveIndex(2, 1, 3), 0)
  assert.equal(moveActiveIndex(0, -1, 3), 2)
  assert.equal(moveActiveIndex(0, 1, 0), 0)
})
