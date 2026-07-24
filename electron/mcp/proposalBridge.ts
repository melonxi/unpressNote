import crypto from 'node:crypto'

export const DEFAULT_ACK_TIMEOUT_MS = 10_000
type RecordValue = Record<string, unknown>

interface ProposalWebContents {
  isDestroyed?(): boolean
  send(channel: string, payload: RecordValue): void
  once?(event: 'destroyed', listener: () => void): void
  removeListener?(event: 'destroyed', listener: () => void): void
}

interface ProposalWindow {
  isDestroyed?(): boolean
  webContents?: ProposalWebContents
}

interface PendingEntry {
  resolve(value: { proposalId: string; persisted: true }): void
  reject(error: Error): void
  timer: ReturnType<typeof setTimeout>
  cleanup(): void
}

export function createProposalBridge({
  getWindow,
  generateId = crypto.randomUUID,
  now = () => new Date(),
  ackTimeoutMs = DEFAULT_ACK_TIMEOUT_MS,
}: {
  getWindow?: () => ProposalWindow | null | undefined
  generateId?: () => string
  now?: () => Date
  ackTimeoutMs?: number
} = {}) {
  if (typeof getWindow !== 'function') throw new Error('createProposalBridge requires getWindow')
  const requiredGetWindow = getWindow
  const pending = new Map<string, PendingEntry>()
  const rejectPending = (proposalId: string, error: Error): boolean => {
    const entry = pending.get(proposalId)
    if (!entry) return false
    pending.delete(proposalId); clearTimeout(entry.timer); entry.cleanup(); entry.reject(error)
    return true
  }
  const resolvePending = (proposalId: string): boolean => {
    const entry = pending.get(proposalId)
    if (!entry) return false
    pending.delete(proposalId); clearTimeout(entry.timer); entry.cleanup(); entry.resolve({ proposalId, persisted: true })
    return true
  }
  const nextProposalId = (): string => {
    for (let attempt = 0; attempt < 5; attempt += 1) { const id = String(generateId()); if (id && !pending.has(id)) return id }
    throw new Error('could not allocate a unique proposalId')
  }
  async function enqueue(proposal: RecordValue): Promise<{ proposalId: string; persisted: true }> {
    const window = requiredGetWindow()
    if (!window || window.isDestroyed?.() || !window.webContents || window.webContents.isDestroyed?.()) throw new Error('UnpressNote window is not ready to receive proposals')
    const proposalId = nextProposalId()
    const payload = { ...proposal, proposalId, proposalStatus: 'pending', proposedAt: now().toISOString() }
    return new Promise((resolve, reject) => {
      const contents = window.webContents as ProposalWebContents
      const onDestroyed = () => rejectPending(proposalId, new Error('UnpressNote window closed before proposal persistence'))
      contents.once?.('destroyed', onDestroyed)
      const timer = setTimeout(() => rejectPending(proposalId, new Error('Timed out waiting for proposal persistence acknowledgement')), ackTimeoutMs)
      pending.set(proposalId, { resolve, reject, timer, cleanup: () => contents.removeListener?.('destroyed', onDestroyed) })
      contents.send('mcp:proposal', payload)
    })
  }
  return {
    acknowledge(proposalId: unknown, acknowledgement: RecordValue = {}): boolean {
      const id = String(proposalId || '')
      if (!pending.has(id)) return false
      return acknowledgement.ok === true ? resolvePending(id) : rejectPending(id, new Error('Renderer failed to persist the proposal'))
    },
    close(): void { for (const id of [...pending.keys()]) rejectPending(id, new Error('MCP proposal bridge closed')) },
    enqueue,
    getPendingCount: () => pending.size,
  }
}
