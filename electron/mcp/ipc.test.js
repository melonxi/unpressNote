const assert = require('node:assert/strict')
const test = require('node:test')

const { registerMcpIpc } = require('./ipc')

function fixture() {
  const handlers = new Map()
  const webContents = {}
  let ready = false
  const ipcMain = { handle(channel, handler) { handlers.set(channel, handler) } }
  registerMcpIpc(ipcMain, {
    controller: {
      getStatus: () => ({ running: false }),
      enable: async () => ({ running: true }),
      disable: async () => ({ running: false }),
      rotateToken: async () => ({ running: true }),
      getClaudeCodeConfig: () => ({ mcpServers: {} }),
    },
    proposalBridge: { acknowledge: () => true },
    getWindow: () => ({ webContents }),
    markProposalInboxReady: () => { ready = true },
  })
  return { handlers, ready: () => ready, webContents }
}

test('accepts MCP IPC only from the main renderer', async () => {
  const { handlers, webContents } = fixture()
  assert.deepEqual(await handlers.get('mcp:getStatus')({ sender: webContents }), { running: false })
  await assert.rejects(
    handlers.get('mcp:getStatus')({ sender: {} }),
    /Untrusted MCP IPC sender/,
  )
})

test('marks the proposal inbox ready only through trusted IPC', async () => {
  const { handlers, ready, webContents } = fixture()
  assert.equal(ready(), false)
  assert.deepEqual(await handlers.get('mcp:proposalInboxReady')({ sender: webContents }), { ready: true })
  assert.equal(ready(), true)
})
