import { deriveCompleteness } from './tools/assessmentEngine'
import type { FinalAnswerGuardMode } from './finalAnswerGuard'

/*
 * Agent 最终守卫的装配逻辑：从台账快照推导 answerPolicy / citationPolicy /
 * completeness，拼出 finalAnswerGuard 的输入。
 *
 * 线上（ipcHandlers）和评测脚本（rag-eval-agentic）必须调用同一个 buildAgentFinalGuard，
 * 不允许各自手抄一份——此前评测脚本抄的那份没跟上线上修复，写入提案题测的一直是旧行为。
 */

export interface CorpusSnapshot {
  question?: unknown
  attempts?: Array<{
    attemptId?: unknown
    toolName?: unknown
    status?: unknown
    total?: unknown
    returned?: unknown
    truncated?: unknown
    exhaustive?: unknown
    proof?: unknown
  }>
  scope?: unknown
  latestAssessment?: Record<string, unknown> | null
  freshness?: Record<string, unknown> | null
  budget?: Record<string, unknown> | null
  evidence: Array<{ citationId?: unknown }>
}

export function deriveAgentAnswerPolicy(
  snapshot: Pick<CorpusSnapshot, 'attempts' | 'evidence'>,
  completeness: { proven?: unknown } | null = null,
  { privateKnowledgeRequired = true }: { privateKnowledgeRequired?: boolean } = {},
) {
  const knowledgeAttempted = (snapshot.attempts || []).some((attempt) => (
    ['searchKnowledge', 'searchExact', 'keywordSearchNotes', 'listDocuments', 'queryNodes']
      .includes(String(attempt?.toolName || ''))
  ))
  if (!knowledgeAttempted) return null
  if (completeness?.proven) return 'answer_from_evidence'
  if (snapshot.evidence.length) return 'answer_supported_parts_only'
  return privateKnowledgeRequired ? 'abstain_no_evidence' : 'general_knowledge'
}

/**
 * 只有「支撑本次完整性证明的那几次扫描」全是零命中，才判零命中状态。
 * proofAttemptIds 由 deriveCompleteness 从台账给出：本轮所有跑完的穷尽扫描。
 * 复合问题里子问题 A 找到证据、子问题 B 零命中时，A 的非零扫描会让判定落空，
 * 不会把有证据的回答误判成「没找到匹配记录」。
 */
export function deriveAgentCitationPolicy(
  snapshot: Pick<CorpusSnapshot, 'attempts'>,
  completeness: { required?: unknown; proven?: unknown; proofAttemptIds?: unknown } | null = null,
): 'forbidden_for_zero_match' | null {
  if (!completeness?.proven) return null
  const proofIds = new Set(
    (Array.isArray(completeness.proofAttemptIds) ? completeness.proofAttemptIds : []).map(String),
  )
  if (!proofIds.size) return null
  const proofAttempts = (snapshot.attempts || [])
    .filter((attempt) => proofIds.has(String(attempt?.attemptId || '')))
  if (!proofAttempts.length) return null
  const allZeroMatch = proofAttempts.every((attempt) => (
    attempt.exhaustive === true
    && Number(attempt.total) === 0
    && ['ok', 'no_evidence'].includes(String(attempt.status || ''))
  ))
  return allZeroMatch ? 'forbidden_for_zero_match' : null
}

export function requiresPrivateKnowledge(
  question: unknown,
  { noteIdHint = null }: { noteIdHint?: string | null } = {},
): boolean {
  if (typeof noteIdHint === 'string' && noteIdHint.trim()) return true
  const text = String(question || '').replace(/\s+/g, ' ').trim()
  if (!text) return false
  const chinesePrivateSource = /(?:我的|用户的)(?:笔记|文档|资料|知识库)|(?:笔记|文档|知识库)(?:里|中|内)|(?:根据|基于|结合|查看|检查|查找)(?:我的|用户的)?(?:笔记|文档|资料|知识库)|我们(?:之前|当时|项目|的决定|的决策)|(?:这个|当前|本)(?:项目|文档|笔记|知识库)|这套(?:方案|系统|架构)|项目(?:里|中|内|历史)|既有(?:决策|方案)|历史决策/
  const englishPrivateSource = /\b(?:my|the user's)\s+(?:notes?|documents?|knowledge\s*base)|\b(?:our|this|current)\s+(?:project|system|architecture)|\b(?:we previously|our previous decision)\b/i
  return chinesePrivateSource.test(text) || englishPrivateSource.test(text)
}

export interface AgentFinalGuardInput {
  enforce: true
  mode?: FinalAnswerGuardMode
  evidenceState: {
    answerPolicy: unknown
    citationPolicy: unknown
    completeness: unknown
    freshness: unknown
    budget: unknown
  }
  citationIds: number[]
  evidence: CorpusSnapshot['evidence']
}

export function buildAgentFinalGuard({
  session,
  noteIdHint = null,
  mutationProposed = false,
}: {
  session: { getSnapshot(): unknown }
  noteIdHint?: string | null
  mutationProposed?: boolean
}): AgentFinalGuardInput {
  const snapshot = session.getSnapshot() as CorpusSnapshot
  const completeness = deriveCompleteness({
    question: snapshot.question,
    attempts: snapshot.attempts,
    scope: snapshot.scope as NonNullable<Parameters<typeof deriveCompleteness>[0]>['scope'],
    freshness: snapshot.freshness as NonNullable<Parameters<typeof deriveCompleteness>[0]>['freshness'],
  })
  const answerPolicy = deriveAgentAnswerPolicy(snapshot, completeness, {
    privateKnowledgeRequired: requiresPrivateKnowledge(snapshot.question, { noteIdHint }),
  })
  const citationPolicy = deriveAgentCitationPolicy(snapshot, completeness)
  return {
    enforce: true,
    // 写入提案回合的回答是提案说明，不套完整性/弃权契约；但无效引用剥除
    // 和提示行照常生效，不整段免检。
    ...(mutationProposed ? { mode: 'amend_only' as const } : {}),
    evidenceState: {
      answerPolicy,
      citationPolicy,
      completeness,
      freshness: snapshot.freshness,
      budget: snapshot.budget,
    },
    citationIds: (snapshot.evidence || [])
      .map((item) => Number(item?.citationId))
      .filter(Number.isInteger),
    evidence: snapshot.evidence || [],
  }
}
