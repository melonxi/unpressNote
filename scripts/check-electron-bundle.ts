// 打包产物自检：dist_electron 里所有相对 require/import 都必须能解析到实际文件。
// 迁移期主进程曾 require('../../scripts/rag-recall-probe-lib')，而 scripts/ 不参与 Electron 编译，
// 导致正式包启动即崩溃且无任何门禁能发现。此脚本在 build:electron 之后运行以堵住该类问题。

import fs from 'node:fs'
import path from 'node:path'

const REPO_ROOT = path.resolve(__dirname, '..')
const BUNDLE_DIR = path.join(REPO_ROOT, 'dist_electron')

// tsc 在 CommonJS 目标下会把这些写法降级成 require()，因此一并扫描。
const RELATIVE_SPECIFIER = /(?:require|import)\(\s*['"](\.[^'"]*)['"]\s*\)/g

// 形如 __importDefault(require("pkg")) 的默认导入。若 pkg 自带 __esModule 标记却没有 default 导出，
// interop 辅助函数会原样返回模块，`.default` 取到 undefined，直到运行时才炸（@lancedb/lancedb 即如此）。
const DEFAULT_IMPORT = /__importDefault\(require\(["']([^"']+)["']\)\)/g

function listJsFiles(directory: string, collected: string[] = []): string[] {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = path.join(directory, entry.name)
    if (entry.isDirectory()) listJsFiles(absolutePath, collected)
    else if (entry.name.endsWith('.js')) collected.push(absolutePath)
  }
  return collected
}

function resolves(fromFile: string, specifier: string): boolean {
  const target = path.resolve(path.dirname(fromFile), specifier)
  return fs.existsSync(target)
    || fs.existsSync(`${target}.js`)
    || fs.existsSync(`${target}.json`)
    || fs.existsSync(path.join(target, 'index.js'))
}

const interopCache = new Map<string, boolean>()

function lacksDefaultExport(specifier: string): boolean {
  const cached = interopCache.get(specifier)
  if (cached !== undefined) return cached

  let result = false
  try {
    const loaded = require(specifier) as Record<string, unknown>
    result = loaded?.__esModule === true && loaded.default === undefined
  } catch {
    // 依赖 Electron 原生绑定等无法在 Node 里直接加载的包，交给运行时冒烟覆盖。
    result = false
  }
  interopCache.set(specifier, result)
  return result
}

function main(): void {
  if (!fs.existsSync(BUNDLE_DIR)) {
    console.error('未找到 dist_electron，请先运行 npm run build:electron')
    process.exit(1)
  }

  const files = listJsFiles(BUNDLE_DIR)
  const broken: string[] = []
  const badInterop: string[] = []

  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8')
    const relativeFile = path.relative(REPO_ROOT, file)

    for (const match of source.matchAll(RELATIVE_SPECIFIER)) {
      if (!resolves(file, match[1])) broken.push(`${relativeFile} -> ${match[1]}`)
    }

    for (const match of source.matchAll(DEFAULT_IMPORT)) {
      const specifier = match[1]
      if (specifier.startsWith('.') || specifier.startsWith('node:')) continue
      if (!lacksDefaultExport(specifier)) continue
      badInterop.push(`${relativeFile} -> ${specifier}`)
    }
  }

  if (broken.length) {
    console.error(`dist_electron 存在 ${broken.length} 处无法解析的相对依赖：`)
    for (const item of broken) console.error(`  - ${item}`)
    console.error('通常意味着主进程引用了未参与 Electron 编译的目录（如 scripts/），请把共享代码移进 electron/ 或 src/rag/。')
  }

  if (badInterop.length) {
    console.error(`dist_electron 存在 ${badInterop.length} 处会取到 undefined 的默认导入：`)
    for (const item of badInterop) console.error(`  - ${item}`)
    console.error('这些包标记了 __esModule 但没有 default 导出，请把 `import x from` 改成 `import * as x from`。')
  }

  if (broken.length || badInterop.length) process.exit(1)

  console.log(`打包产物自检通过：${files.length} 个 JS 文件的相对依赖与默认导入均可解析。`)
}

main()
