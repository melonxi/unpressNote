const test = require('node:test')
const assert = require('node:assert/strict')
const { validateFinalAnswer } = require('./finalAnswerGuard')

test('final guard replaces an abstaining grounded answer', () => {
  const outcome = validateFinalAnswer({
    answer: '我猜答案是 42。',
    evidenceState: { answerPolicy: 'abstain_no_evidence' },
  })
  assert.equal(outcome.action, 'safe_replace')
  assert.equal(outcome.reason, 'answer_policy_abstain')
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

test('final guard accepts valid grounded citations', () => {
  const outcome = validateFinalAnswer({
    answer: '该字段是 1024。[1]',
    citationIds: [1],
    evidenceState: { answerPolicy: 'answer_from_evidence', completeness: { required: false, proven: false } },
  })
  assert.equal(outcome.action, 'pass')
})

test('final guard accepts a citationless exact catalog count but still requires citations for item listings', () => {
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
  assert.equal(items.action, 'safe_replace')
  assert.equal(items.reason, 'missing_citation')
})

test('final guard rejects citation ids outside the current ledger', () => {
  const outcome = validateFinalAnswer({
    answer: '该字段是 1024。[2]',
    citationIds: [1],
    evidenceState: { answerPolicy: 'answer_from_evidence', completeness: { required: false, proven: false } },
  })
  assert.equal(outcome.action, 'safe_replace')
  assert.deepEqual(outcome.invalidCitationIds, [2])
})

test('final guard rejects a knowledge answer that omits every available citation', () => {
  const outcome = validateFinalAnswer({
    answer: '该字段是 1024。',
    citationIds: [1],
    evidenceState: {
      answerPolicy: 'answer_supported_parts_only',
      completeness: { required: false, proven: false },
    },
  })

  assert.equal(outcome.action, 'safe_replace')
  assert.equal(outcome.reason, 'missing_citation')
})

test('final guard requires an explicit caveat when cited evidence is stale', () => {
  const blocked = validateFinalAnswer({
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

  assert.equal(blocked.reason, 'unacknowledged_stale_index')
  assert.equal(blocked.action, 'safe_replace')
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
  assert.doesNotMatch(outcome.safeAnswer, /没有在当前笔记检索结果中找到/)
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

test('claim guard removes an uncited factual sentence but keeps a supported cited sentence', () => {
  const outcome = validateFinalAnswer({
    answer: '项目使用 SQLite 数据库。[1]\n它还部署在 AWS 上。',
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

  assert.equal(outcome.action, 'safe_replace')
  assert.equal(outcome.reason, 'unsupported_claim')
  assert.match(outcome.safeAnswer, /SQLite/)
  assert.doesNotMatch(outcome.safeAnswer, /AWS/)
  assert.equal(outcome.unsupportedClaims[0].reason, 'missing_citation')
})

test('claim guard rejects a citation whose evidence does not contain the claimed exact anchor', () => {
  const outcome = validateFinalAnswer({
    answer: '默认 embeddingDim 是 1024。[1]',
    evidenceState: {
      answerPolicy: 'answer_from_evidence',
      completeness: { required: false, proven: false },
    },
    citationIds: [1],
    evidence: [{
      citationId: 1,
      noteId: 'n1',
      content: '默认数据库是 SQLite。',
    }],
  })

  assert.equal(outcome.action, 'safe_replace')
  assert.equal(outcome.reason, 'unsupported_claim')
  assert.equal(outcome.unsupportedClaims[0].reason, 'citation_does_not_support_claim')
  assert.doesNotMatch(outcome.safeAnswer, /1024/)
})

test('claim guard accepts claim-level citations that overlap the cited evidence', () => {
  const outcome = validateFinalAnswer({
    answer: '项目使用 SQLite 数据库。[1]',
    evidenceState: {
      answerPolicy: 'answer_from_evidence',
      completeness: { required: false, proven: false },
    },
    citationIds: [1],
    evidence: [{
      citationId: 1,
      noteId: 'n1',
      content: '项目的本地数据库采用 SQLite。',
    }],
  })

  assert.equal(outcome.action, 'pass')
})
