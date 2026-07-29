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
  assert.match(AGENTIC_SYSTEM_PROMPT, /一次 `searchNotes`/)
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

test('agentic prompt treats multi-part user questions as one searchNotes investigation', () => {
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
  assert.match(prompt, /回答依赖用户笔记/)
  assert.match(prompt, /先判断用户明确要求回答哪些要点/)
  assert.match(prompt, /只有 evidence 文本直接支持.*才算已覆盖/)
  assert.match(prompt, /写工具只生成待确认提案/)
  assert.match(prompt, /total=0/)
  assert.match(prompt, /大于 0/)
  assert.match(prompt, /仍有缺口.*继续调查/)
  assert.match(prompt, /整篇最终回答都不要出现/)
  assert.match(prompt, /这个项目/)
  assert.match(prompt, /nextCursor/)
  assert.doesNotMatch(prompt, /searchNotes|keywordSearchNotes|assessEvidence/)
})

test('V3 prompt selects tools by gap type and keeps the investigation path open', () => {
  const prompt = buildAgenticSystemPrompt({
    contractVersion: 'v3',
    routingContractVersion: 'v1',
    activeToolNames: ['searchKnowledge', 'getContext', 'searchExact', 'listDocuments'],
    currentQuestion: '这个项目的完整工具调用流程是什么？',
  })

  assert.match(prompt, /先判断缺口类型和可能位置/)
  assert.match(prompt, /使用 `getContext`.*前后文.*同一段流程.*同一章节附近/)
  assert.match(prompt, /使用 `searchKnowledge`.*新的子问题.*其他笔记.*非相邻章节/)
  assert.match(prompt, /使用 `searchExact`.*明确名称.*配置键.*字面字符串/)
  assert.match(prompt, /调查路径不固定/)
  assert.match(prompt, /`searchKnowledge` → `getContext` → `searchKnowledge`/)
  // 死词先定位、再限定范围做语义检索：这条路径以前只在 schema 里隐含，没在提示词里说过。
  assert.match(prompt, /`searchExact` → 用命中的 noteId 限定范围的 `searchKnowledge`/)
  assert.match(prompt, /这个 noteId 也可以来自 `searchExact` 的命中/)
  assert.match(prompt, /概念性问题没有可靠字面锚点，直接语义检索，不要先猜词去扫/)
  assert.match(prompt, /调用上下文工具后仍缺证据时.*语义调查或精确字面核实/)
  assert.match(prompt, /不能只替换近义词而保持相同目标、范围和检索方式/)
  assert.match(prompt, /仍有缺口.*继续调查，不要过早回答/)
})

test('V3 prompt closes negative-evidence investigations without irrelevant citations or empty answers', () => {
  const prompt = buildAgenticSystemPrompt({
    contractVersion: 'v3',
    routingContractVersion: 'v1',
    activeToolNames: ['searchKnowledge', 'getContext', 'searchExact', 'listDocuments'],
    currentQuestion: '我的笔记里有没有记录 Terraform state lock 的处理步骤？',
  })

  assert.match(prompt, /“笔记里是否记录了 X”这类否定性问题/)
  assert.match(prompt, /必要判别锚点/)
  assert.match(prompt, /尚未验证且实质不同的别名、子概念、范围或另一个用户要点/)
  assert.match(prompt, /翻译、近义改写不构成新假设/)
  assert.match(prompt, /fresh 且 complete 的 exhaustive total=0 后，结束该锚点的调查/)
  assert.match(prompt, /不得为了强化同一“未找到”结论而重搜/)
  assert.match(prompt, /可能耗尽最后可用的 Agent 步数/)
  assert.match(prompt, /绝不能以空回答结束/)
  assert.match(prompt, /只有该字面锚点可以表述为当前范围内未找到记录/)
  assert.match(prompt, /该结论不放 \[N\].*不要列出、引用或叙述仅主题相关、无关的候选证据、语料主题或笔记标题/)
  assert.match(prompt, /当前检索没有找到直接支持，无法确认笔记是否记录了 X/)
  assert.match(prompt, /不得断言笔记里不存在 X 或解释无关检索过程/)
  assert.match(prompt, /其他有直接证据支持的子结论仍按正常规则引用/)
})

test('V3 investigation policy names only tools active in the current request', () => {
  const prompt = buildAgenticSystemPrompt({
    contractVersion: 'v3',
    routingContractVersion: 'v1',
    activeToolNames: ['searchKnowledge'],
    currentQuestion: '这个项目为什么这样设计？',
  })

  assert.match(prompt, /使用 `searchKnowledge`/)
  assert.doesNotMatch(prompt, /`getContext`/)
  assert.doesNotMatch(prompt, /`searchExact`/)
  assert.doesNotMatch(prompt, /`listDocuments`/)
})

test('agent prompt separates private no-evidence abstention from open-domain general knowledge fallback', () => {
  const v2 = buildAgenticSystemPrompt({ knowledgeToolName: 'searchKnowledge', contractVersion: 'v2' })
  const v3 = buildAgenticSystemPrompt({
    contractVersion: 'v3',
    routingContractVersion: 'v1',
    activeToolNames: ['searchKnowledge'],
    currentQuestion: '什么是元气森林',
  })

  assert.match(v2, /普通开放域问题/)
  assert.match(v2, /不来自用户笔记/)
  assert.match(v3, /普通开放域问题/)
  assert.match(v3, /未使用用户笔记证据/)
})

test('prompt/tool contract rejects references outside the active tool subset', () => {
  assert.doesNotThrow(() => assertPromptToolsAreActive('Use `searchKnowledge`.', ['searchKnowledge']))
  assert.throws(
    () => assertPromptToolsAreActive('Use `searchExact`.', ['searchKnowledge']),
    /inactive tools: searchExact/,
  )
})
