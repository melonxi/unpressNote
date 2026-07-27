import type { EvidenceBudgets } from './evidenceLedger'

export type AgenticTaskBudgetKind =
  | 'lookup'
  | 'long_document'
  | 'multi_part'
  | 'enumerate'
  | 'verify'

export interface AgenticTaskBudgetProfile {
  id: AgenticTaskBudgetKind
  reason: string
  maxAgentSteps: number
  budgets: EvidenceBudgets
}

const VERIFY_PATTERN = /(?:是否|能否|有没有|存在吗|不存在|没有任何|未发现|未找到|找不到|验证|核实|确认|verify|whether|exist|not\s+found|does\s+not\s+exist|none|zero)/i
const ENUMERATE_PATTERN = /(?:列出|罗列|枚举|所有|全部|一共|总共|多少[篇个条项种]|几个|几篇|哪些(?:笔记|文档|文章|任务|待办|表格|代码块|标题)|\b(?:list|enumerate|all|every|total|how\s+many|which\s+(?:notes?|documents?))\b)/i
const MULTI_PART_PATTERN = /(?:比较|对比|分别|各自|异同|差异|优缺点|同时回答|以及为什么|compare|versus|\bvs\.?\b|differences?|pros?\s+and\s+cons?)/i
const LONG_DOCUMENT_PATTERN = /(?:全文|整篇|完整章节|完整上下文|逐段|逐节|详细总结|通读|从头到尾|whole\s+(?:note|document)|full\s+(?:note|document|chapter|context)|section\s+by\s+section)/i

const PROFILE_LIMITS: Record<AgenticTaskBudgetKind, Omit<AgenticTaskBudgetProfile, 'id' | 'reason'>> = {
  lookup: {
    maxAgentSteps: 8,
    budgets: {
      maxToolCalls: 6,
      maxFollowUps: 5,
      maxRetrievalAttempts: 4,
      maxJudgeCalls: 1,
      maxContextReads: 2,
      maxEnumerationPages: 2,
      maxReadTokens: 10_000,
      maxFailedAttempts: 2,
      maxConsecutiveNoProgress: 2,
      deadlineMs: 45_000,
    },
  },
  long_document: {
    maxAgentSteps: 10,
    budgets: {
      maxToolCalls: 8,
      maxFollowUps: 7,
      maxRetrievalAttempts: 4,
      maxJudgeCalls: 1,
      maxContextReads: 4,
      maxEnumerationPages: 1,
      maxReadTokens: 24_000,
      maxFailedAttempts: 2,
      maxConsecutiveNoProgress: 2,
      deadlineMs: 60_000,
    },
  },
  multi_part: {
    maxAgentSteps: 12,
    budgets: {
      maxToolCalls: 10,
      maxFollowUps: 9,
      maxRetrievalAttempts: 8,
      maxJudgeCalls: 1,
      maxContextReads: 3,
      maxEnumerationPages: 3,
      maxReadTokens: 18_000,
      maxFailedAttempts: 2,
      maxConsecutiveNoProgress: 2,
      deadlineMs: 90_000,
    },
  },
  enumerate: {
    maxAgentSteps: 12,
    budgets: {
      maxToolCalls: 10,
      maxFollowUps: 9,
      maxRetrievalAttempts: 6,
      maxJudgeCalls: 0,
      maxContextReads: 1,
      maxEnumerationPages: 8,
      maxReadTokens: 6_000,
      maxFailedAttempts: 2,
      maxConsecutiveNoProgress: 2,
      deadlineMs: 60_000,
    },
  },
  verify: {
    maxAgentSteps: 10,
    budgets: {
      maxToolCalls: 8,
      maxFollowUps: 7,
      maxRetrievalAttempts: 6,
      maxJudgeCalls: 0,
      maxContextReads: 1,
      maxEnumerationPages: 4,
      maxReadTokens: 6_000,
      maxFailedAttempts: 2,
      maxConsecutiveNoProgress: 2,
      deadlineMs: 60_000,
    },
  },
}

export function classifyAgenticTaskBudget(question: unknown): {
  id: AgenticTaskBudgetKind
  reason: string
} {
  const text = String(question || '').trim()
  if (VERIFY_PATTERN.test(text)) {
    return { id: 'verify', reason: '问题要求验证存在性、缺失或真假，需要保留精确扫描修复额度' }
  }
  if (ENUMERATE_PATTERN.test(text)) {
    return { id: 'enumerate', reason: '问题要求计数或枚举完整集合，需要为确定性分页保留额度' }
  }
  if (MULTI_PART_PATTERN.test(text) || (text.match(/[？?]/g)?.length || 0) > 1) {
    return { id: 'multi_part', reason: '问题包含比较或多个子目标，需要为独立查询和有限修复分配额度' }
  }
  if (LONG_DOCUMENT_PATTERN.test(text)) {
    return { id: 'long_document', reason: '问题要求读取长文档或完整章节，需要提高上下文分页和读取额度' }
  }
  return { id: 'lookup', reason: '普通事实或概念查找采用低调用上限并快速停止' }
}

export function resolveAgenticTaskBudgetProfile(question: unknown): AgenticTaskBudgetProfile {
  const classification = classifyAgenticTaskBudget(question)
  const profile = PROFILE_LIMITS[classification.id]
  return {
    id: classification.id,
    reason: classification.reason,
    maxAgentSteps: profile.maxAgentSteps,
    budgets: { ...profile.budgets },
  }
}
