const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { createMcpConfigStore, DEFAULT_MCP_PORT } = require('./configStore')

function makeStore(overrides = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-mcp-config-'))
  const filePath = path.join(directory, 'mcp.json')
  const safeStorage = overrides.safeStorage || {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`encrypted:${value}`),
    decryptString: (value) => value.toString().replace(/^encrypted:/, ''),
  }
  return {
    directory,
    filePath,
    store: createMcpConfigStore({
      filePath,
      safeStorage,
      randomBytes: () => Buffer.alloc(32, 7),
    }),
  }
}

test('defaults to disabled on the fixed local port without a token', () => {
  const { directory, store } = makeStore()
  try {
    assert.deepEqual(store.getPublicConfig(), { enabled: false, port: DEFAULT_MCP_PORT, hasToken: false })
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('rotates and decrypts a 256-bit token without writing plaintext', () => {
  const { directory, filePath, store } = makeStore()
  try {
    const token = store.rotateToken()
    assert.equal(Buffer.from(token, 'base64url').length, 32)
    assert.equal(store.getToken(), token)
    assert.equal(fs.readFileSync(filePath, 'utf8').includes(token), false)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('fails closed when OS credential encryption is unavailable', () => {
  const { directory, store } = makeStore({
    safeStorage: { isEncryptionAvailable: () => false },
  })
  try {
    assert.throws(() => store.rotateToken(), /MCP remains disabled/)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('validates configured ports', () => {
  const { directory, store } = makeStore()
  try {
    assert.throws(() => store.setPort(80), /between 1024 and 65535/)
    assert.equal(store.setPort(21000).port, 21000)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
