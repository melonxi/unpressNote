const { createMcpHttpServer } = require('./server')

function createMcpController({
  configStore,
  retrievalService,
  proposalBridge,
  createServer = createMcpHttpServer,
  onStatusChange = () => {},
} = {}) {
  if (!configStore || !retrievalService || !proposalBridge) {
    throw new Error('createMcpController requires config, retrieval and proposal dependencies')
  }

  let server = null
  let lastError = null

  function getStatus() {
    const config = configStore.getPublicConfig()
    const runtime = server?.getStatus() || { running: false, host: '127.0.0.1', port: null }
    return {
      ...config,
      ...runtime,
      endpoint: runtime.running ? `http://127.0.0.1:${runtime.port}/mcp` : null,
      lastError,
    }
  }

  function emitStatus() {
    onStatusChange(getStatus())
  }

  async function stopRuntime() {
    if (!server) return
    const current = server
    server = null
    await current.stop()
  }

  async function startRuntime() {
    const config = configStore.getPublicConfig()
    if (!config.enabled) return getStatus()
    let nextServer = null
    try {
      const token = configStore.ensureToken()
      await stopRuntime()
      nextServer = createServer({
        port: config.port,
        token,
        retrievalService,
        proposalBridge,
      })
      await nextServer.start()
      server = nextServer
      lastError = null
    } catch (error) {
      await nextServer?.stop().catch(() => {})
      lastError = String(error?.message || error)
      throw error
    } finally {
      emitStatus()
    }
    return getStatus()
  }

  async function initialize() {
    if (!configStore.getPublicConfig().enabled) {
      emitStatus()
      return getStatus()
    }
    try {
      return await startRuntime()
    } catch (_) {
      return getStatus()
    }
  }

  async function enable({ port } = {}) {
    if (port != null) configStore.setPort(port)
    configStore.ensureToken()
    configStore.setEnabled(true)
    try {
      return await startRuntime()
    } catch (error) {
      configStore.setEnabled(false)
      emitStatus()
      throw error
    }
  }

  async function disable() {
    configStore.setEnabled(false)
    await stopRuntime()
    lastError = null
    emitStatus()
    return getStatus()
  }

  async function rotateToken() {
    const wasEnabled = configStore.getPublicConfig().enabled
    await stopRuntime()
    configStore.rotateToken()
    if (wasEnabled) return startRuntime()
    emitStatus()
    return getStatus()
  }

  function getClaudeCodeConfig() {
    const config = configStore.getPublicConfig()
    if (!server?.getStatus().running) throw new Error('Start MCP before copying client configuration')
    const token = configStore.getToken()
    return {
      mcpServers: {
        unpressnote: {
          type: 'http',
          url: `http://127.0.0.1:${config.port}/mcp`,
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    }
  }

  async function close() {
    proposalBridge.close()
    await stopRuntime()
  }

  return {
    close,
    disable,
    enable,
    getClaudeCodeConfig,
    getStatus,
    initialize,
    rotateToken,
  }
}

module.exports = { createMcpController }
