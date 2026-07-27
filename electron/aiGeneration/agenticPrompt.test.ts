const test = require('node:test')
const assert = require('node:assert/strict')

const {
  AGENTIC_SYSTEM_PROMPT,
  POST_TRAINING_NATIVE_V3_SYSTEM_PROMPT,
  assertPromptToolsAreActive,
  buildAgenticSystemPrompt,
} = require('./agenticPrompt')

test('agentic prompt requires abstention when note-existence search has no evidence', () => {
  assert.match(AGENTIC_SYSTEM_PROMPT, /我的笔记里有没有/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /没有在.*笔记.*找到/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /不要.*通用知识/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /不能.*猜/)
})

test('agentic prompt requires citations to directly support the cited claim', () => {
  assert.match(AGENTIC_SYSTEM_PROMPT, /直接支撑/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /同一句/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /只.*相关.*不.*支撑/)
})

test('agentic prompt requires valid bracket citation ids instead of list numbers', () => {
  assert.match(AGENTIC_SYSTEM_PROMPT, /有效.*citationId/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /方括号/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /不要用.*①/)
})

test('agentic prompt requires exact local terms and multi-part answers to be preserved', () => {
  assert.match(AGENTIC_SYSTEM_PROMPT, /精确.*术语/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /字段名/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /配置.*key/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /约束.*短语/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /逐字/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /绝对不要/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /多.*部分/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /分别.*显式/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /不能合并概括/)
})

test('agentic prompt preserves exact constraint and mechanism naming requirements', () => {
  assert.match(AGENTIC_SYSTEM_PROMPT, /等式/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /必须/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /只能/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /完整约束短语|强约束短语/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /对应什么防护/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /机制名/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /配置名/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /readiness/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /一次检索预算/)
})

test('agentic prompt requires structured must-preserve anchors without eval-phrase examples', () => {
  assert.match(AGENTIC_SYSTEM_PROMPT, /mustPreserveTerms/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /结构化锚点/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /不要用同义改写替代/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /普通中文叙述结论允许自然改写/)
  assert.doesNotMatch(AGENTIC_SYSTEM_PROMPT, /小 chunk 负责找准/)
  assert.doesNotMatch(AGENTIC_SYSTEM_PROMPT, /避免重复计算 embedding/)
  assert.doesNotMatch(AGENTIC_SYSTEM_PROMPT, /答题要点/)
})

test('agentic prompt tells model to trust searchNotes readiness fields', () => {
  assert.match(AGENTIC_SYSTEM_PROMPT, /readiness\.finalLabel/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /answer_from_evidence/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /answer_supported_parts_only/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /abstain_no_evidence/)
})

test('agentic prompt resolves deictic app and tool questions as current-note questions', () => {
  assert.match(AGENTIC_SYSTEM_PROMPT, /这个 App/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /当前笔记主题/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /不要误解成.*当前 AI 助手/)
})

test('agentic prompt does not keep generic three-search repair loop', () => {
  assert.doesNotMatch(AGENTIC_SYSTEM_PROMPT, /最多累计 3 次/)
  assert.doesNotMatch(AGENTIC_SYSTEM_PROMPT, /累计 3 次/)
  assert.doesNotMatch(AGENTIC_SYSTEM_PROMPT, /第一次检索证据不充分时，可以用不同 query 再次调用/)
  assert.doesNotMatch(AGENTIC_SYSTEM_PROMPT, /再检索一次/)
})

test('agentic prompt only repeats searchNotes for an explicit new sub-question', () => {
  assert.match(AGENTIC_SYSTEM_PROMPT, /新的子问题/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /不要为了修复同一个检索结果反复调用/)
})

test('agentic prompt treats multi-part user questions as one searchNotes budget', () => {
  assert.match(AGENTIC_SYSTEM_PROMPT, /同一次用户提问/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /多部分/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /一次 `searchNotes`/)
})

test('production context prompt treats searchKnowledge contextTargets as navigation-only anchors', () => {
  const prompt = buildAgenticSystemPrompt({
    knowledgeToolName: 'searchKnowledge',
    contextToolAvailable: true,
    catalogToolsAvailable: true,
  })
  assert.match(prompt, /contextTargets.*导航锚点/)
  assert.match(prompt, /不是必须补读或建议补读/)
  assert.match(prompt, /noteId 和 anchorChunkId/)
  assert.match(prompt, /opaque nextCursor（不透明分页游标/)
  assert.doesNotMatch(prompt, /contextHandoff/)
  assert.doesNotMatch(prompt, /`readNote`/)
})

