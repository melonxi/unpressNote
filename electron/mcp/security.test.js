const assert = require('node:assert/strict')
const test = require('node:test')

const { constantTimeTokenEqual, createMcpSecurityMiddleware } = require('./security')

function invokeMiddleware(overrides = {}) {
  const response = { statusCode: null, body: null, headers: {} }
  const req = {
    headers: {
      host: '127.0.0.1:19421',
      authorization: 'Bearer correct-token',
      ...overrides.headers,
    },
    socket: { remoteAddress: overrides.remoteAddress || '127.0.0.1' },
  }
  const res = {
    status(code) { response.statusCode = code; return this },
    set(name, value) { response.headers[name] = value; return this },
    json(body) { response.body = body; return this },
  }
  let nextCalled = false
  const middleware = createMcpSecurityMiddleware({
    token: 'correct-token',
    port: 19421,
    rateLimit: overrides.rateLimit ?? 120,
  })
  middleware(req, res, () => { nextCalled = true })
  return { nextCalled, response, middleware, req, res }
}

test('constant-time token comparison rejects missing and wrong tokens', () => {
  assert.equal(constantTimeTokenEqual('same', 'same'), true)
  assert.equal(constantTimeTokenEqual('wrong', 'same'), false)
  assert.equal(constantTimeTokenEqual('', ''), false)
})

test('rejects missing or wrong bearer tokens with 401', () => {
  const missing = invokeMiddleware({ headers: { authorization: undefined } })
  const wrong = invokeMiddleware({ headers: { authorization: 'Bearer wrong' } })
  assert.equal(missing.response.statusCode, 401)
  assert.equal(wrong.response.statusCode, 401)
  assert.equal(wrong.nextCalled, false)
})

test('rejects non-loopback, invalid Host, and unknown Origin', () => {
  assert.equal(invokeMiddleware({ remoteAddress: '192.168.1.5' }).response.statusCode, 403)
  assert.equal(invokeMiddleware({ headers: { host: 'evil.example' } }).response.statusCode, 403)
  assert.equal(invokeMiddleware({ headers: { origin: 'https://evil.example' } }).response.statusCode, 403)
})

test('allows authenticated loopback requests and enforces rate limits', () => {
  const allowed = invokeMiddleware()
  assert.equal(allowed.nextCalled, true)

  const limited = invokeMiddleware({ rateLimit: 1 })
  limited.middleware(limited.req, limited.res, () => {})
  assert.equal(limited.response.statusCode, 429)
})
