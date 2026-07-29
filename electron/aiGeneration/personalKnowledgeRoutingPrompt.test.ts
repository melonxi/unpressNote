const test = require('node:test')
const assert = require('node:assert/strict')

const {
  buildPersonalKnowledgeRoutingPrompt,
  resolvePersonalKnowledgeRoutingContractVersion,
  selectRelevantCatalogTitles,
} = require('./personalKnowledgeRoutingPrompt')
const { buildAgenticSystemPrompt } = require('./agenticPrompt')

const ACTIVE_TOOLS = [
  'searchKnowledge',
  'getContext',
  'searchExact',
  'listDocuments',
  'proposeCreateNote',
  'proposeAppendToNote',
  'proposeEditNote',
]

test('catalog title matching exposes Transformer coverage for generic knowledge wording', () => {
  const titles = selectRelevantCatalogTitles({
    question: 'Transformer 具体是怎么构成的？',
    knowledgeCatalog: [
      { title: 'Agent Prompt Caching：从 Transformer KV Cache 到前缀复用' },
      { title: '旅行计划复盘' },
    ],
  })
  assert.deepEqual(titles, ['Agent Prompt Caching：从 Transformer KV Cache 到前缀复用'])
})

test('catalog title matching handles Chinese concept overlap without flooding unrelated titles', () => {
  const titles = selectRelevantCatalogTitles({
    question: '上下文压缩有哪些策略？',
    knowledgeCatalog: [
      { title: 'Agent 上下文三种压缩策略深度解析' },
      { title: '上下班通勤记录' },
      { title: '数据库索引设计' },
    ],
  })
  assert.deepEqual(titles, ['Agent 上下文三种压缩策略深度解析'])
})

test('routing prompt distinguishes knowledge-preferred general questions from direct utilities', () => {
  const prompt = buildPersonalKnowledgeRoutingPrompt({
    activeToolNames: ACTIVE_TOOLS,
    currentQuestion: 'Transformer 具体是怎么构成的？',
    knowledgeCatalog: [
      { title: 'Transformer 架构学习笔记' },
      { title: '旅行计划复盘' },
    ],
  })
  assert.match(prompt, /不要把“模型自己知道答案”等同于“不需要检索”/)
  assert.match(prompt, /知识库优先通识/)
  assert.match(prompt, /Transformer 架构学习笔记/)
  assert.match(prompt, /翻译\/改写用户已经完整提供的文本/)
  assert.match(prompt, /调用 `searchKnowledge`/)
  assert.match(prompt, /优先调用 `searchExact`/)
  assert.match(prompt, /使用 `listDocuments`/)
  // 检索是硬要求，但"先用哪个工具"交给分类规则，不再和精确核实那条冲突。
  assert.match(prompt, /必须先检索再作答/)
  assert.doesNotMatch(prompt, /必须先调用 `searchKnowledge`/)
  assert.match(prompt, /先定位再深挖/)
  assert.match(prompt, /作为 `searchKnowledge` 的范围过滤器/)
})

test('routing prompt drops the literal-first path when the exact tool is unavailable', () => {
  const prompt = buildPersonalKnowledgeRoutingPrompt({
    activeToolNames: ['searchKnowledge'],
    currentQuestion: '我的笔记里有没有 CACHE_PREFIX_V2？',
    knowledgeCatalog: [{ title: '缓存设计' }],
  })
  assert.doesNotMatch(prompt, /先定位再深挖/)
  assert.match(prompt, /必须先检索再作答/)
})

test('routing prompt never references optional tools that are not active', () => {
  const prompt = buildPersonalKnowledgeRoutingPrompt({
    activeToolNames: ['searchKnowledge'],
    currentQuestion: '我的笔记里有没有 CACHE_PREFIX_V2？',
    knowledgeCatalog: [{ title: '缓存设计' }],
  })
  assert.match(prompt, /`searchKnowledge`/)
  assert.doesNotMatch(prompt, /`searchExact`/)
  assert.doesNotMatch(prompt, /`listDocuments`/)
  assert.match(prompt, /不能证明全库不存在/)
  assert.match(prompt, /不得用语义 top-k 冒充全部文档/)
})

test('V3 v1 prompt composes routing, evidence, and mutation policies', () => {
  const prompt = buildAgenticSystemPrompt({
    contractVersion: 'v3',
    routingContractVersion: 'v1',
    activeToolNames: ACTIVE_TOOLS,
    currentQuestion: 'Transformer 具体是怎么构成的？',
    knowledgeCatalog: [{ title: 'Transformer 架构学习笔记' }],
  })
  assert.match(prompt, /<routing_policy>/)
  assert.match(prompt, /<knowledge_profile>/)
  assert.match(prompt, /<routing_examples>/)
  assert.match(prompt, /<evidence_policy>/)
  assert.match(prompt, /<mutation_policy>/)
  assert.match(prompt, /Transformer 架构学习笔记/)
  assert.match(prompt, /先判断用户明确要求回答哪些要点/)
  assert.match(prompt, /先判断缺口类型和可能位置/)
  assert.match(prompt, /调查路径不固定/)
  assert.match(prompt, /待确认提案/)
})

test('routing contract defaults to v1 and allows an explicit legacy rollback', () => {
  const previous = process.env.AIDOC_AGENT_ROUTING_PROMPT_VERSION
  try {
    delete process.env.AIDOC_AGENT_ROUTING_PROMPT_VERSION
    assert.equal(resolvePersonalKnowledgeRoutingContractVersion(undefined), 'v1')
    process.env.AIDOC_AGENT_ROUTING_PROMPT_VERSION = 'legacy'
    assert.equal(resolvePersonalKnowledgeRoutingContractVersion(undefined), 'legacy')
    assert.equal(resolvePersonalKnowledgeRoutingContractVersion('v1'), 'v1')
  } finally {
    if (previous === undefined) delete process.env.AIDOC_AGENT_ROUTING_PROMPT_VERSION
    else process.env.AIDOC_AGENT_ROUTING_PROMPT_VERSION = previous
  }
})
