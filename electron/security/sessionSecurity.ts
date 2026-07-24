type PermissionCallback = (allowed: boolean) => void

export interface SessionLike {
  setPermissionRequestHandler?: (handler: (webContents: unknown, permission: string, callback: PermissionCallback) => void) => void
  setPermissionCheckHandler?: (handler: (webContents: unknown, permission: string, requestingOrigin: string) => boolean) => void
}

export interface WebPreferencesLike extends Record<string, unknown> {
  preload?: unknown
  nodeIntegration?: boolean
  nodeIntegrationInSubFrames?: boolean
  contextIsolation?: boolean
  sandbox?: boolean
  webSecurity?: boolean
  allowRunningInsecureContent?: boolean
}

export interface WebContentsLike {
  setWindowOpenHandler?: (handler: () => { action: 'deny' }) => void
  on(event: 'will-navigate', listener: (event: { preventDefault(): void }) => void): void
  on(event: 'will-attach-webview', listener: (event: unknown, webPreferences: WebPreferencesLike) => void): void
}

export function installSessionSecurity(session: SessionLike | null | undefined): void {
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

export function hardenWebViewPreferences(webPreferences: WebPreferencesLike): void {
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

export function installWebContentsSecurity(
  webContents: WebContentsLike | null | undefined,
  { preventTopLevelNavigation = false }: { preventTopLevelNavigation?: boolean } = {},
): void {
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
