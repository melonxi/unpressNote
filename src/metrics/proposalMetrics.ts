import {
  summarizeEvidenceMetrics,
  type EvidenceChatMessageLike,
  type EvidenceDocChatLike,
  type EvidenceToolCallLike,
} from './evidenceMetrics'

const MIN_RATE_SAMPLE = 20

type ProposalAction = 'createNote' | 'appendToNote' | 'editNote' | 'other'
type ProposalSource = 'mcp' | 'chat' | 'legacy'

interface UsageInfoLike {
  prompt_tokens?: unknown
  promptTokens?: unknown
  completion_tokens?: unknown
  completionTokens?: unknown
  total_tokens?: unknown
  totalTokens?: unknown
}

interface ToolCallLike extends EvidenceToolCallLike {
  [field: string]: unknown
  toolName?: unknown
  trace?: unknown
  startedAt?: unknown
  endedAt?: unknown
}

interface ProposalLike {
  proposalId?: unknown
  toolCallId?: unknown
  source?: unknown
  action?: unknown
  proposalStatus?: unknown
  resolvedAt?: unknown
  acceptAttempts?: unknown
  proposedAt?: unknown
  [field: string]: unknown
}

interface ChatMessageLike extends EvidenceChatMessageLike {
  [field: string]: unknown
  role?: string
  chatMode?: string
  toolCalls?: ToolCallLike[]
  proposals?: ProposalLike[]
  usageInfo?: UsageInfoLike | null
}

interface DocChatLike extends EvidenceDocChatLike {
  messages?: ChatMessageLike[]
}

interface NormalizedProposal extends ProposalLike {
  source: ProposalSource
  action: ProposalAction
}

interface UsageSummary {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  messagesWithUsage: number
}

export interface ProposalSummary {
  n: number
  pending: number
  accepted: number
  rejected: number
  resolved: number
  acceptAttempts: number
  failedAttempts: number
  rates: {
    resolvedAcceptance: number | null
    pending: number | null
    executionSuccess: number | null
  }
}

export interface DogfoodingData {
  agentTurns: number
  proposals: NormalizedProposal[]
  toolCalls: ToolCallLike[]
  usage: UsageSummary
}

