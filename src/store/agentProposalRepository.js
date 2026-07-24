import Dexie from 'dexie'

export function createAgentProposalDatabase(name = 'AgentProposalDB') {
  const database = new Dexie(name)
  database.version(1).stores({
    proposals: 'proposalId, proposalStatus, source, proposedAt, resolvedAt',
  })
  return database
}

export function createAgentProposalRepository(database) {
  if (!database?.proposals) throw new Error('proposal database is required')
  return {
    async list() {
      return database.proposals.orderBy('proposedAt').reverse().toArray()
    },
    async putPending(proposal) {
      return database.transaction('rw', database.proposals, async () => {
        const existing = await database.proposals.get(proposal.proposalId)
        if (existing) return existing
        const pending = {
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
    async resolve(proposalId, proposalStatus, extra = {}) {
      return database.transaction('rw', database.proposals, async () => {
        const current = await database.proposals.get(proposalId)
        if (!current) throw new Error('提案不存在')
        if (current.proposalStatus !== 'pending') return current
        const resolved = {
          ...current,
          ...extra,
          proposalStatus,
          resolvedAt: new Date().toISOString(),
        }
        await database.proposals.put(resolved)
        return resolved
      })
    },
    async removePending(proposalId) {
      const current = await database.proposals.get(proposalId)
      if (current?.proposalStatus === 'pending') await database.proposals.delete(proposalId)
    },
    async recordAttempt(proposalId) {
      return database.transaction('rw', database.proposals, async () => {
        const current = await database.proposals.get(proposalId)
        if (!current || current.proposalStatus !== 'pending') return current
        const updated = {
          ...current,
          acceptAttempts: Number(current.acceptAttempts || 0) + 1,
          lastErrorCode: null,
        }
        await database.proposals.put(updated)
        return updated
      })
    },
    async recordFailure(proposalId, lastErrorCode = 'execution_failed') {
      return database.transaction('rw', database.proposals, async () => {
        const current = await database.proposals.get(proposalId)
        if (!current || current.proposalStatus !== 'pending') return current
        const updated = { ...current, lastErrorCode }
        await database.proposals.put(updated)
        return updated
      })
    },
  }
}
