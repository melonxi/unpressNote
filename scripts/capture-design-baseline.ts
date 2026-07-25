// 视觉基线截图：启动真实 Electron 应用，用 CDP 逐个场景截图。
//
//   npm run baseline:capture              截到 docs/design-baseline/
//   npm run baseline:capture -- --out X   截到自定义目录（改造后用它出对比图）
//
// 刻意不引入 Playwright：项目已有 electron 依赖，CDP 走 Node 22 原生 WebSocket 即可，
// 且截的是完整主进程 + preload + IPC 的真实应用，而不是脱离 Electron 的页面。
//
// 注意：始终使用独立的 --user-data-dir，绝不触碰真实用户数据目录。

import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const REPO_ROOT = path.resolve(__dirname, '..')
const DEBUG_PORT = 9223
const USER_DATA_DIR = path.join(os.tmpdir(), 'aidoc-design-baseline')
/** store 初始化 + 首屏渲染稳定所需时间 */
const BOOT_SETTLE_MS = 7000
/** 基线视口。取设计目标尺寸，需容纳四栏全开（见布局设计 §3.2 的 1270px 下限）。 */
const VIEWPORT = { width: 1440, height: 900 }

interface Scene {
  name: string
  /** 进入场景要依次点击的图标类名；空数组表示初始界面 */
  clicks: string[]
  /** 截图前额外等待毫秒 */
  settleMs?: number
  /** 是否以深色主题截图 */
  dark?: boolean
}

const SCENES: Scene[] = [
  { name: '01-main',               clicks: [] },
  { name: '02-sidebar-management', clicks: ['i-icon-all-application'] },
  { name: '03-chat',               clicks: ['i-icon-brain'] },
  { name: '04-context',            clicks: ['i-icon-flashlamp'] },
  // 上下文栏与对话栏同屏 —— 改造前二者互斥，这是四栏布局要解决的头号问题。
  { name: '05-context-and-chat',   clicks: ['i-icon-flashlamp', 'i-icon-brain'] },
  // 内置浏览器默认加载 bing.com，页面内容随时间变化，因此本场景每次截图都会有差异。
  // 做 diff 评审时只看面板框架，不要把网页区域的变化当成回归。
  { name: '06-browser',            clicks: ['i-icon-browser'] },
  { name: '07-search',             clicks: ['i-icon-search'], settleMs: 600 },
  { name: '08-settings',           clicks: ['i-icon-setting'], settleMs: 900 },

  // 深色主题。设计系统的暗色只靠 <html>.dark 驱动，其余由 tokens.css 的
  // color-mix 公式自动重算，因此这里直接加 class 即可，无需走设置页。
  { name: '11-main-dark',          clicks: [], dark: true },
  { name: '12-context-and-chat-dark', clicks: ['i-icon-flashlamp', 'i-icon-brain'], dark: true },
  { name: '13-settings-dark',      clicks: ['i-icon-setting'], settleMs: 900, dark: true },
]

const APPLY_DARK = `document.documentElement.classList.add('dark'); document.documentElement.style.colorScheme = 'dark';`

function httpGet(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = ''
      res.on('data', (chunk) => { data += chunk })
      res.on('end', () => resolve(data))
    }).on('error', reject)
  })
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 删除临时 userData。
 *
 * 进程刚被 kill 时文件句柄可能尚未释放，直接 rmSync 会抛 ENOTEMPTY
 * （浏览器场景创建的 Partitions/webview 尤其容易命中），故重试几次。
 * 临时目录残留不影响正确性，重试耗尽后放行即可。
 */
async function removeUserDataDir(): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      fs.rmSync(USER_DATA_DIR, { recursive: true, force: true })
      return
    } catch {
      await delay(500)
    }
  }
}

async function waitForTarget(port: number, timeoutMs = 60000): Promise<string> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const targets = JSON.parse(await httpGet(`http://localhost:${port}/json`)) as {
        type: string
        webSocketDebuggerUrl: string
      }[]
      const page = targets.find((t) => t.type === 'page')
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl
    } catch {
      // 应用尚未监听端口，继续轮询
    }
    await delay(500)
  }
  throw new Error(`等待 Electron 调试端口 ${port} 超时`)
}

/** 端口未被占用才算干净——否则可能连到上一个场景的残留实例。 */
async function assertPortFree(port: number): Promise<void> {
  try {
    await httpGet(`http://localhost:${port}/json`)
  } catch {
    return
  }
  throw new Error(`端口 ${port} 已被占用，可能有残留的 Electron 实例；请先 pkill 后重试`)
}

class CdpSession {
  private nextId = 0
  private pending = new Map<number, (result: unknown) => void>()

