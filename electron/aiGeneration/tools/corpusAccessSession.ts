import {
  createEvidenceLedger,
  type EvidenceBudgetProfile,
  type EvidenceBudgets,
  type EvidenceBudgetEnforcement,
  type EvidenceLedger,
  type EvidenceBudgetSnapshot,
  type BudgetExhaustionReason,
} from './evidenceLedger'
import type { KnowledgeScopeInput } from '../../../src/types/evidence'

export const DEFAULT_MAX_FOLLOW_UPS = 2

export interface CorpusAccessSessionOptions {
  maxFollowUps?: number
  noteIdHint?: string | null
  scope?: KnowledgeScopeInput | null
  budgets?: Partial<EvidenceBudgets>
  /** Agentic requests record tool usage but only enforce the wall-clock deadline. */
  budgetEnforcement?: EvidenceBudgetEnforcement
  budgetProfile?: Partial<EvidenceBudgetProfile> | null
  question?: unknown
  catalog?: unknown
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
  reason: BudgetExhaustionReason | null
  budget: EvidenceBudgetSnapshot
}

/**
 * Compatibility façade for existing knowledge tools.
 *
 * The historic session only tracked note authorization, citation ids and a
 * follow-up counter. It now delegates to EvidenceLedger while retaining that
 * public shape, so tool migrations can add evidenceState incrementally.
 */
export function createCorpusAccessSession({
  maxFollowUps = undefined,
  noteIdHint = null,
  scope = null,
  budgets = {},
  budgetEnforcement = 'deadline_only',
  budgetProfile = null,
  question = '',
  catalog = undefined,
  sessionId = undefined,
  now = undefined,
}: CorpusAccessSessionOptions = {}): EvidenceLedger {
  return createEvidenceLedger({
    ...(sessionId ? { sessionId } : {}),
    ...(typeof now === 'function' ? { now } : {}),
    noteIdHint,
    scope,
    question,
    catalog,
    budgetProfile,
    budgetEnforcement,
    budgets: {
      ...budgets,
      ...(maxFollowUps == null ? {} : { maxFollowUps }),
    },
  })
}

const BUDGET_REASON_LABELS: Record<BudgetExhaustionReason, string> = {
  tool_calls: '工具调用次数',
  retrieval_attempts: '检索尝试次数',
  context_reads: '上下文读取次数',
  enumeration_pages: '枚举分页次数',
  read_tokens: '读取 token',
  failed_attempts: '失败重试次数',
  no_progress: '连续无新增证据次数',
  deadline: '检索墙钟时间',
}

export function budgetExceededResult(
  session: Pick<EvidenceLedger, 'maxFollowUps' | 'followUpsUsed' | 'getBudgetSnapshot'>,
): BudgetExceededResult {
  const budget = session.getBudgetSnapshot()
  const reason = budget.exhaustionReason
  const reasonLabel = reason ? BUDGET_REASON_LABELS[reason] : '语料工具调用'
  return {
    status: 'budget_exceeded',
    count: 0,
    evidence: [],
    instruction: `本次问题的${reasonLabel}预算已用完。只能回答已有证据支持的部分，并明确说明其余部分因预算限制未完成；不能把预算耗尽表述成知识库中不存在相关内容。`,
    followUpsUsed: session.followUpsUsed,
    maxFollowUps: session.maxFollowUps,
    reason,
    budget,
  }
}