test('keywordSearchNotes instructions are injected only when the tool is registered', () => {
  const enabled = buildAgenticSystemPrompt({ keywordSearchAvailable: true })
  const disabled = buildAgenticSystemPrompt({ keywordSearchAvailable: false })
  assert.match(enabled, /`keywordSearchNotes`/)
  assert.match(enabled, /判别性字面词/)
  assert.doesNotMatch(disabled, /`keywordSearchNotes`/)
})

test('v2 agent prompt consistently names searchKnowledge in extension instructions', () => {
  const prompt = buildAgenticSystemPrompt({
    knowledgeToolName: 'searchKnowledge',
    contextToolAvailable: true,
    keywordSearchAvailable: true,
  })
  assert.match(prompt, /`searchKnowledge`/)
  assert.match(prompt, /`getContext` 是上下文接续工具/)
  assert.doesNotMatch(prompt, /\bsearchNotes\b/)
  assert.doesNotMatch(prompt, /readiness/)
  assert.doesNotMatch(prompt, /answerPolicy/)
  assert.doesNotMatch(prompt, /contextHandoff/)
})

test('v2 agent prompt owns query planning and evidence coverage decisions', () => {
  const prompt = buildAgenticSystemPrompt({ knowledgeToolName: 'searchKnowledge' })
  assert.match(prompt, /不会替你改写 query/)
  assert.match(prompt, /最多 4 条 query/)
  assert.match(prompt, /subgoalId/)
  assert.match(prompt, /retrievalMatches/)
  assert.match(prompt, /semantic top-k 不能证明/)
})

test('queryNodes instructions are visible only when the structured node tool is registered', () => {
  const enabled = buildAgenticSystemPrompt({ queryNodesAvailable: true })
  const disabled = buildAgenticSystemPrompt({ queryNodesAvailable: false })
  assert.match(enabled, /`queryNodes`/)
  assert.match(enabled, /未完成任务/)
  assert.doesNotMatch(disabled, /`queryNodes`/)
})

test('listDocuments instructions are visible only when the document-list tool is registered', () => {
  const enabled = buildAgenticSystemPrompt({ catalogToolsAvailable: true, listDocumentsAvailable: true })
  const emptyCatalog = buildAgenticSystemPrompt({ catalogToolsAvailable: false, listDocumentsAvailable: true })
  const disabled = buildAgenticSystemPrompt({ catalogToolsAvailable: false, listDocumentsAvailable: false })
  assert.match(enabled, /`listDocuments`/)
  assert.match(enabled, /数量可以直接依据精确 total/)
  assert.match(emptyCatalog, /`listDocuments`/)
  assert.doesNotMatch(disabled, /`listDocuments`/)
})

test('V3 prompt contains the cross-tool invariants and generic evidence sufficiency rules', () => {
  const prompt = buildAgenticSystemPrompt({
    contractVersion: 'v3',
    routingContractVersion: 'legacy',
    activeToolNames: ['searchKnowledge', 'getContext', 'searchExact', 'listDocuments'],
  })
  assert.equal(prompt, POST_TRAINING_NATIVE_V3_SYSTEM_PROMPT)
  assert.match(prompt, /1\..*用户笔记/)
  assert.match(prompt, /8\..*待确认提案/)
  assert.match(prompt, /候选证据/)
  assert.match(prompt, /total=0/)
  assert.match(prompt, /大于 0/)
  assert.match(prompt, /保留调用额度/)
  assert.match(prompt, /整篇最终回答都不要出现/)
  assert.match(prompt, /这个项目/)
  assert.doesNotMatch(prompt, /queries|queryId|subgoalId|contextTargets|nextCursor/)
  assert.doesNotMatch(prompt, /searchNotes|keywordSearchNotes|assessEvidence/)
})

test('prompt/tool contract rejects references outside the active tool subset', () => {
  assert.doesNotThrow(() => assertPromptToolsAreActive('Use `searchKnowledge`.', ['searchKnowledge']))
  assert.throws(
    () => assertPromptToolsAreActive('Use `searchExact`.', ['searchKnowledge']),
    /inactive tools: searchExact/,
  )
})
