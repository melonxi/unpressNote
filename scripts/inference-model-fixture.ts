// 把已下载的推理模型挂进截图/审计用的临时 userData。
//
// 为什么需要：capture-design-baseline 与 check-contrast 都刻意使用独立的
// --user-data-dir（绝不触碰真实用户数据），可副作用是那里没有模型，于是
// InferenceStatusBanner 判定 embed/rerank 未就绪，每一张基线图顶部都挂着一条
// 「本地推理模型未就绪（约 880MB）」的黄色横幅 —— 那是夹具造成的假警报，
// 真实运行时并不存在，却压掉了 44px 的版面、还进了对比度审计的取样。
//
// 为什么是硬链接而不是软链接：主进程在 whenReady 里会跑 purgeStaleRepos，
// 它用 fs.rm 递归删除不在 manifest 内的 repo 目录。若 models 是指向真实目录的
// 软链接，这个删除会**穿透到真货**上。硬链接只共享文件内容，删掉临时目录里的
// 链接不影响原文件，同时也不占额外磁盘（842MB 不会被复制一遍）。

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const REPO_ROOT = path.resolve(__dirname, '..')

function appSupportRoot(): string {
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support')
  }
  if (process.platform === 'win32') {
    return process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming')
  }
  return process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config')
}

/**
 * 可能存放着已下载模型的 userData 目录，按优先级排列。
 *
 * 为什么是两个而不是一个：app.getPath('userData') 的目录名取 app.getName()，
 * 而这个名字在两种运行形态下不同 ——
 *
 * - 打包安装版有完整的 app bundle，拿到 package.json 的 productName ?? name；
 * - `npm run electron:dev` 直接把 main.js 喂给 Electron 二进制，没有 app 目录可读，
 *   app.getName() 回落到内置默认值 "Electron"。
 *
 * 于是日常开发下的模型其实落在 Application Support/Electron 下。只认前者会让
 * 这份夹具在「只用过开发模式」的机器上永远找不到模型，静默退回带横幅的老样子。
 */
function modelSourceCandidates(): string[] {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
    productName?: string
    name: string
  }
  const root = appSupportRoot()

  return [pkg.productName ?? pkg.name, 'Electron']
    .map((appName) => path.join(root, appName, 'models', 'transformers'))
}

function linkTree(source: string, target: string): void {
  fs.mkdirSync(target, { recursive: true })
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name)
    const to = path.join(target, entry.name)
    if (entry.isDirectory()) {
      linkTree(from, to)
    } else if (entry.isFile()) {
      try {
        fs.linkSync(from, to)
      } catch {
        // 跨文件系统时硬链接不可用（临时目录与 home 不同卷），退回复制。
        fs.copyFileSync(from, to)
      }
    }
  }
}

/**
 * 把真实 userData 里的模型硬链接到目标 userData。
 *
 * 返回是否成功挂上。开发机没下载过模型时返回 false —— 此时脚本照常运行，
 * 只是截图里会带着那条「未就绪」横幅，调用方据此给一句提示即可。
 */
export function linkInferenceModels(targetUserDataDir: string): boolean {
  const source = modelSourceCandidates().find((candidate) => fs.existsSync(candidate))
  if (!source) return false

  linkTree(source, path.join(targetUserDataDir, 'models', 'transformers'))
  return true
}
