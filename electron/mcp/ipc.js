function registerMcpIpc(ipcMain, { controller, proposalBridge, getWindow, markProposalInboxReady = () => {} }) {
  if (!ipcMain || !controller || !proposalBridge || typeof getWindow !== 'function') {
    throw new Error('registerMcpIpc requires ipcMain and MCP dependencies')
  }

  const assertTrustedSender = (event) => {
    const window = getWindow()
    if (!window || event.sender !== window.webContents) throw new Error('Untrusted MCP IPC sender')
  }
  const handle = (channel, handler) => {
    ipcMain.handle(channel, async (event, payload) => {
      assertTrustedSender(event)
      return handler(payload)
    })
  }

  handle('mcp:getStatus', () => controller.getStatus())
  handle('mcp:enable', (payload) => controller.enable(payload || {}))
  handle('mcp:disable', () => controller.disable())
  handle('mcp:rotateToken', () => controller.rotateToken())
  handle('mcp:getClaudeCodeConfig', () => controller.getClaudeCodeConfig())
  handle('mcp:proposalInboxReady', () => {
    markProposalInboxReady()
    return { ready: true }
  })
  handle('mcp:ackProposal', (payload) => ({
    acknowledged: proposalBridge.acknowledge(payload?.proposalId, { ok: payload?.ok === true }),
  }))
}

module.exports = { registerMcpIpc }
