const test = require('node:test')
const assert = require('node:assert/strict')
const {
  classifyAgenticTaskBudget,
  resolveAgenticTaskBudgetProfile,
} = require('./taskBudgetProfile')

test('task budget classifier selects the five deterministic profiles', () => {
  assert.equal(classifyAgenticTaskBudget('embeddingDim 是多少？').id, 'lookup')
  assert.equal(classifyAgenticTaskBudget('请通读整篇笔记并详细总结').id, 'long_document')
  assert.equal(classifyAgenticTaskBudget('比较 BM25 和向量检索的优缺点').id, 'multi_part')
  assert.equal(classifyAgenticTaskBudget('列出全部文档标题').id, 'enumerate')
  assert.equal(classifyAgenticTaskBudget('知识库里是否不存在 API_KEY？').id, 'verify')
})

test('profiles choose only an Agent-step ceiling and wall-clock deadline', () => {
  const lookup = resolveAgenticTaskBudgetProfile('embeddingDim 是多少？')
  const enumerate = resolveAgenticTaskBudgetProfile('列出全部文档标题')
  const longDocument = resolveAgenticTaskBudgetProfile('读取完整章节')

  assert.equal(lookup.maxAgentSteps, 8)
  assert.ok(enumerate.maxAgentSteps > lookup.maxAgentSteps)
  assert.ok(longDocument.deadlineMs >= lookup.deadlineMs)
  assert.equal(Object.hasOwn(lookup, 'budgets'), false)
})

test('cross-note synthesis uses the multi-part budget profile', () => {
  const profile = resolveAgenticTaskBudgetProfile('结合 Prompt Caching 和 Claude Code 两篇笔记准备一篇新草稿')
  assert.equal(profile.id, 'multi_part')
  assert.equal(profile.maxAgentSteps, 12)
})