  private constructor(private socket: WebSocket) {}

  static async connect(url: string): Promise<CdpSession> {
    const socket = new WebSocket(url)
    const session = new CdpSession(socket)
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as { id?: number; result?: unknown }
      if (message.id !== undefined) {
        session.pending.get(message.id)?.(message.result)
        session.pending.delete(message.id)
      }
    }
    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve()
      socket.onerror = () => reject(new Error('CDP 连接失败'))
    })
    return session
  }

  send<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = ++this.nextId
    return new Promise((resolve) => {
      this.pending.set(id, resolve as (result: unknown) => void)
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate(expression: string): Promise<void> {
    await this.send('Runtime.evaluate', { expression, awaitPromise: true })
  }

  async screenshot(): Promise<Buffer> {
    const result = await this.send<{ data: string }>('Page.captureScreenshot', { format: 'png' })
    return Buffer.from(result.data, 'base64')
  }

  close(): void {
    this.socket.close()
  }
}

function clickScript(iconClass: string): string {
  return `(() => {
    const icon = document.querySelector('.${iconClass}');
    const target = icon && (icon.closest('button') || icon.parentElement);
    if (target) target.click();
    return !!target;
  })()`
}

async function main(): Promise<void> {
  const outIndex = process.argv.indexOf('--out')
  const outDir = path.resolve(REPO_ROOT, outIndex !== -1 ? process.argv[outIndex + 1] : 'docs/design-baseline')

  const mainPath = path.join(REPO_ROOT, 'dist_electron/electron/main.js')
  if (!fs.existsSync(mainPath)) {
    console.error('未找到 dist_electron，请先运行 npm run build:electron')
    process.exit(1)
  }
  if (!fs.existsSync(path.join(REPO_ROOT, 'dist/index.html'))) {
    console.error('未找到 dist/index.html，请先运行 ELECTRON=true npx vite build')
    process.exit(1)
  }

  await removeUserDataDir()
  fs.mkdirSync(outDir, { recursive: true })

  // 每个场景重启一次应用。原因：Page.reload 会让 file:// + hash 路由的渲染进程
  // 白屏（实测截出的是空白页），而纯 DOM 复位又漏不掉散在各组件局部 ref 里的状态。
  // 重启最慢但唯一可靠。
  for (const [index, scene] of SCENES.entries()) {
    await removeUserDataDir()
    // 每个场景换一个端口。共用端口时，若上一个实例尚未完全退出，新实例会绑定失败，
    // 而 waitForTarget 会连回那个残留实例，导致所有场景在同一个窗口上累积状态。
    const port = DEBUG_PORT + index
    await assertPortFree(port)

    let child: ChildProcess | null = null
    let session: CdpSession | null = null

    try {
      child = spawn(
        path.join(REPO_ROOT, 'node_modules/.bin/electron'),
        [mainPath, `--remote-debugging-port=${port}`, `--user-data-dir=${USER_DATA_DIR}`],
        { cwd: REPO_ROOT, stdio: 'ignore' },
      )

      session = await CdpSession.connect(await waitForTarget(port))
      // 固定视口，让基线尺寸与主进程的默认窗口大小解耦——否则调整 BrowserWindow
      // 尺寸就会让新旧基线不可比。deviceScaleFactor 取 1，避免 Retina 下出 2x 图。
      await session.send('Emulation.setDeviceMetricsOverride', {
        width: VIEWPORT.width,
        height: VIEWPORT.height,
        deviceScaleFactor: 1,
        mobile: false,
      })
      await delay(BOOT_SETTLE_MS)

      if (scene.dark) {
        await session.evaluate(APPLY_DARK)
        await delay(400)
      }

      for (const iconClass of scene.clicks) {
        await session.evaluate(clickScript(iconClass))
        await delay(600)
      }
      await delay(scene.settleMs ?? 400)

      const png = await session.screenshot()
      if (png.length < 20 * 1024) {
        throw new Error(`${scene.name} 截图仅 ${png.length} 字节，疑似白屏，请检查应用启动状态`)
      }
      fs.writeFileSync(path.join(outDir, `${scene.name}.png`), png)
      console.log(`  ✓ ${scene.name}.png  (${Math.round(png.length / 1024)} KB)`)
    } finally {
      session?.close()
      if (child) {
        const running = child
        const exited = new Promise<void>((resolve) => running.once('exit', () => resolve()))
        running.kill('SIGKILL')
        await Promise.race([exited, delay(10000)])
      }
    }
  }

  await removeUserDataDir()
  console.log(`\n已截取 ${SCENES.length} 个场景到 ${path.relative(REPO_ROOT, outDir)}/`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
