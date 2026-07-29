const test = require('node:test')
const assert = require('node:assert/strict')
const { validateFinalAnswer, validateClaimCitationSupport } = require('./finalAnswerGuard')

test('final guard replaces an abstaining grounded answer and keeps the original for audit', () => {
  const outcome = validateFinalAnswer({
    answer: '我猜答案是 42。',
    evidenceState: { answerPolicy: 'abstain_no_evidence' },
  })
  assert.equal(outcome.action, 'safe_replace')
  assert.equal(outcome.reason, 'answer_policy_abstain')
  assert.match(outcome.safeAnswer, /没有在你的笔记里找到/)
  assert.equal(outcome.originalAnswer, '我猜答案是 42。')
})

test('final guard blocks completeness language without an exhaustive proof', () => {
  const outcome = validateFinalAnswer({
    answer: '所有笔记只有这一篇。[1]',
    citationIds: [1],
    evidenceState: {
      answerPolicy: 'answer_supported_parts_only',
      completeness: { required: true, proven: false },
    },
  })
  assert.equal(outcome.action, 'safe_replace')
  assert.equal(outcome.reason, 'unproven_completeness')
  assert.match(outcome.safeAnswer, /不足以证明/)
})

test('final guard blocks an unsupported numeric total even without the word all', () => {
  const result = validateFinalAnswer({
    answer: '当前共有 3 篇笔记。[1]',
    evidenceState: {
      answerPolicy: 'answer_supported_parts_only',
      completeness: { required: true, proven: false },
    },
    citationIds: [1],
  })

  assert.equal(result.action, 'safe_replace')
  assert.equal(result.reason, 'unproven_completeness')
})

test('unproven completeness replacement enumerates the notes the answer had cited', () => {
  const outcome = validateFinalAnswer({
    answer: '一共只有两篇：入门与部署。[1][2]',
    citationIds: [1, 2],
    evidence: [
      { citationId: 1, noteTitle: 'Claude Code 入门' },
      { citationId: 2, noteTitle: 'Claude Code 部署' },
    ],
    evidenceState: {
      answerPolicy: 'answer_supported_parts_only',
      completeness: { required: true, proven: false },
    },
  })

  assert.equal(outcome.action, 'safe_replace')
  assert.match(outcome.safeAnswer, /《Claude Code 入门》/)
  assert.match(outcome.safeAnswer, /《Claude Code 部署》/)
})

test('final guard accepts valid grounded citations', () => {
  const outcome = validateFinalAnswer({
    answer: '该字段是 1024。[1]',
    citationIds: [1],
    evidenceState: { answerPolicy: 'answer_from_evidence', completeness: { required: false, proven: false } },
  })
  assert.equal(outcome.action, 'pass')
})

test('final guard accepts a citationless exact catalog count but amends an uncited item listing', () => {
  const count = validateFinalAnswer({
    answer: '知识库中共有 3 篇文档。',
    citationIds: [1],
    evidenceState: {
      answerPolicy: 'answer_from_evidence',
      completeness: { required: true, proven: true, coverage: 'count' },
    },
  })
  const items = validateFinalAnswer({
    answer: '全部文档标题为 Alpha、Beta 和 Gamma。',
    citationIds: [1, 2, 3],
    evidenceState: {
      answerPolicy: 'answer_from_evidence',
      completeness: { required: true, proven: true, coverage: 'items' },
    },
  })

  assert.equal(count.action, 'pass')
  assert.equal(items.action, 'amend')
  assert.equal(items.reason, 'missing_citation')
  assert.match(items.safeAnswer, /Alpha、Beta 和 Gamma/)
  assert.match(items.safeAnswer, /没有标注笔记引用/)
})

