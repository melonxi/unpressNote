import test from 'node:test'
import assert from 'node:assert/strict'

import { tokenize, diffWords, hasChanges } from './diffWords.js'

test('tokenize 把英文词整体切、中文与标点按单字符切', () => {
  assert.deepEqual(tokenize('hello 世界'), ['hello', ' ', '世', '界'])
  assert.deepEqual(tokenize('bge-m3'), ['bge', '-', 'm3'])
  assert.deepEqual(tokenize(''), [])
})

test('diffWords 完全相同则全部 keep', () => {
  const segs = diffWords('同样的文本', '同样的文本')
  assert.equal(segs.every((s) => s.type === 'keep'), true)
  assert.equal(hasChanges(segs), false)
})

test('diffWords 纯新增（词粒度：末尾追加新词）', () => {
  const segs = diffWords('hello world', 'hello world foo')
  // "hello world" 保留，" foo" 新增（空格+词）
  assert.deepEqual(segs, [
    { type: 'keep', text: 'hello world' },
    { type: 'ins', text: ' foo' },
  ])
  assert.equal(hasChanges(segs), true)
})

test('diffWords 纯删除（词粒度：删掉末尾词）', () => {
  const segs = diffWords('hello world foo', 'hello world')
  assert.deepEqual(segs, [
    { type: 'keep', text: 'hello world' },
    { type: 'del', text: ' foo' },
  ])
  assert.equal(hasChanges(segs), true)
})

test('diffWords 中文替换：保留公共字、标出增删', () => {
  const segs = diffWords('我喜欢猫', '我喜欢狗')
  // 我喜欢 保留，猫删除，狗新增
  const keep = segs.filter((s) => s.type === 'keep').map((s) => s.text).join('')
  const del = segs.filter((s) => s.type === 'del').map((s) => s.text).join('')
  const ins = segs.filter((s) => s.type === 'ins').map((s) => s.text).join('')
  assert.equal(keep, '我喜欢')
  assert.equal(del, '猫')
  assert.equal(ins, '狗')
})

test('diffWords 英文按词粒度', () => {
  const segs = diffWords('the quick fox', 'the slow fox')
  const del = segs.filter((s) => s.type === 'del').map((s) => s.text).join('')
  const ins = segs.filter((s) => s.type === 'ins').map((s) => s.text).join('')
  // quick 整词删除，slow 整词新增（不是逐字母）
  assert.equal(del, 'quick')
  assert.equal(ins, 'slow')
})

test('diffWords 还原：keep+del 顺序拼接得原文，keep+ins 得改写', () => {
  const original = '本地知识库问答系统'
  const revised = '本地个人知识库助手'
  const segs = diffWords(original, revised)
  const rebuiltOriginal = segs
    .filter((s) => s.type === 'keep' || s.type === 'del')
    .map((s) => s.text)
    .join('')
  const rebuiltRevised = segs
    .filter((s) => s.type === 'keep' || s.type === 'ins')
    .map((s) => s.text)
    .join('')
  assert.equal(rebuiltOriginal, original)
  assert.equal(rebuiltRevised, revised)
})
