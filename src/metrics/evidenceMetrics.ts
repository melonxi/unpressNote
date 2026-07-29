/**
 * Aggregate only shape/count fields from persisted chat messages. Do not add
 * user text, titles, citations, note ids, paths, or tool arguments here.
 */

export interface EvidenceStateLike {
  status?: string
  assessmentTrace?: { judgeUsed?: boolean }
  completeness?: { required?: boolean; proven?: boolean }
}

export interface EvidenceToolCallLike {
  evidenceState?: unknown
}

export interface GuardOutcomeLike {
  action?: string
  [field: string]: unknown
}

export interface EvidenceChatMessageLike {
  role?: string
  chatMode?: string
  toolCalls?: EvidenceToolCallLike[]
  evidenceState?: unknown
  retrievalAttempts?: unknown[]
  guardOutcome?: unknown
}

export interface EvidenceDocChatLike {
  messages?: (EvidenceChatMessageLike | null | undefined)[]
}

export interface EvidenceMetricsSummary {
  turns: number
  byMode: { grounded: number; agent: number }
  evidenceStates: { sufficient: number; partial: number; no_evidence: number; unknown: number }
  retrievalAttempts: number
  judgeCalls: number
  completenessRequired: number
  completenessProven: number
  guardOutcomes: { pass: number; amend: number; safe_replace: number; other: number }
}

type KnownEvidenceStatus = 'sufficient' | 'partial' | 'no_evidence'

function isKnownEvidenceStatus(value: string | undefined): value is KnownEvidenceStatus {
  return value === 'sufficient' || value === 'partial' || value === 'no_evidence'
}

function asEvidenceState(value: unknown): EvidenceStateLike | null {
  return value && typeof value === 'object' ? value as EvidenceStateLike : null
}

function asGuardOutcome(value: unknown): GuardOutcomeLike | null {
  return value && typeof value === 'object' ? value as GuardOutcomeLike : null
}

export function summarizeEvidenceMetrics(
  { docChats = [] }: { docChats?: (EvidenceDocChatLike | null | undefined)[] } = {},
): EvidenceMetricsSummary {
  const summary: EvidenceMetricsSummary = {
    turns: 0,
    byMode: { grounded: 0, agent: 0 },
    evidenceStates: { sufficient: 0, partial: 0, no_evidence: 0, unknown: 0 },
    retrievalAttempts: 0,
    judgeCalls: 0,
    completenessRequired: 0,
    completenessProven: 0,
    guardOutcomes: { pass: 0, amend: 0, safe_replace: 0, other: 0 },
  }
  for (const chat of docChats) {
    for (const message of chat?.messages || []) {
      if (message?.role !== 'assistant') continue
      const isGrounded = message.chatMode === 'forced-rag'
      const isAgent = message.chatMode === 'agentic' || Array.isArray(message.toolCalls)
      if (!isGrounded && !isAgent) continue
      summary.turns += 1
      if (isGrounded) summary.byMode.grounded += 1
      if (isAgent) summary.byMode.agent += 1
      const states = [message.evidenceState, ...(message.toolCalls || []).map((call) => call?.evidenceState)]
        .map(asEvidenceState)
        .filter((state): state is EvidenceStateLike => state !== null)
      for (const state of states) {
        const status = isKnownEvidenceStatus(state.status) ? state.status : 'unknown'
        summary.evidenceStates[status] += 1
        summary.judgeCalls += state.assessmentTrace?.judgeUsed ? 1 : 0
        if (state.completeness?.required) summary.completenessRequired += 1
        if (state.completeness?.proven) summary.completenessProven += 1
      }
      summary.retrievalAttempts += Array.isArray(message.retrievalAttempts)
        ? message.retrievalAttempts.length
        : 0
      const action = asGuardOutcome(message.guardOutcome)?.action
      if (action === 'pass' || action === 'amend' || action === 'safe_replace') summary.guardOutcomes[action] += 1
      else if (message.guardOutcome) summary.guardOutcomes.other += 1
      // Tool results may include one logical attempt each; when the direct
      // Grounded path already persisted attempts, avoid double counting it.
      if (!Array.isArray(message.retrievalAttempts)) {
        summary.retrievalAttempts += (message.toolCalls || []).filter((call) => asEvidenceState(call?.evidenceState)).length
      }
    }
  }
  return summary
}

export function isAnonymousEvidenceMetric(value: unknown): boolean {
  const serialized = JSON.stringify(value)
  return !/(?:"content"|"title"|"query"|"noteId"|"path"|"citationIds")/.test(serialized)
}
