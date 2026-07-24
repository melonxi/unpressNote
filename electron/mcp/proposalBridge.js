const crypto = require('node:crypto')

const DEFAULT_ACK_TIMEOUT_MS = 10_000

function createProposalBridge({
  getWindow,
  generateId = () => crypto.randomUUID(),
  now = () => new Date(),
  ackTimeoutMs = DEFAULT_ACK_TIMEOUT_MS,
} = {}) {
  if (typeof getWindow !== 'function') throw new Error('createProposalBridge requires getWindow')
  const pending = new Map()

  function rejectPending(proposalId, error) {
    const entry = pending.get(proposalId)
    if (!entry) return false
    pending.delete(proposalId)
    clearTimeout(entry.timer)
    entry.cleanup?.()
    entry.reject(error)
    return true
  }

  function resolvePending(proposalId, value) {
    const entry = pending.get(proposalId)
    if (!entry) return false
    pending.delete(proposalId)
    clearTimeout(entry.timer)
    entry.cleanup?.()
    entry.resolve(value)
    return true
  }

  function nextProposalId() {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const proposalId = String(generateId())
      if (proposalId && !pending.has(proposalId)) return proposalId
    }
    throw new Error('could not allocate a unique proposalId')
  }

  async function enqueue(proposal) {
    const window = getWindow()
    if (!window || window.isDestroyed?.() || !window.webContents || window.webContents.isDestroyed?.()) {
      throw new Error('UnpressNote window is not ready to receive proposals')
    }

    const proposalId = nextProposalId()
    const payload = {
      ...proposal,
      proposalId,
      proposalStatus: 'pending',
      proposedAt: now().toISOString(),
    }

    return new Promise((resolve, reject) => {
      const onDestroyed = () => rejectPending(proposalId, new Error('UnpressNote window closed before proposal persistence'))
      window.webContents.once?.('destroyed', onDestroyed)
      const timer = setTimeout(() => {
        rejectPending(proposalId, new Error('Timed out waiting for proposal persistence acknowledgement'))
      }, ackTimeoutMs)
      pending.set(proposalId, {
        resolve,
        reject,
        timer,
        cleanup: () => window.webContents.removeListener?.('destroyed', onDestroyed),
      })
      window.webContents.send('mcp:proposal', payload)
    })
  }

  function acknowledge(proposalId, acknowledgement = {}) {
    const normalizedId = String(proposalId || '')
    if (!pending.has(normalizedId)) return false
    if (acknowledgement.ok !== true) {
      return rejectPending(normalizedId, new Error('Renderer failed to persist the proposal'))
    }
    return resolvePending(normalizedId, { proposalId: normalizedId, persisted: true })
  }

  function close() {
    for (const proposalId of [...pending.keys()]) {
      rejectPending(proposalId, new Error('MCP proposal bridge closed'))
    }
  }

  return {
    acknowledge,
    close,
    enqueue,
    getPendingCount: () => pending.size,
  }
}

module.exports = { createProposalBridge, DEFAULT_ACK_TIMEOUT_MS }
