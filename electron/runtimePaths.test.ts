const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const {
  resolveAppRoot,
  resolveInferenceWorkerPath,
  resolveLanceDbLibraryPath,
  resolvePreloadPath,
  resolveRendererHtmlPath,
  resolveWindowIconPath,
  resolveDockIconPath,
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

test('window icon resolves from project resources in dev and process.resourcesPath when packaged', () => {
  const originalResourcesPath = process.resourcesPath
  const fs = require('node:fs')
  const os = require('node:os')
  // 用真实临时目录，使 fs.existsSync 校验生效
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-icon-'))
  const electronDir = path.join(projectRoot, 'electron')
  const compiledDir = path.join(projectRoot, 'dist_electron', 'electron')
  const resourcesDir = path.join(projectRoot, 'resources')
  fs.mkdirSync(electronDir, { recursive: true })
  fs.mkdirSync(compiledDir, { recursive: true })
  fs.mkdirSync(resourcesDir, { recursive: true })

  const expectedFilename = process.platform === 'darwin'
    ? 'icon.icns'
    : process.platform === 'win32'
      ? 'icon.ico'
      : 'icon.png'
  const packagedResources = path.join(os.tmpdir(), 'app-resources')
  fs.mkdirSync(packagedResources, { recursive: true })

  process.resourcesPath = packagedResources

  try {
    // 图标缺失时应返回 undefined
    assert.equal(resolveWindowIconPath({ isPackaged: false }, electronDir), undefined)

    // 写入图标文件后应解析到对应路径
    const devIcon = path.join(resourcesDir, expectedFilename)
    fs.writeFileSync(devIcon, '')
    const packagedIcon = path.join(packagedResources, expectedFilename)
    fs.writeFileSync(packagedIcon, '')

    assert.equal(
      resolveWindowIconPath({ isPackaged: false }, electronDir),
      devIcon,
    )
    assert.equal(
      resolveWindowIconPath({ isPackaged: false }, compiledDir),
      devIcon,
    )
    assert.equal(
      resolveWindowIconPath({ isPackaged: true }, compiledDir),
      packagedIcon,
    )
  } finally {
    process.resourcesPath = originalResourcesPath
    fs.rmSync(projectRoot, { recursive: true, force: true })
    fs.rmSync(packagedResources, { recursive: true, force: true })
  }
})

test('dock icon always resolves to icon.png when present, regardless of platform', () => {
  const originalResourcesPath = process.resourcesPath
  const fs = require('node:fs')
  const os = require('node:os')
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-dock-'))
  const electronDir = path.join(projectRoot, 'electron')
  const resourcesDir = path.join(projectRoot, 'resources')
  fs.mkdirSync(electronDir, { recursive: true })
  fs.mkdirSync(resourcesDir, { recursive: true })
  const packagedResources = path.join(os.tmpdir(), 'app-dock-resources')
  fs.mkdirSync(packagedResources, { recursive: true })
  process.resourcesPath = packagedResources

  try {
    assert.equal(resolveDockIconPath({ isPackaged: false }, electronDir), undefined)

    const devPng = path.join(resourcesDir, 'icon.png')
    fs.writeFileSync(devPng, '')
    const packagedPng = path.join(packagedResources, 'icon.png')
    fs.writeFileSync(packagedPng, '')

    assert.equal(resolveDockIconPath({ isPackaged: false }, electronDir), devPng)
    assert.equal(resolveDockIconPath({ isPackaged: true }, electronDir), packagedPng)
  } finally {
    process.resourcesPath = originalResourcesPath
    fs.rmSync(projectRoot, { recursive: true, force: true })
    fs.rmSync(packagedResources, { recursive: true, force: true })
  }
})
