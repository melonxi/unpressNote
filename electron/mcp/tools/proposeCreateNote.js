const { normalizeProposalArgs } = require('../../aiGeneration/tools/proposeCreateNote')

function createProposeCreateNoteHandler({ proposalBridge }) {
  if (!proposalBridge || typeof proposalBridge.enqueue !== 'function') {
    throw new Error('createProposeCreateNoteHandler requires proposalBridge.enqueue')
  }
  return async (args) => {
    const proposal = normalizeProposalArgs(args)
    if (!proposal.title || !proposal.content) throw new Error('title and content are required')
    const queued = await proposalBridge.enqueue({
      action: 'createNote',
      source: 'mcp',
      ...proposal,
    })
    return {
      status: 'queued_for_review',
      proposalId: queued.proposalId,
      title: proposal.title,
      instruction: 'The note has not been created. It is waiting for explicit approval in UnpressNote.',
    }
  }
}

module.exports = { createProposeCreateNoteHandler }
