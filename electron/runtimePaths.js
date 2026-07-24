const path = require('node:path')

function isCompiledElectronDirectory(currentDirectory) {
  return path.basename(path.dirname(currentDirectory)) === 'dist_electron'
}

function resolveAppRoot(currentDirectory = __dirname) {
  return isCompiledElectronDirectory(currentDirectory)
    ? path.resolve(currentDirectory, '../..')
    : path.resolve(currentDirectory, '..')
}

function resolveRendererHtmlPath(currentDirectory = __dirname) {
  return path.join(resolveAppRoot(currentDirectory), 'dist', 'index.html')
}

function resolvePreloadPath(currentDirectory = __dirname) {
  return path.join(currentDirectory, 'preload.js')
}

function resolveInferenceWorkerPath(currentDirectory = __dirname) {
  return path.join(currentDirectory, 'inference', 'inferenceWorker.js')
}

function resolveLanceDbLibraryPath(app, currentDirectory = __dirname) {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'lancedb')
    : path.join(resolveAppRoot(currentDirectory), 'node_modules', '@lancedb', 'lancedb', 'dist')
}

module.exports = {
  isCompiledElectronDirectory,
  resolveAppRoot,
  resolveRendererHtmlPath,
  resolvePreloadPath,
  resolveInferenceWorkerPath,
  resolveLanceDbLibraryPath,
}