test('final guard strips out-of-ledger citation markers instead of discarding the answer', () => {
  const outcome = validateFinalAnswer({
    answer: '该字段是 1024。[2]',
    citationIds: [1],
    evidenceState: { answerPolicy: 'answer_from_evidence', completeness: { required: false, proven: false } },
  })
  assert.equal(outcome.action, 'amend')
  assert.equal(outcome.reason, 'invalid_citation')
  assert.deepEqual(outcome.invalidCitationIds, [2])
  assert.match(outcome.safeAnswer, /该字段是 1024。/)
  assert.doesNotMatch(outcome.safeAnswer, /\[2\]/)
  assert.match(outcome.safeAnswer, /1 处引用编号不在本次检索结果里/)
  assert.equal(outcome.originalAnswer, '该字段是 1024。[2]')
})

test('final guard keeps an uncited knowledge answer and appends a citation notice', () => {
  const outcome = validateFinalAnswer({
    answer: '该字段是 1024。',
    citationIds: [1],
    evidenceState: {
      answerPolicy: 'answer_supported_parts_only',
      completeness: { required: false, proven: false },
    },
  })

  assert.equal(outcome.action, 'amend')
  assert.equal(outcome.reason, 'missing_citation')
  assert.match(outcome.safeAnswer, /该字段是 1024。/)
  assert.match(outcome.safeAnswer, /没有标注笔记引用/)
})

// 系统提示（POST_TRAINING_NATIVE_V3_SYSTEM_PROMPT 规则 3、AGENTIC_SYSTEM_PROMPT 规则 5）
// 明确要求"范围内没有记录"这类结论不挂 [N]。守卫不再用语序正则去识别这类合规
// 弃权（旧 NO_MATCH_DISCLOSURE 绑定特定模型措辞，换模型即静默失效）：一律走
// amend，原文保留，只附一行提示。误判代价从"整段没收"降为"多一行提示"。
test('final guard keeps a citationless "not found in notes" conclusion intact', () => {
  const answers = [
    '根据查询结果，你的笔记里没有写过 Postgres VACUUM 参数调优的相关内容。',
    '根据目前知识库中的笔记，我搜索了多次，没有找到关于当前项目具体使用的 embedding 模型名称和接口的记录。',
    '知识库中没有找到关于这两个概念的专门笔记，我基于通用理解来回答……',
  ]
  for (const answer of answers) {
    const outcome = validateFinalAnswer({
      answer,
      citationIds: [1, 2, 3],
      evidenceState: {
        answerPolicy: 'answer_supported_parts_only',
        completeness: { required: false, proven: false },
      },
    })
    assert.equal(outcome.action, 'amend', `expected amend for: ${answer}`)
    assert.ok(outcome.safeAnswer.includes(answer), `expected original text kept for: ${answer}`)
  }
})

// 零命中结论本身有穷尽扫描背书，挂了无关引用只是格式违约：剥掉标记、附提示，
// 不再整段没收（复合问题里有证据的回答也因此不会被零命中子问题连坐）。
test('final guard strips irrelevant citations from an exhaustive zero-match conclusion', () => {
  const cited = validateFinalAnswer({
    answer: '完整扫描没有找到相关记录。[1]',
    citationIds: [1],
    evidence: [{ citationId: 1, content: '相似但无关的候选内容。' }],
    evidenceState: {
      answerPolicy: 'answer_from_evidence',
      citationPolicy: 'forbidden_for_zero_match',
      completeness: { required: true, proven: true, coverage: 'items' },
    },
  })
  const uncited = validateFinalAnswer({
    answer: '完整扫描没有找到相关记录。',
    citationIds: [1],
    evidence: [{ citationId: 1, content: '相似但无关的候选内容。' }],
    evidenceState: {
      answerPolicy: 'answer_from_evidence',
      citationPolicy: 'forbidden_for_zero_match',
      completeness: { required: true, proven: true, coverage: 'items' },
    },
  })

  assert.equal(cited.action, 'amend')
  assert.equal(cited.reason, 'zero_match_citation')
  assert.match(cited.safeAnswer, /完整扫描没有找到相关记录。/)
  assert.doesNotMatch(cited.safeAnswer, /\[1\]/)
  assert.match(cited.safeAnswer, /已移除 1 处引用标记/)
  assert.equal(uncited.action, 'pass')
})

