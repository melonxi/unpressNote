import test from 'node:test'
import assert from 'node:assert/strict'

import { normalizeTitle, truncateForTitle } from './chatTitle'

test('normalizeTitle 去掉模型爱加的前缀、引号和结尾标点', () => {
  assert.equal(normalizeTitle('标题：Transformer 架构解析'), 'Transformer 架构解析')
  assert.equal(normalizeTitle('Title: RAG 检索流程'), 'RAG 检索流程')
  assert.equal(normalizeTitle('「知识库同步失败排查」'), '知识库同步失败排查')
  assert.equal(normalizeTitle('"引用无法验证的原因"'), '引用无法验证的原因')
  assert.equal(normalizeTitle('会话标题生成时机。'), '会话标题生成时机')
})

test('normalizeTitle 按字数硬截断，不指望模型守规矩', () => {
  assert.equal(normalizeTitle('一二三四五六七八九十一二三四五六七八九十'), '一二三四五六七八九十一二三四五六七八')
  assert.equal(normalizeTitle('短标题').length, 3)
})

test('normalizeTitle 压掉换行与多余空白', () => {
  assert.equal(normalizeTitle('  多行\n  标题  '), '多行 标题')
  assert.equal(normalizeTitle(''), '')
})

test('truncateForTitle 压平空白并在超长时补省略号', () => {
  assert.equal(truncateForTitle('一段\n带换行的  提问'), '一段 带换行的 提问')
  assert.equal(truncateForTitle('abcdef', 3), 'abc…')
  assert.equal(truncateForTitle('abc', 3), 'abc')
})
