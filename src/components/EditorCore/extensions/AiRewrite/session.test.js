import test from 'node:test'
import assert from 'node:assert/strict'

import {
  AI_REWRITE_IDLE,
  AI_REWRITE_STREAMING,
  AI_REWRITE_REVIEWING,
  emptySession,
  startSession,
  appendGenerated,
  finishStreaming,
  failSession,
  resetSession,
  isReviewing,
  isActive,
} from './session.js'

test('emptySession 是 idle 且无选区', () => {
  const s = emptySession()
  assert.equal(s.status, AI_REWRITE_IDLE)
  assert.equal(s.from, null)
  assert.equal(s.to, null)
  assert.equal(s.generatedText, '')
  assert.equal(isActive(s), false)
  assert.equal(isReviewing(s), false)
})

test('startSession 锁定选区与原文并进入 streaming', () => {
  const s = startSession(3, 10, '原始文本')
  assert.equal(s.status, AI_REWRITE_STREAMING)
  assert.equal(s.from, 3)
  assert.equal(s.to, 10)
  assert.equal(s.originalText, '原始文本')
  assert.equal(isActive(s), true)
  assert.equal(isReviewing(s), false)
})

test('appendGenerated 仅在 streaming 更新文本', () => {
  const s = startSession(0, 4, 'abcd')
  const s1 = appendGenerated(s, '改')
  const s2 = appendGenerated(s1, '改写')
  assert.equal(s2.generatedText, '改写')
  assert.equal(s2.status, AI_REWRITE_STREAMING)

  // reviewing 态不应被 append 改动
  const reviewing = finishStreaming(startSession(0, 4, 'abcd'), '新文本')
  const untouched = appendGenerated(reviewing, 'xxx')
  assert.equal(untouched.generatedText, '新文本')
})

test('finishStreaming 有实际改动时进入 reviewing', () => {
  const s = startSession(0, 4, 'abcd')
  const done = finishStreaming(s, '完全不同的改写结果')
  assert.equal(done.status, AI_REWRITE_REVIEWING)
  assert.equal(done.generatedText, '完全不同的改写结果')
  assert.equal(isReviewing(done), true)
})

test('finishStreaming 生成为空或与原文相同则回到 idle（无可审阅改动）', () => {
  const s = startSession(0, 4, 'abcd')
  assert.equal(finishStreaming(s, '').status, AI_REWRITE_IDLE)
  assert.equal(finishStreaming(s, '   ').status, AI_REWRITE_IDLE)
  assert.equal(finishStreaming(s, 'abcd').status, AI_REWRITE_IDLE)
  // 仅首尾空白差异视为相同
  assert.equal(finishStreaming(s, '  abcd  ').status, AI_REWRITE_IDLE)
})

test('failSession 回到 idle 并携带错误信息', () => {
  const s = startSession(0, 4, 'abcd')
  const failed = failSession(s, '网络错误')
  assert.equal(failed.status, AI_REWRITE_IDLE)
  assert.equal(failed.error, '网络错误')
  assert.equal(isActive(failed), false)
})

test('resetSession 清空回到 idle', () => {
  const reviewing = finishStreaming(startSession(0, 4, 'abcd'), '新文本')
  const reset = resetSession()
  assert.equal(reset.status, AI_REWRITE_IDLE)
  assert.equal(reset.error, null)
  assert.equal(isActive(reset), false)
  // 确保 resetSession 不受传入影响，总是干净态
  assert.notEqual(reviewing.status, reset.status)
})
