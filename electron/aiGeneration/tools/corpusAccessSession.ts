import { createEvidenceLedger, type EvidenceBudgets, type EvidenceLedger } from './evidenceLedger'
import type { KnowledgeScopeInput } from '../../../src/types/evidence'

export const DEFAULT_MAX_FOLLOW_UPS = 2

export interface CorpusAccessSessionOptions {
  maxFollowUps?: number
  noteIdHint?: string | null
  scope?: KnowledgeScopeInput | null
  budgets?: Partial<EvidenceBudgets>
  question?: unknown
  sessionId?: string
  now?: () => number
}

export interface BudgetExceededResult {
  status: 'budget_exceeded'
  count: 0
  evidence: []
  instruction: string
  followUpsUsed: number
  maxFollowUps: number
}

/**
 * Compatibility façade for existing knowledge tools.
 *
 * The historic session only tracked note authorization, citation ids and a
 * follow-up counter. It now delegates to EvidenceLedger while retaining that
 * public shape, so tool migrations can add evidenceState incrementally.
 */
export function createCorpusAccessSession({
  maxFollowUps = DEFAULT_MAX_FOLLOW_UPS,
  noteIdHint = null,
  scope = null,
  budgets = {},
  question = '',
  sessionId = undefined,
  now = undefined,
}: CorpusAccessSessionOptions = {}): EvidenceLedger {
  return createEvidenceLedger({
    ...(sessionId ? { sessionId } : {}),
    ...(typeof now === 'function' ? { now } : {}),
    noteIdHint,
    scope,
    question,
    budgets: { ...budgets, maxFollowUps },
  })
}

export function budgetExceededResult(session: Pick<EvidenceLedger, 'maxFollowUps' | 'followUpsUsed'>): BudgetExceededResult {
  return {
    status: 'budget_exceeded',
    count: 0,
    evidence: [],
    instruction: `本次问题的语料工具跟进预算已用完（最多 ${session.maxFollowUps} 次）。只能基于已有证据回答，不能继续读取。`,
    followUpsUsed: session.followUpsUsed,
    maxFollowUps: session.maxFollowUps,
  }
}
