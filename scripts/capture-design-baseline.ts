// 视觉基线截图：启动真实 Electron 应用，用 CDP 逐个场景截图。
//
//   npm run baseline:capture              截到 docs/design-baseline/
//   npm run baseline:capture -- --out X   截到自定义目录（改造后用它出对比图）
//   npm run baseline:capture -- --scene 03-chat
//   npm run baseline:capture -- --scene 01-main,03-chat --out X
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
import { linkInferenceModels } from './inference-model-fixture'

const REPO_ROOT = path.resolve(__dirname, '..')
const DEBUG_PORT = 9223
const USER_DATA_DIR = path.join(os.tmpdir(), 'aidoc-design-baseline')

/**
 * Electron 可执行文件的真实路径。
 *
 * **不能 spawn `node_modules/.bin/electron`** —— 那是个 Node 包装脚本，它会把真正的
 * Electron 二进制 fork 成自己的子进程。于是 `child.kill()` 只杀掉了包装脚本，真正的
 * 主进程连同渲染/GPU 进程全部变成孤儿留在系统里。曾实测到 111 个残留 Electron 进程、
 * 合计约 7.8GB —— 每跑一次本脚本或 check-contrast 就积累一批。
 *
 * `path.txt` 是 electron 包自己用来定位二进制的文件（见其 index.js），跨平台正确。
 */
function resolveElectronBinary(): string {
  const distDir = path.join(REPO_ROOT, 'node_modules/electron/dist')
  const pathTxt = path.join(REPO_ROOT, 'node_modules/electron/path.txt')
  const executable = fs.readFileSync(pathTxt, 'utf8').trim()
  const binary = path.join(distDir, executable)
  if (!fs.existsSync(binary)) throw new Error(`未找到 Electron 可执行文件：${binary}`)
  return binary
}

const ELECTRON_BINARY = resolveElectronBinary()
/** store 初始化 + 首屏渲染稳定所需时间 */
const BOOT_SETTLE_MS = 7000
/**
 * 基线视口。1440 宽足以容纳 v0.2 布局全开（rail + 两栏 + 上下文抽屉，
 * 下限 1060px，见布局设计 §3.2），且与四栏时期的旧基线保持同尺寸可比。
 */
const VIEWPORT = { width: 1440, height: 900 }

interface Scene {
  name: string
  /** 进入场景要依次点击的图标类名；空数组表示初始界面 */
  clicks: string[]
  /** 可选的 hash 路由；用于不写入用户数据的确定性视觉 fixture。 */
  route?: string
  /** 截图前额外等待毫秒 */
  settleMs?: number
  /** 是否以深色主题截图 */
  dark?: boolean
}

/**
 * 场景表按 v0.2 布局重排。
 *
 * 与四栏时期的差别：会话与提案从「右栏面板」变成了 rail 上的模式，因此
 * 03/05 两个场景的入口从 MainAreaTabBar 的按钮改为 rail 图标。原
 * 05-context-and-chat（上下文栏 + 对话栏同屏）在 v0.2 下不存在 —— 会话是
 * 独占第三栏的模式，上下文抽屉只属于笔记模式，二者不可能同屏；该场景由
 * 提案模式取代。
 */
const SCENES: Scene[] = [
  { name: '01-main',               clicks: [] },
  { name: '02-sidebar-management', clicks: ['lucide-layout-grid'] },
  // 03/05 是 rail 的模式。图标类名来自 icon-park 的组件名（Message/Inbox）。
  { name: '03-chat',               clicks: ['lucide-message-circle'] },
  // 04 不是模式：上下文抽屉的开关已从 MainAreaTabBar 上提到窗口头 AppTitleBar，
  // 图标也随之从 Flashlamp 换成语义更准的 RightBar。06/07 同样改由窗口头触发，
  // 只是 Browser/Search 的类名恰好没变。
  { name: '04-context',            clicks: ['lucide-panel-right'] },
  { name: '05-proposals',          clicks: ['lucide-inbox'] },
  // 内置浏览器默认加载 bing.com，页面内容随时间变化，因此本场景每次截图都会有差异。
  // 做 diff 评审时只看面板框架，不要把网页区域的变化当成回归。
  { name: '06-browser',            clicks: ['lucide-globe'] },
  { name: '07-search',             clicks: ['lucide-search'], settleMs: 600 },
  // 设置入口现在只在 rail 底部（SidebarToolBar 里那个重复的已移除）。
  { name: '08-settings',           clicks: ['lucide-settings'], settleMs: 900 },
  { name: '09-agent-workspace',    clicks: [], route: '/eval/agent-workspace', settleMs: 700 },
  { name: '10-editor-workspace',   clicks: [], route: '/eval/editor-workspace', settleMs: 700 },

  // 深色主题。设计系统的暗色只靠 <html>.dark 驱动，其余由 tokens.css 的
  // color-mix 公式自动重算，因此这里直接加 class 即可，无需走设置页。
  { name: '11-main-dark',          clicks: [], dark: true },
  { name: '12-context-dark',       clicks: ['lucide-panel-right'], dark: true },
  { name: '13-settings-dark',      clicks: ['lucide-settings'], settleMs: 900, dark: true },
  { name: '14-agent-workspace-dark', clicks: [], route: '/eval/agent-workspace', settleMs: 700, dark: true },
  { name: '15-editor-workspace-dark', clicks: [], route: '/eval/editor-workspace', settleMs: 700, dark: true },
  { name: '16-search-workspace', clicks: [], route: '/eval/search-workspace', settleMs: 1200 },
  { name: '17-search-workspace-dark', clicks: [], route: '/eval/search-workspace', settleMs: 1200, dark: true },
  { name: '18-sidebar-info-workspace', clicks: [], route: '/eval/sidebar-info-workspace', settleMs: 900 },
  { name: '19-sidebar-info-workspace-dark', clicks: [], route: '/eval/sidebar-info-workspace', settleMs: 900, dark: true },
  { name: '20-feedback-layer', clicks: [], route: '/eval/feedback-layer', settleMs: 900 },
  { name: '21-feedback-layer-dark', clicks: [], route: '/eval/feedback-layer', settleMs: 900, dark: true },
  // 管理区的开合是 SideBar 的局部状态，只能靠点 rail 图标进入；
  // 第二次点击命中垃圾箱头部的全选框，用来拍「已选」态的工具栏。
  { name: '22-trash-workspace', clicks: ['lucide-layout-grid'], route: '/eval/management-workspace', settleMs: 700 },
  { name: '23-trash-workspace-selected', clicks: ['lucide-layout-grid', 'ui-checkbox__input'], route: '/eval/management-workspace', settleMs: 700 },
  { name: '24-trash-workspace-dark', clicks: ['lucide-layout-grid'], route: '/eval/management-workspace', settleMs: 700, dark: true },
  // 管理区默认停在垃圾箱，收藏夹要再点一次工具栏里的 FolderFocus 图标。
  { name: '25-favorites-workspace', clicks: ['lucide-layout-grid', 'lucide-folder-heart'], route: '/eval/management-workspace', settleMs: 700 },
  { name: '26-favorites-workspace-dark', clicks: ['lucide-layout-grid', 'lucide-folder-heart'], route: '/eval/management-workspace', settleMs: 700, dark: true },
  { name: '27-tags-workspace', clicks: ['lucide-layout-grid', 'lucide-tag'], route: '/eval/management-workspace', settleMs: 700 },
  { name: '28-tags-workspace-dark', clicks: ['lucide-layout-grid', 'lucide-tag'], route: '/eval/management-workspace', settleMs: 700, dark: true },
  // 活动区默认折叠（对齐 craft），这一场景点开折叠头拍展开态。
  { name: '29-agent-activity-expanded', clicks: ['activity-toggle__chevron'], route: '/eval/agent-workspace', settleMs: 700 },
]

