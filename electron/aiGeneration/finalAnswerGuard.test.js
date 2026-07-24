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

test('final guard rejects citation ids outside the current ledger', () => {
  const outcome = validateFinalAnswer({
    answer: '该字段是 1024。[2]',
    citationIds: [1],
    evidenceState: { answerPolicy: 'answer_from_evidence', completeness: { required: false, proven: false } },
  })
  assert.equal(outcome.action, 'safe_replace')
  assert.deepEqual(outcome.invalidCitationIds, [2])
})
