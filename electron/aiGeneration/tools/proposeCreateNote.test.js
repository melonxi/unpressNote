const test = require('node:test')
const assert = require('node:assert/strict')

const {
  buildProposeCreateNoteTool,
  normalizeProposalArgs,
} = require('./proposeCreateNote')

// 极简 zod 替身：只需支撑 buildProposeCreateNoteTool 的 schema 构造调用链。
function makeFakeZod() {
  const chain = () => {
    const obj = {
      min: () => obj,
      optional: () => obj,
      describe: () => obj,
    }
    return obj
  }
  return {
    object: () => ({}),
    string: chain,
  }
}

// tool 工厂替身：原样返回定义，便于直接调用 execute。
const fakeTool = (def) => def

test('normalizeProposalArgs 清洗标题/内容/理由并截断', () => {
  const out = normalizeProposalArgs({
    title: '  多  空格   标题  ',
    content: '  正文内容  ',
    reason: '  因为用户要求  ',
  })
  assert.equal(out.title, '多 空格 标题')
  assert.equal(out.content, '正文内容')
  assert.equal(out.reason, '因为用户要求')
})

test('normalizeProposalArgs 处理缺失字段', () => {
  const out = normalizeProposalArgs({})
  assert.equal(out.title, '')
  assert.equal(out.content, '')
  assert.equal(out.reason, '')
})

test('normalizeProposalArgs 截断超长标题', () => {
  const out = normalizeProposalArgs({ title: 'a'.repeat(200), content: 'x' })
  assert.equal(out.title.length, 100)
})

test('buildProposeCreateNoteTool 校验依赖', () => {
  assert.throws(() => buildProposeCreateNoteTool({ z: makeFakeZod() }), /requires a `tool`/)
  assert.throws(() => buildProposeCreateNoteTool({ tool: fakeTool }), /requires zod/)
})

test('execute 返回结构化提案（不执行写入）', async () => {
  const t = buildProposeCreateNoteTool({ tool: fakeTool, z: makeFakeZod() })
  const out = await t.execute({
    title: '本地 RAG 架构',
    content: '# 概述\n本地优先的知识库问答',
    reason: '用户要求整理',
  })
  assert.equal(out.status, 'proposed')
  assert.equal(out.proposal.action, 'createNote')
  assert.equal(out.proposal.title, '本地 RAG 架构')
  assert.match(out.proposal.content, /本地优先/)
  assert.equal(out.proposal.reason, '用户要求整理')
  // 关键：instruction 强调这只是提案，不能声称已创建
  assert.match(out.instruction, /不要声称笔记已经创建/)
})

test('execute 对缺标题/内容返回 invalid', async () => {
  const t = buildProposeCreateNoteTool({ tool: fakeTool, z: makeFakeZod() })
  const out1 = await t.execute({ title: '', content: '正文' })
  assert.equal(out1.status, 'invalid')
  const out2 = await t.execute({ title: '标题', content: '   ' })
  assert.equal(out2.status, 'invalid')
})
