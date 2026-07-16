import test from 'node:test'
import assert from 'node:assert/strict'

import { buildRewritePrompt, resolveInstruction, REWRITE_INSTRUCTIONS } from './prompts.js'

test('buildRewritePrompt 含指令、原文与硬约束', () => {
  const p = buildRewritePrompt('请改写这段话。', '本地知识库问答')
  assert.match(p, /请改写这段话。/)
  assert.match(p, /本地知识库问答/)
  // 关键约束：只输出结果、不改语言
  assert.match(p, /直接输出改写后的文字/)
  assert.match(p, /不要改变原文的语言/)
  // 原文出现在末尾
  assert.ok(p.trim().endsWith('本地知识库问答'))
})

test('resolveInstruction 已知 key 返回对应指令，未知回退默认', () => {
  assert.equal(resolveInstruction('concise'), REWRITE_INSTRUCTIONS.concise)
  assert.equal(resolveInstruction('expand'), REWRITE_INSTRUCTIONS.expand)
  assert.equal(resolveInstruction('不存在的key'), REWRITE_INSTRUCTIONS.rewrite)
  assert.equal(resolveInstruction(undefined), REWRITE_INSTRUCTIONS.rewrite)
})