const APPLY_DARK = `document.documentElement.classList.add('dark'); document.documentElement.style.colorScheme = 'dark';`
const APPLY_LIGHT = `document.documentElement.classList.remove('dark'); document.documentElement.style.colorScheme = 'light';`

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
  const sceneIndex = process.argv.indexOf('--scene')
  const requestedSceneNames = sceneIndex !== -1
    ? new Set(process.argv[sceneIndex + 1].split(',').map((name) => name.trim()).filter(Boolean))
    : null
  const selectedScenes = requestedSceneNames
    ? SCENES.filter((scene) => requestedSceneNames.has(scene.name))
    : SCENES

  if (requestedSceneNames && selectedScenes.length !== requestedSceneNames.size) {
    const known = new Set(SCENES.map((scene) => scene.name))
    const unknown = [...requestedSceneNames].filter((name) => !known.has(name))
    throw new Error(`未知截图场景：${unknown.join(', ')}；可用场景：${[...known].join(', ')}`)
  }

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

  // 探一次就够，只为给出提示；真正的挂载在每个场景重置目录之后进行。
  if (!linkInferenceModels(USER_DATA_DIR)) {
    console.warn('⚠ 未找到已下载的推理模型，基线图顶部会带一条「模型未就绪」横幅。')
  }

  // 每个场景重启一次应用。原因：Page.reload 会让 file:// + hash 路由的渲染进程
  // 白屏（实测截出的是空白页），而纯 DOM 复位又漏不掉散在各组件局部 ref 里的状态。
  // 重启最慢但唯一可靠。
  for (const [index, scene] of selectedScenes.entries()) {
    await removeUserDataDir()
    // 目录刚被清空，模型链接要跟着重建，否则只有第一个场景没有横幅。
    linkInferenceModels(USER_DATA_DIR)
    // 每个场景换一个端口。共用端口时，若上一个实例尚未完全退出，新实例会绑定失败，
    // 而 waitForTarget 会连回那个残留实例，导致所有场景在同一个窗口上累积状态。
    const port = DEBUG_PORT + index
    await assertPortFree(port)

    let child: ChildProcess | null = null
    let session: CdpSession | null = null

    try {
      child = spawn(
        ELECTRON_BINARY,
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

      if (scene.route) {
        await session.evaluate(`window.location.hash = ${JSON.stringify(`#${scene.route}`)}`)
        await delay(700)
      }

      // 基线不能继承执行机器的系统主题，否则“浅色”场景会在系统暗色时也截成暗色。
      await session.evaluate(scene.dark ? APPLY_DARK : APPLY_LIGHT)
      await delay(400)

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
        const exited = new Promise<'exited'>((resolve) => running.once('exit', () => resolve('exited')))
        running.kill('SIGKILL')
        // 超时不再静默放行：残留实例会占住调试端口并吃掉几百 MB，下一个场景会因
        // assertPortFree 失败，而用户只看到「端口被占用」这种没有指向性的报错。
        const outcome = await Promise.race([exited, delay(10000).then(() => 'timeout' as const)])
        if (outcome === 'timeout') {
          console.warn(`  ⚠ ${scene.name}: Electron (pid ${running.pid}) 未在 10s 内退出，可能残留进程`)
        }
      }
    }
  }

  await removeUserDataDir()
  console.log(`\n已截取 ${selectedScenes.length} 个场景到 ${path.relative(REPO_ROOT, outDir)}/`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
