const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const {
  hardenWebViewPreferences,
  installSessionSecurity,
  installWebContentsSecurity,
} = require('./sessionSecurity')

test('denies permission requests and checks by default', () => {
  let requestHandler = null
  let checkHandler = null
  const session = {
    setPermissionRequestHandler(handler) { requestHandler = handler },
    setPermissionCheckHandler(handler) { checkHandler = handler },
  }

  installSessionSecurity(session)

  let decision = null
  requestHandler({}, 'media', (allowed) => { decision = allowed })
  assert.equal(decision, false)
  assert.equal(checkHandler({}, 'notifications', 'https://example.com'), false)
})

test('requires an Electron session', () => {
  assert.throws(() => installSessionSecurity(null), /requires an Electron session/)
})

test('hardens webview preferences for untrusted remote pages', () => {
  const webPreferences = {
    preload: '/tmp/untrusted.js',
    nodeIntegration: true,
    nodeIntegrationInSubFrames: true,
    contextIsolation: false,
    sandbox: false,
    webSecurity: false,
    allowRunningInsecureContent: true,
  }

  hardenWebViewPreferences(webPreferences)

  assert.equal('preload' in webPreferences, false)
  assert.equal(webPreferences.nodeIntegration, false)
  assert.equal(webPreferences.nodeIntegrationInSubFrames, false)
  assert.equal(webPreferences.contextIsolation, true)
  assert.equal(webPreferences.sandbox, true)
  assert.equal(webPreferences.webSecurity, true)
  assert.equal(webPreferences.allowRunningInsecureContent, false)
})

test('blocks new windows and main-window navigation', () => {
  const listeners = new Map()
  let windowOpenHandler = null
  const webContents = {
    setWindowOpenHandler(handler) { windowOpenHandler = handler },
    on(eventName, handler) { listeners.set(eventName, handler) },
  }

  installWebContentsSecurity(webContents, { preventTopLevelNavigation: true })

  assert.deepEqual(windowOpenHandler({ url: 'https://example.com' }), { action: 'deny' })
  let prevented = false
  listeners.get('will-navigate')({ preventDefault() { prevented = true } })
  assert.equal(prevented, true)
})

test('main process source contains no global TLS or site-isolation bypass', () => {
  const mainSource = fs.readFileSync(path.join(__dirname, '..', 'main.ts'), 'utf8')
  assert.doesNotMatch(mainSource, /ignore-certificate-errors/)
  assert.doesNotMatch(mainSource, /disable-site-isolation-trials/)
})