test('a proven completeness claim gets a verifiable provenance line appended', () => {
  const outcome = validateFinalAnswer({
    answer: '你的笔记里不存在 Kubernetes NetworkPolicy 的配置示例。',
    citationIds: [],
    evidence: [],
    evidenceState: {
      answerPolicy: 'answer_from_evidence',
      completeness: {
        required: true,
        proven: true,
        coverage: 'items',
        proofScans: [{ toolName: 'searchExact', query: 'NetworkPolicy', total: 0 }],
      },
    },
  })

  assert.equal(outcome.action, 'amend')
  assert.equal(outcome.reason, 'completeness_provenance')
  assert.match(outcome.safeAnswer, /你的笔记里不存在 Kubernetes NetworkPolicy 的配置示例。/)
  assert.match(outcome.safeAnswer, /「NetworkPolicy」（0 命中）/)
})

test('final guard allows an open-domain general-knowledge answer after gated retrieval returns no evidence', () => {
  const outcome = validateFinalAnswer({
    answer: '以下基于通用知识回答：元气森林是一家饮料品牌。',
    evidenceState: { answerPolicy: 'general_knowledge' },
    citationIds: [],
    evidence: [],
  })

  assert.equal(outcome.action, 'pass')
  assert.equal(outcome.reason, 'ok')
})

test('final guard appends the stale-index caveat itself instead of discarding the answer', () => {
  const amended = validateFinalAnswer({
    answer: '项目使用 SQLite。[1]',
    evidenceState: {
      answerPolicy: 'answer_supported_parts_only',
      completeness: { required: false, proven: false },
      freshness: { status: 'stale', unverifiedEvidenceDocumentIds: ['n1'] },
    },
    citationIds: [1],
  })
  const caveated = validateFinalAnswer({
    answer: '索引尚未同步完成；旧索引显示项目使用 SQLite。[1]',
    evidenceState: {
      answerPolicy: 'answer_supported_parts_only',
      completeness: { required: false, proven: false },
      freshness: { status: 'stale', unverifiedEvidenceDocumentIds: ['n1'] },
    },
    citationIds: [1],
  })

  assert.equal(amended.action, 'amend')
  assert.equal(amended.reason, 'unacknowledged_stale_index')
  assert.match(amended.safeAnswer, /项目使用 SQLite。\[1\]/)
  assert.match(amended.safeAnswer, /尚未确认同步完成/)
  assert.equal(caveated.action, 'pass')
})

test('final guard distinguishes syncing index from a confirmed no-evidence result', () => {
  const outcome = validateFinalAnswer({
    answer: '没有找到。',
    evidenceState: {
      answerPolicy: 'abstain_no_evidence',
      completeness: { required: false, proven: false },
      freshness: {
        tracked: true,
        status: 'syncing',
        unverifiedEvidenceDocumentIds: [],
      },
    },
    citationIds: [],
  })

  assert.match(outcome.safeAnswer, /索引/)
  assert.match(outcome.safeAnswer, /同步/)
  assert.doesNotMatch(outcome.safeAnswer, /没有在你的笔记里找到/)
})

test('final guard treats existence denial as a completeness claim', () => {
  const outcome = validateFinalAnswer({
    answer: '知识库中不存在这个配置项。',
    evidenceState: {
      answerPolicy: 'answer_supported_parts_only',
      completeness: { required: true, proven: false },
    },
    citationIds: [],
  })

  assert.equal(outcome.reason, 'unproven_completeness')
  assert.equal(outcome.action, 'safe_replace')
})

test('final guard distinguishes budget exhaustion from confirmed no evidence', () => {
  const outcome = validateFinalAnswer({
    answer: '知识库里没有相关内容。',
    evidenceState: {
      answerPolicy: 'abstain_no_evidence',
      completeness: { required: true, proven: false },
      budget: {
        exhausted: true,
        exhaustionReason: 'no_progress',
        profile: { id: 'verify' },
      },
    },
    citationIds: [],
  })

  assert.equal(outcome.reason, 'budget_exhausted')
  assert.equal(outcome.action, 'safe_replace')
  assert.match(outcome.safeAnswer, /预算/)
  assert.match(outcome.safeAnswer, /不.*等于|不能把/)
})

