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

test('lookup stays bounded while enumerate and long-document receive targeted capacity', () => {
  const lookup = resolveAgenticTaskBudgetProfile('embeddingDim 是多少？')
  const enumerate = resolveAgenticTaskBudgetProfile('列出全部文档标题')
  const longDocument = resolveAgenticTaskBudgetProfile('读取完整章节')

  assert.equal(lookup.budgets.maxToolCalls, 3)
  assert.ok(enumerate.budgets.maxEnumerationPages > lookup.budgets.maxEnumerationPages)
  assert.ok(longDocument.budgets.maxContextReads > lookup.budgets.maxContextReads)
  assert.ok(longDocument.budgets.maxReadTokens > lookup.budgets.maxReadTokens)
  assert.equal(enumerate.maxAgentSteps, enumerate.budgets.maxToolCalls + 2)
})
