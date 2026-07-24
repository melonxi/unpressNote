const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const {
  resolveAppRoot,
  resolveInferenceWorkerPath,
  resolveLanceDbLibraryPath,
  resolvePreloadPath,
  resolveRendererHtmlPath,
} = require('./runtimePaths')

test('runtime paths resolve source Electron files from the project root', () => {
  const electronDirectory = path.join('/workspace', 'aidoc', 'electron')

  assert.equal(resolveAppRoot(electronDirectory), path.join('/workspace', 'aidoc'))
  assert.equal(resolveRendererHtmlPath(electronDirectory), path.join('/workspace', 'aidoc', 'dist', 'index.html'))
  assert.equal(resolvePreloadPath(electronDirectory), path.join(electronDirectory, 'preload.js'))
  assert.equal(resolveInferenceWorkerPath(electronDirectory), path.join(electronDirectory, 'inference', 'inferenceWorker.js'))
})

test('runtime paths resolve compiled Electron files from the same project root', () => {
  const electronDirectory = path.join('/workspace', 'aidoc', 'dist_electron', 'electron')

  assert.equal(resolveAppRoot(electronDirectory), path.join('/workspace', 'aidoc'))
  assert.equal(resolveRendererHtmlPath(electronDirectory), path.join('/workspace', 'aidoc', 'dist', 'index.html'))
  assert.equal(resolvePreloadPath(electronDirectory), path.join(electronDirectory, 'preload.js'))
  assert.equal(resolveInferenceWorkerPath(electronDirectory), path.join(electronDirectory, 'inference', 'inferenceWorker.js'))
})

test('LanceDB uses the packaged resource path and source or compiled node_modules otherwise', () => {
  const originalResourcesPath = process.resourcesPath
  process.resourcesPath = '/app-resources'

  try {
    assert.equal(
      resolveLanceDbLibraryPath({ isPackaged: true }, '/workspace/aidoc/dist_electron/electron'),
      path.join('/app-resources', 'lancedb'),
    )
    assert.equal(
      resolveLanceDbLibraryPath({ isPackaged: false }, '/workspace/aidoc/electron'),
      path.join('/workspace/aidoc', 'node_modules', '@lancedb', 'lancedb', 'dist'),
    )
    assert.equal(
      resolveLanceDbLibraryPath({ isPackaged: false }, '/workspace/aidoc/dist_electron/electron'),
      path.join('/workspace/aidoc', 'node_modules', '@lancedb', 'lancedb', 'dist'),
    )
  } finally {
    process.resourcesPath = originalResourcesPath
  }
})
