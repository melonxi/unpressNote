const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const DEFAULT_MCP_PORT = 19421

function validatePort(value) {
  const port = Number(value)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('MCP port must be an integer between 1024 and 65535')
  }
  return port
}

function createMcpConfigStore({ filePath, safeStorage, fsImpl = fs, randomBytes = crypto.randomBytes } = {}) {
  if (!filePath) throw new Error('createMcpConfigStore requires filePath')

  function readRaw() {
    try {
      const parsed = JSON.parse(fsImpl.readFileSync(filePath, 'utf8'))
      return {
        enabled: parsed.enabled === true,
        port: validatePort(parsed.port ?? DEFAULT_MCP_PORT),
        encryptedToken: typeof parsed.encryptedToken === 'string' ? parsed.encryptedToken : null,
      }
    } catch (error) {
      if (error?.code === 'ENOENT') {
        return { enabled: false, port: DEFAULT_MCP_PORT, encryptedToken: null }
      }
      throw error
    }
  }

  function writeRaw(config) {
    fsImpl.mkdirSync(path.dirname(filePath), { recursive: true })
    const tempPath = `${filePath}.tmp`
    fsImpl.writeFileSync(tempPath, JSON.stringify(config, null, 2), { mode: 0o600 })
    fsImpl.renameSync(tempPath, filePath)
  }

  function requireEncryption() {
    if (!safeStorage || safeStorage.isEncryptionAvailable?.() !== true) {
      throw new Error('OS credential encryption is unavailable; MCP remains disabled')
    }
  }

  function encryptToken(token) {
    requireEncryption()
    return safeStorage.encryptString(token).toString('base64')
  }

  function decryptToken(encryptedToken) {
    requireEncryption()
    if (!encryptedToken) return null
    return safeStorage.decryptString(Buffer.from(encryptedToken, 'base64'))
  }

  function getPublicConfig() {
    const config = readRaw()
    return { enabled: config.enabled, port: config.port, hasToken: Boolean(config.encryptedToken) }
  }

  function getToken() {
    return decryptToken(readRaw().encryptedToken)
  }

  function rotateToken() {
    const config = readRaw()
    const token = randomBytes(32).toString('base64url')
    writeRaw({ ...config, encryptedToken: encryptToken(token) })
    return token
  }

  function ensureToken() {
    const current = getToken()
    return current || rotateToken()
  }

  function update(patch) {
    const config = readRaw()
    const next = {
      ...config,
      ...patch,
      port: validatePort(patch.port ?? config.port),
    }
    writeRaw(next)
    return { enabled: next.enabled, port: next.port, hasToken: Boolean(next.encryptedToken) }
  }

  return {
    ensureToken,
    getPublicConfig,
    getToken,
    rotateToken,
    setEnabled: (enabled) => update({ enabled: enabled === true }),
    setPort: (port) => update({ port }),
  }
}

module.exports = { createMcpConfigStore, DEFAULT_MCP_PORT, validatePort }
