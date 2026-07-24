import path from 'node:path'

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
