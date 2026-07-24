import Dexie, { type Table } from 'dexie'

import type { McpProposalPayload } from '../types/ipc'

export type ProposalStatus = 'pending' | 'accepted' | 'rejected'

export interface AgentProposalInput extends Omit<McpProposalPayload, 'proposalStatus'> {
  acceptAttempts?: number
  lastErrorCode?: string | null
}

export interface AgentProposalRecord extends AgentProposalInput {
  proposalStatus: ProposalStatus
  proposedAt: string
  acceptAttempts: number
  lastErrorCode: string | null
  createdNoteId?: string
  resolvedAt?: string
}

export interface AgentProposalDatabase extends Dexie {
  proposals: Table<AgentProposalRecord, string>
}

export function createAgentProposalDatabase(name = 'AgentProposalDB'): AgentProposalDatabase {
  const database = new Dexie(name) as AgentProposalDatabase
  database.version(1).stores({
    proposals: 'proposalId, proposalStatus, source, proposedAt, resolvedAt',
  })
  return database
}

export function createAgentProposalRepository(database: AgentProposalDatabase) {
  if (!database?.proposals) throw new Error('proposal database is required')
  return {
    async list(): Promise<AgentProposalRecord[]> {
      return database.proposals.orderBy('proposedAt').reverse().toArray()
    },
    async putPending(proposal: AgentProposalInput): Promise<AgentProposalRecord> {
      return database.transaction('rw', database.proposals, async () => {
        const existing = await database.proposals.get(proposal.proposalId)
        if (existing) return existing
        const pending: AgentProposalRecord = {
          ...proposal,
          proposalStatus: 'pending',
          proposedAt: proposal.proposedAt || new Date().toISOString(),
          acceptAttempts: Number(proposal.acceptAttempts || 0),
          lastErrorCode: proposal.lastErrorCode || null,
        }
        await database.proposals.add(pending)
        return pending
      })
    },
    async resolve(
      proposalId: string,
      proposalStatus: Exclude<ProposalStatus, 'pending'>,
      extra: Record<string, unknown> = {},
    ): Promise<AgentProposalRecord> {
      return database.transaction('rw', database.proposals, async () => {
        const current = await database.proposals.get(proposalId)
        if (!current) throw new Error('提案不存在')
        if (current.proposalStatus !== 'pending') return current
        const resolved: AgentProposalRecord = {
          ...current,
          ...extra,
          proposalStatus,
          resolvedAt: new Date().toISOString(),
        }
        await database.proposals.put(resolved)
        return resolved
      })
    },
    async removePending(proposalId: string): Promise<void> {
      const current = await database.proposals.get(proposalId)
      if (current?.proposalStatus === 'pending') await database.proposals.delete(proposalId)
    },
    async recordAttempt(proposalId: string): Promise<AgentProposalRecord | undefined> {
      return database.transaction('rw', database.proposals, async () => {
        const current = await database.proposals.get(proposalId)
        if (!current || current.proposalStatus !== 'pending') return current
        const updated: AgentProposalRecord = {
          ...current,
          acceptAttempts: Number(current.acceptAttempts || 0) + 1,
          lastErrorCode: null,
        }
        await database.proposals.put(updated)
        return updated
      })
    },
    async recordFailure(
      proposalId: string,
      lastErrorCode = 'execution_failed',
    ): Promise<AgentProposalRecord | undefined> {
      return database.transaction('rw', database.proposals, async () => {
        const current = await database.proposals.get(proposalId)
        if (!current || current.proposalStatus !== 'pending') return current
        const updated: AgentProposalRecord = { ...current, lastErrorCode }
        await database.proposals.put(updated)
        return updated
      })
    },
  }
}
