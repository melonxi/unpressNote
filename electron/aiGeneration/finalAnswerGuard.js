const COMPLETENESS_CLAIM = /所有|全部|一共|总共|没有任何|没有一[个条篇项种]|仅有这些|只有这些|(?:有|共|共有)\s*[零一二三四五六七八九十百千万两\d]+\s*[个条篇项种]|\b(?:all|every|total|none|only\s+these|there\s+(?:are|is)\s+\d+)\b/i

function parseCitationIds(text) {
  const ids = []
  const seen = new Set()
  const pattern = /\[(\d+)\]/g
  let match
  while ((match = pattern.exec(String(text || ''))) !== null) {
    const id = Number(match[1])
    if (Number.isInteger(id) && id > 0 && !seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
  }
  return ids
}

function safeAnswerFor({ answerPolicy, completeness }) {
  if (answerPolicy === 'abstain_no_evidence') {
    return '我没有在当前笔记检索结果中找到可用于回答这个问题的证据，因此不能据此给出结论。'
  }
  if (completeness?.required && !completeness?.proven) {
    return '当前检索结果不足以证明“全部”或“没有任何”这类完整结论；我只能确认现有证据覆盖的内容。'
  }
  return '当前回答的引用无法验证。为避免把未证实内容当作笔记事实，我暂不输出该结论。'
}

/**
 * Pure, deterministic final answer guard. It validates citation identity and
 * completeness safety; semantic claim support remains an explicit future step.
 */
function validateFinalAnswer({ answer, evidenceState = null, citationIds = [] } = {}) {
  const allowed = new Set((Array.isArray(citationIds) ? citationIds : [])
    .map(Number)
    .filter(Number.isInteger))
  const used = parseCitationIds(answer)
  const invalidCitationIds = used.filter((id) => !allowed.has(id))
  const answerPolicy = evidenceState?.answerPolicy || null
  const completeness = evidenceState?.completeness || { required: false, proven: false }

  if (answerPolicy === 'abstain_no_evidence') {
    return {
      action: 'safe_replace',
      reason: 'answer_policy_abstain',
      invalidCitationIds,
      safeAnswer: safeAnswerFor({ answerPolicy, completeness }),
    }
  }
  if (invalidCitationIds.length) {
    return {
      action: 'safe_replace',
      reason: 'invalid_citation',
      invalidCitationIds,
      safeAnswer: safeAnswerFor({ answerPolicy, completeness }),
    }
  }
  if (completeness.required && !completeness.proven && COMPLETENESS_CLAIM.test(String(answer || ''))) {
    return {
      action: 'safe_replace',
      reason: 'unproven_completeness',
      invalidCitationIds: [],
      safeAnswer: safeAnswerFor({ answerPolicy, completeness }),
    }
  }
  return { action: 'pass', reason: 'ok', invalidCitationIds: [] }
}

module.exports = {
  COMPLETENESS_CLAIM,
  parseCitationIds,
  validateFinalAnswer,
}
