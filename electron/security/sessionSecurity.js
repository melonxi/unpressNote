function installSessionSecurity(session) {
  if (!session || typeof session.setPermissionRequestHandler !== 'function') {
    throw new Error('installSessionSecurity requires an Electron session')
  }

  session.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false)
  })

  if (typeof session.setPermissionCheckHandler === 'function') {
    session.setPermissionCheckHandler(() => false)
  }
}

function hardenWebViewPreferences(webPreferences) {
  if (!webPreferences || typeof webPreferences !== 'object') {
    throw new Error('hardenWebViewPreferences requires webPreferences')
  }

  delete webPreferences.preload
  webPreferences.nodeIntegration = false
  webPreferences.nodeIntegrationInSubFrames = false
  webPreferences.contextIsolation = true
  webPreferences.sandbox = true
  webPreferences.webSecurity = true
  webPreferences.allowRunningInsecureContent = false
}

function installWebContentsSecurity(webContents, { preventTopLevelNavigation = false } = {}) {
  if (!webContents || typeof webContents.setWindowOpenHandler !== 'function') {
    throw new Error('installWebContentsSecurity requires Electron webContents')
  }

  webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  if (preventTopLevelNavigation) {
    webContents.on('will-navigate', (event) => event.preventDefault())
  }

  webContents.on('will-attach-webview', (_event, webPreferences) => {
    hardenWebViewPreferences(webPreferences)
  })
}

module.exports = {
  hardenWebViewPreferences,
  installSessionSecurity,
  installWebContentsSecurity,
}
