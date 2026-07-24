import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import { executeNoteProposal } from '@/services/noteProposals/executeNoteProposal'
import { useNoteStore } from './noteStore'
import { createAgentProposalDatabase, createAgentProposalRepository } from './agentProposalRepository'

export const useAgentProposalStore = defineStore('agentProposal', () => {
  const noteStore = useNoteStore()
  const proposals = ref([])
  const initialized = ref(false)
  const database = createAgentProposalDatabase()
  const repository = createAgentProposalRepository(database)
  let unsubscribe = null

  const pendingProposals = computed(() => proposals.value.filter((item) => item.proposalStatus === 'pending'))
  const pendingCount = computed(() => pendingProposals.value.length)

  function upsert(proposal) {
    const index = proposals.value.findIndex((item) => item.proposalId === proposal.proposalId)
    if (index === -1) proposals.value.unshift(proposal)
    else proposals.value[index] = proposal
  }

  async function receiveProposal(payload) {
    try {
      const saved = await repository.putPending(payload)
      upsert(saved)
      const acknowledgement = await window.electronAPI.mcp.ackProposal(payload.proposalId, true)
      if (!acknowledgement?.acknowledged) {
        await repository.removePending(payload.proposalId)
        proposals.value = proposals.value.filter((item) => item.proposalId !== payload.proposalId)
      }
    } catch (error) {
      await window.electronAPI.mcp.ackProposal(payload?.proposalId, false).catch(() => {})
      throw error
    }
  }

  async function initialize() {
    if (initialized.value) return
    if (!unsubscribe) {
      unsubscribe = window.electronAPI.mcp.onProposal((payload) => {
        receiveProposal(payload).catch((error) => console.error('MCP proposal persistence failed:', error))
      })
    }
    await window.electronAPI.mcp.markProposalInboxReady()
    const stored = await repository.list()
    const currentById = new Map(proposals.value.map((item) => [item.proposalId, item]))
    proposals.value = stored
      .map((item) => currentById.get(item.proposalId) || item)
      .concat(proposals.value.filter((item) => !stored.some((saved) => saved.proposalId === item.proposalId)))
    initialized.value = true
  }

  async function accept(proposalId) {
    const proposal = proposals.value.find((item) => item.proposalId === proposalId)
    if (!proposal || proposal.proposalStatus !== 'pending') return proposal?.createdNoteId || null
    upsert(await repository.recordAttempt(proposalId))
    try {
      const createdNoteId = await executeNoteProposal({ proposal, noteStore })
      const resolved = await repository.resolve(proposalId, 'accepted', { createdNoteId })
      upsert(resolved)
      return createdNoteId
    } catch (error) {
      upsert(await repository.recordFailure(proposalId, 'execution_failed'))
      throw error
    }
  }

  async function reject(proposalId) {
    const resolved = await repository.resolve(proposalId, 'rejected')
    upsert(resolved)
    return resolved
  }

  return {
    accept,
    initialize,
    pendingCount,
    pendingProposals,
    proposals,
    receiveProposal,
    reject,
  }
})
