import { normalizeProposalArgs } from '../../aiGeneration/tools/proposeCreateNote'

interface ProposalBridge {
  enqueue(proposal: Record<string, unknown>): Promise<{ proposalId: string }>
}

export function createProposeCreateNoteHandler({ proposalBridge }: { proposalBridge?: ProposalBridge } = {}) {
  if (!proposalBridge || typeof proposalBridge.enqueue !== 'function') {
    throw new Error('createProposeCreateNoteHandler requires proposalBridge.enqueue')
  }
  return async (args: unknown) => {
    const proposal = normalizeProposalArgs(args)
    if (!proposal.title || !proposal.content) throw new Error('title and content are required')
    const queued = await proposalBridge.enqueue({ action: 'createNote', source: 'mcp', ...proposal })
    return {
      status: 'queued_for_review',
      proposalId: queued.proposalId,
      title: proposal.title,
      instruction: 'The note has not been created. It is waiting for explicit approval in UnpressNote.',
    }
  }
}