test('budget exhaustion on an evidence-backed answer appends a coverage notice instead of replacing', () => {
  const outcome = validateFinalAnswer({
    answer: '找到两条部署记录。[1]',
    citationIds: [1],
    evidenceState: {
      answerPolicy: 'answer_supported_parts_only',
      completeness: { required: false, proven: false },
      budget: { exhausted: true, exhaustionReason: 'no_progress', profile: { id: 'verify' } },
    },
  })

  assert.equal(outcome.action, 'amend')
  assert.equal(outcome.reason, 'budget_exhausted')
  assert.match(outcome.safeAnswer, /找到两条部署记录。\[1\]/)
  assert.match(outcome.safeAnswer, /预算已用完/)
})

test('amend reasons stack when several repairs apply at once', () => {
  const outcome = validateFinalAnswer({
    answer: '项目使用 SQLite。[1][7]',
    citationIds: [1],
    evidenceState: {
      answerPolicy: 'answer_supported_parts_only',
      completeness: { required: false, proven: false },
      freshness: { status: 'stale', unverifiedEvidenceDocumentIds: ['n1'] },
    },
  })

  assert.equal(outcome.action, 'amend')
  assert.deepEqual(outcome.reasons, ['invalid_citation', 'unacknowledged_stale_index'])
  assert.doesNotMatch(outcome.safeAnswer, /\[7\]/)
  assert.match(outcome.safeAnswer, /\[1\]/)
})

// 写入提案回合：回答是提案说明，不套弃权/完整性契约，但引用修补照常。
test('amend_only mode skips replace-class checks but still repairs citations', () => {
  const outcome = validateFinalAnswer({
    answer: '我建议新建一篇笔记记录这个决定。[9]',
    citationIds: [1],
    mode: 'amend_only',
    evidenceState: {
      answerPolicy: 'abstain_no_evidence',
      completeness: { required: true, proven: false },
    },
  })

  assert.equal(outcome.action, 'amend')
  assert.equal(outcome.reason, 'invalid_citation')
  assert.match(outcome.safeAnswer, /我建议新建一篇笔记记录这个决定。/)
  assert.doesNotMatch(outcome.safeAnswer, /\[9\]/)
})

// 逐句字词重合度检查已退出运行链路（改写与跨引用汇总会被误杀），
// validateFinalAnswer 不再据此改写；函数保留为离线评测指标。
test('runtime guard does not rewrite claims from semantic overlap heuristics', () => {
  const outcome = validateFinalAnswer({
    answer: '项目使用 SQLite 数据库。[1]\n它还部署在 AWS 上。[1]',
    evidenceState: {
      answerPolicy: 'answer_from_evidence',
      completeness: { required: false, proven: false },
    },
    citationIds: [1],
    evidence: [{
      citationId: 1,
      noteId: 'n1',
      noteTitle: '架构',
      content: '项目的本地数据库采用 SQLite。',
    }],
  })

  assert.equal(outcome.action, 'pass')
})

test('offline claim-support metric still flags uncited and unsupported sentences', () => {
  const issues = validateClaimCitationSupport({
    answer: '项目使用 SQLite 数据库。[1]\n它还部署在 AWS 上。\n默认 embeddingDim 是 1024。[1]',
    evidence: [{
      citationId: 1,
      noteId: 'n1',
      noteTitle: '架构',
      content: '项目的本地数据库采用 SQLite。',
    }],
  })

  assert.equal(issues.length, 2)
  assert.equal(issues[0].reason, 'missing_citation')
  assert.match(issues[0].claim, /AWS/)
  assert.equal(issues[1].reason, 'citation_does_not_support_claim')
  assert.match(issues[1].claim, /1024/)
})