function finiteNumber(value: unknown): number {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

function normalizeAction(value: unknown): ProposalAction {
  return value === 'createNote' || value === 'appendToNote' || value === 'editNote'
    ? value
    : 'other'
}

function normalizeSource(value: unknown): ProposalSource {
  return value === 'mcp' ? 'mcp' : value === 'chat' ? 'chat' : 'legacy'
}

function proposalKey(proposal: ProposalLike, fallback: string): string {
  return String(proposal.proposalId || proposal.toolCallId || fallback)
}

function proposalStatus(proposal: ProposalLike): string {
  return typeof proposal.proposalStatus === 'string' ? proposal.proposalStatus : 'pending'
}

function preferResolved(
  current: NormalizedProposal | undefined,
  candidate: NormalizedProposal,
): NormalizedProposal {
  if (!current) return candidate
  if (proposalStatus(current) === 'pending' && proposalStatus(candidate) !== 'pending') return candidate
  if (candidate.resolvedAt && !current.resolvedAt) return candidate
  return current
}

export function collectDogfoodingData(
  { docChats = [], mcpProposals = [] }: {
    docChats?: DocChatLike[]
    mcpProposals?: ProposalLike[]
  } = {},
): DogfoodingData {
  const proposalMap = new Map<string, NormalizedProposal>()
  const toolCalls: ToolCallLike[] = []
  const usage: UsageSummary = { promptTokens: 0, completionTokens: 0, totalTokens: 0, messagesWithUsage: 0 }
  let agentTurns = 0

  for (const [chatIndex, chat] of docChats.entries()) {
    for (const [messageIndex, message] of (chat?.messages || []).entries()) {
      if (message?.role !== 'assistant') continue
      if (message.chatMode === 'agentic' || Array.isArray(message.toolCalls)) agentTurns += 1
      for (const call of message.toolCalls || []) toolCalls.push(call)
      for (const [proposalIndex, proposal] of (message.proposals || []).entries()) {
        const normalized: NormalizedProposal = {
          ...proposal,
          source: normalizeSource(proposal.source || 'chat'),
          action: normalizeAction(proposal.action),
        }
        const key = proposalKey(normalized, `chat-${chatIndex}-${messageIndex}-${proposalIndex}`)
        proposalMap.set(key, preferResolved(proposalMap.get(key), normalized))
      }
      const messageUsage = message.usageInfo
      if (messageUsage) {
        usage.promptTokens += finiteNumber(messageUsage.prompt_tokens ?? messageUsage.promptTokens)
        usage.completionTokens += finiteNumber(messageUsage.completion_tokens ?? messageUsage.completionTokens)
        usage.totalTokens += finiteNumber(messageUsage.total_tokens ?? messageUsage.totalTokens)
        usage.messagesWithUsage += 1
      }
    }
  }

  for (const [index, proposal] of mcpProposals.entries()) {
    const normalized: NormalizedProposal = {
      ...proposal,
      source: 'mcp',
      action: normalizeAction(proposal.action || 'createNote'),
    }
    const key = proposalKey(normalized, `mcp-${index}`)
    proposalMap.set(key, preferResolved(proposalMap.get(key), normalized))
  }

  return { agentTurns, proposals: [...proposalMap.values()], toolCalls, usage }
}

function visibleRate(numerator: number, denominator: number): number | null {
  return denominator >= MIN_RATE_SAMPLE ? numerator / denominator : null
}

function getTraceTotalMs(trace: unknown): number {
  if (!trace || typeof trace !== 'object') return Number.NaN
  const timings = (trace as { timings?: unknown }).timings
  if (!timings || typeof timings !== 'object') return Number.NaN
  return Number((timings as { totalMs?: unknown }).totalMs)
}

export function summarizeProposals(proposals: readonly ProposalLike[] = []): ProposalSummary {
  const summary: ProposalSummary = {
    n: proposals.length,
    pending: 0,
    accepted: 0,
    rejected: 0,
    resolved: 0,
    acceptAttempts: 0,
    failedAttempts: 0,
    rates: {
      resolvedAcceptance: null,
      pending: null,
      executionSuccess: null,
    },
  }
  for (const proposal of proposals) {
    const status = proposalStatus(proposal)
    if (status === 'accepted') summary.accepted += 1
    else if (status === 'rejected') summary.rejected += 1
    else summary.pending += 1
    const attempts = Number.isFinite(Number(proposal.acceptAttempts))
      ? Number(proposal.acceptAttempts)
      : status === 'accepted' ? 1 : 0
    summary.acceptAttempts += Math.max(0, attempts)
  }
  summary.resolved = summary.accepted + summary.rejected
  summary.failedAttempts = Math.max(0, summary.acceptAttempts - summary.accepted)
  summary.rates.resolvedAcceptance = visibleRate(summary.accepted, summary.resolved)
  summary.rates.pending = visibleRate(summary.pending, summary.n)
  summary.rates.executionSuccess = visibleRate(summary.accepted, summary.acceptAttempts)
  return summary
}

function groupProposals(
  proposals: readonly ProposalLike[],
  field: 'action' | 'source',
): Record<string, ProposalSummary> {
  const groups: Record<string, ProposalLike[]> = {}
  for (const proposal of proposals) {
    const key = field === 'action' ? normalizeAction(proposal.action) : normalizeSource(proposal.source)
    if (!groups[key]) groups[key] = []
    groups[key].push(proposal)
  }
  return Object.fromEntries(Object.entries(groups).map(([key, items]) => [key, summarizeProposals(items)]))
}

export function percentile(values: readonly unknown[], percentileValue: number): number | null {
  const sorted = values.map(Number).filter(Number.isFinite).sort((a, b) => a - b)
  if (!sorted.length) return null
  const rank = Math.max(0, Math.ceil(percentileValue * sorted.length) - 1)
  return sorted[Math.min(rank, sorted.length - 1)]
}

function summarizeToolCalls(toolCalls: readonly ToolCallLike[]) {
  const counts = { searchNotes: 0, getContext: 0, keywordSearchNotes: 0, other: 0 }
  const retrievalLatencies: number[] = []
  for (const call of toolCalls) {
    const toolName = typeof call.toolName === 'string' ? call.toolName : ''
    const name: keyof typeof counts = Object.hasOwn(counts, toolName)
      ? toolName as keyof typeof counts
      : 'other'
    counts[name] += 1
    if (['searchNotes', 'getContext', 'keywordSearchNotes'].includes(toolName)) {
      const traceMs = getTraceTotalMs(call.trace)
      const elapsedMs = Number(call.endedAt) - Number(call.startedAt)
      if (Number.isFinite(traceMs) && traceMs >= 0) retrievalLatencies.push(traceMs)
      else if (Number.isFinite(elapsedMs) && elapsedMs >= 0) retrievalLatencies.push(elapsedMs)
    }
  }
  return {
    counts,
    retrievalLatencyMs: {
      n: retrievalLatencies.length,
      p50: percentile(retrievalLatencies, 0.5),
      p95: percentile(retrievalLatencies, 0.95),
    },
  }
}

export function buildAnonymousDogfoodingSnapshot({
  docChats = [],
  mcpProposals = [],
  noteCount = 0,
  windowDays = 30,
  now = new Date(),
}: {
  docChats?: DocChatLike[]
  mcpProposals?: ProposalLike[]
  noteCount?: unknown
  windowDays?: number
  now?: Date
} = {}) {
  const generatedAt = new Date(now).toISOString()
  const { agentTurns, proposals, toolCalls, usage } = collectDogfoodingData({ docChats, mcpProposals })
  const cutoffMs = new Date(now).getTime() - windowDays * 24 * 60 * 60 * 1000
  const windowProposals = proposals.filter((proposal) => {
    const proposedMs = Date.parse(String(proposal.proposedAt || ''))
    return Number.isFinite(proposedMs) && proposedMs >= cutoffMs
  })
  return {
    schemaVersion: 1,
    generatedAt,
    window: { days: windowDays, from: new Date(cutoffMs).toISOString() },
    inventory: { noteCount: Math.max(0, Number(noteCount) || 0) },
    activity: {
      agentTurns,
      ...summarizeToolCalls(toolCalls),
      usage,
      evidence: summarizeEvidenceMetrics({ docChats }),
    },
    proposals: {
      allTime: {
        overall: summarizeProposals(proposals),
        byAction: groupProposals(proposals, 'action'),
        bySource: groupProposals(proposals, 'source'),
      },
      window: {
        overall: summarizeProposals(windowProposals),
        byAction: groupProposals(windowProposals, 'action'),
        bySource: groupProposals(windowProposals, 'source'),
      },
    },
    privacy: {
      containsUserText: false,
      containsIdentifiers: false,
      rateSampleMinimum: MIN_RATE_SAMPLE,
    },
  }
}

export const RATE_SAMPLE_MINIMUM = MIN_RATE_SAMPLE
