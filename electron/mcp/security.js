const crypto = require('node:crypto')

const DEFAULT_BODY_LIMIT_BYTES = 64 * 1024
const DEFAULT_RATE_LIMIT = 120
const DEFAULT_RATE_WINDOW_MS = 60_000

function isLoopbackAddress(value) {
  const address = String(value || '').toLowerCase()
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function constantTimeTokenEqual(actual, expected) {
  const actualHash = crypto.createHash('sha256').update(String(actual || '')).digest()
  const expectedHash = crypto.createHash('sha256').update(String(expected || '')).digest()
  return crypto.timingSafeEqual(actualHash, expectedHash) && Boolean(actual) && Boolean(expected)
}

function bearerToken(headers = {}) {
  const value = String(headers.authorization || '')
  const match = /^Bearer\s+([^\s]+)$/i.exec(value)
  return match?.[1] || ''
}

function jsonRpcError(res, status, message) {
  if (status === 401) res.set?.('WWW-Authenticate', 'Bearer realm="UnpressNote MCP"')
  return res.status(status).json({
    jsonrpc: '2.0',
    error: { code: -32000, message },
    id: null,
  })
}

function createMcpSecurityMiddleware({
  token,
  port,
  now = () => Date.now(),
  bodyLimitBytes = DEFAULT_BODY_LIMIT_BYTES,
  rateLimit = DEFAULT_RATE_LIMIT,
  rateWindowMs = DEFAULT_RATE_WINDOW_MS,
} = {}) {
  if (!token) throw new Error('MCP security requires a bearer token')
  const normalizedPort = Number(port)
  const allowedHosts = new Set([`127.0.0.1:${normalizedPort}`, `localhost:${normalizedPort}`])
  const allowedOrigins = new Set([`http://127.0.0.1:${normalizedPort}`, `http://localhost:${normalizedPort}`])
  const buckets = new Map()

  return (req, res, next) => {
    const remoteAddress = req.socket?.remoteAddress || req.ip
    if (!isLoopbackAddress(remoteAddress)) return jsonRpcError(res, 403, 'Loopback access only')

    const host = String(req.headers?.host || '').toLowerCase()
    if (!allowedHosts.has(host)) return jsonRpcError(res, 403, 'Invalid Host header')

    const origin = req.headers?.origin
    if (origin && !allowedOrigins.has(String(origin).toLowerCase())) {
      return jsonRpcError(res, 403, 'Invalid Origin header')
    }

    const contentLength = Number(req.headers?.['content-length'] || 0)
    if (Number.isFinite(contentLength) && contentLength > bodyLimitBytes) {
      return jsonRpcError(res, 413, 'Request body too large')
    }

    if (!constantTimeTokenEqual(bearerToken(req.headers), token)) {
      return jsonRpcError(res, 401, 'Unauthorized')
    }

    const key = String(remoteAddress)
    const timestamp = now()
    const bucket = buckets.get(key)
    if (!bucket || timestamp - bucket.startedAt >= rateWindowMs) {
      buckets.set(key, { startedAt: timestamp, count: 1 })
    } else {
      bucket.count += 1
      if (bucket.count > rateLimit) return jsonRpcError(res, 429, 'Rate limit exceeded')
    }

    return next()
  }
}

module.exports = {
  bearerToken,
  constantTimeTokenEqual,
  createMcpSecurityMiddleware,
  isLoopbackAddress,
}
