import path from 'node:path'
import fs from 'node:fs'

export interface ElectronAppLike {
  isPackaged: boolean
}

export function isCompiledElectronDirectory(currentDirectory: string): boolean {
  return path.basename(path.dirname(currentDirectory)) === 'dist_electron'
}

export function resolveAppRoot(currentDirectory: string = __dirname): string {
  return isCompiledElectronDirectory(currentDirectory)
    ? path.resolve(currentDirectory, '../..')
    : path.resolve(currentDirectory, '..')
}

export function resolveRendererHtmlPath(currentDirectory: string = __dirname): string {
  return path.join(resolveAppRoot(currentDirectory), 'dist', 'index.html')
}

export function resolvePreloadPath(currentDirectory: string = __dirname): string {
  return path.join(currentDirectory, 'preload.js')
}

export function resolveInferenceWorkerPath(currentDirectory: string = __dirname): string {
  return path.join(currentDirectory, 'inference', 'inferenceWorker.js')
}

export function resolveLanceDbLibraryPath(app: ElectronAppLike, currentDirectory: string = __dirname): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'lancedb')
    : path.join(resolveAppRoot(currentDirectory), 'node_modules', '@lancedb', 'lancedb', 'dist')
}

// 应用图标：开发态从项目根的 resources/ 取，打包态从 extraResources 复制后的
// process.resourcesPath 取。文件名按平台区分（macOS 用 .icns，Windows 用 .ico，
// Linux/通用兜底用 .png）。文件不存在时返回 undefined，交由调用方跳过，避免在
// 首次启动（图标尚未生成）或路径变动时报错。
export function resolveWindowIconPath(
  app: ElectronAppLike,
  currentDirectory: string = __dirname,
): string | undefined {
  const filename = process.platform === 'darwin'
    ? 'icon.icns'
    : process.platform === 'win32'
      ? 'icon.ico'
      : 'icon.png'
  const basePath = app.isPackaged
    ? process.resourcesPath
    : path.join(resolveAppRoot(currentDirectory), 'resources')
  const candidate = path.join(basePath, filename)
  return fs.existsSync(candidate) ? candidate : undefined
}

// macOS Dock 图标：dev 下直接跑的是 Electron.app，Dock 显示的是 Electron 默认图标，
// BrowserWindow.icon 对 Dock 无效。用 app.dock.setIcon() 覆盖。dock.setIcon 只接受
// PNG/nativeImage，不接受 .icns，所以这里固定取 icon.png（512×512）。
export function resolveDockIconPath(
  app: ElectronAppLike,
  currentDirectory: string = __dirname,
): string | undefined {
  const basePath = app.isPackaged
    ? process.resourcesPath
    : path.join(resolveAppRoot(currentDirectory), 'resources')
  const candidate = path.join(basePath, 'icon.png')
  return fs.existsSync(candidate) ? candidate : undefined
}
