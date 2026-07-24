const assert = require('node:assert/strict')
const test = require('node:test')

const { createMcpController } = require('./controller')

function fixture({ enabled = false, failStart = false } = {}) {
  const config = { enabled, port: 19421, token: 'secret-token' }
  const calls = []
  const configStore = {
    getPublicConfig: () => ({ enabled: config.enabled, port: config.port, hasToken: Boolean(config.token) }),
    getToken: () => config.token,
    ensureToken: () => config.token,
    rotateToken: () => { config.token = 'rotated-token'; return config.token },
    setEnabled: (value) => { config.enabled = value },
    setPort: (value) => { config.port = value },
  }
  const createServer = ({ port, token }) => ({
    async start() {
      calls.push(['start', port, token])
      if (failStart) throw new Error('port in use')
    },
    async stop() { calls.push(['stop']) },
    getStatus: () => ({ running: true, host: '127.0.0.1', port }),
  })
  const proposalBridge = { close() { calls.push(['bridge-close']) } }
  return {
    calls,
    config,
    controller: createMcpController({
      configStore,
      retrievalService: {},
      proposalBridge,
      createServer,
    }),
  }
}

test('defaults disabled and starts only after explicit enable', async () => {
  const { calls, controller } = fixture()
  const initial = await controller.initialize()
  assert.equal(initial.running, false)
  const enabled = await controller.enable({ port: 21000 })
  assert.equal(enabled.running, true)
  assert.equal(enabled.endpoint, 'http://127.0.0.1:21000/mcp')
  assert.deepEqual(calls[0], ['start', 21000, 'secret-token'])
})

test('token rotation closes the old server and starts with the new token', async () => {
  const { calls, controller } = fixture({ enabled: true })
  await controller.initialize()
  await controller.rotateToken()
  assert.deepEqual(calls, [
    ['start', 19421, 'secret-token'],
    ['stop'],
    ['start', 19421, 'rotated-token'],
  ])
})

test('returns current Claude Code HTTP configuration only when enabled', async () => {
  const { controller } = fixture()
  assert.throws(() => controller.getClaudeCodeConfig(), /Start MCP/)
  await controller.enable()
  assert.deepEqual(controller.getClaudeCodeConfig(), {
    mcpServers: {
      unpressnote: {
        type: 'http',
        url: 'http://127.0.0.1:19421/mcp',
        headers: { Authorization: 'Bearer secret-token' },
      },
    },
  })
})

test('keeps an explicit start error in status', async () => {
  const { controller } = fixture({ failStart: true })
  await assert.rejects(controller.enable(), /port in use/)
  assert.equal(controller.getStatus().running, false)
  assert.equal(controller.getStatus().enabled, false)
  assert.equal(controller.getStatus().lastError, 'port in use')
})
