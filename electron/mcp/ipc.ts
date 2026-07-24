type RecordValue = Record<string, unknown>
interface IpcMainLike { handle(channel: string, handler: (event: { sender: unknown }, payload?: unknown) => unknown): void }
interface Controller { getStatus(): unknown; enable(payload: RecordValue): unknown; disable(): unknown; rotateToken(): unknown; getClaudeCodeConfig(): unknown }
interface ProposalBridge { acknowledge(proposalId: unknown, acknowledgement: { ok: boolean }): boolean }
interface WindowLike { webContents: unknown }

export function registerMcpIpc(ipcMain: IpcMainLike, { controller, proposalBridge, getWindow, markProposalInboxReady = () => {} }: { controller?: Controller; proposalBridge?: ProposalBridge; getWindow?: () => WindowLike | null; markProposalInboxReady?: () => void } = {}) {
  if (!ipcMain || !controller || !proposalBridge || typeof getWindow !== 'function') throw new Error('registerMcpIpc requires ipcMain and MCP dependencies')
  const requiredController = controller; const requiredProposalBridge = proposalBridge; const requiredGetWindow = getWindow
  const assertTrustedSender = (event: { sender: unknown }): void => { const window = requiredGetWindow(); if (!window || event.sender !== window.webContents) throw new Error('Untrusted MCP IPC sender') }
  const handle = (channel: string, handler: (payload: unknown) => unknown): void => { ipcMain.handle(channel, async (event, payload) => { assertTrustedSender(event); return handler(payload) }) }
  handle('mcp:getStatus', () => requiredController.getStatus())
  handle('mcp:enable', (payload) => requiredController.enable(payload && typeof payload === 'object' && !Array.isArray(payload) ? payload as RecordValue : {}))
  handle('mcp:disable', () => requiredController.disable())
  handle('mcp:rotateToken', () => requiredController.rotateToken())
  handle('mcp:getClaudeCodeConfig', () => requiredController.getClaudeCodeConfig())
  handle('mcp:proposalInboxReady', () => { markProposalInboxReady(); return { ready: true } })
  handle('mcp:ackProposal', (payload) => { const value = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload as RecordValue : {}; return { acknowledged: requiredProposalBridge.acknowledge(value.proposalId, { ok: value.ok === true }) } })
}
