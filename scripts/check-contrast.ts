// 对比度审计：在真实运行的应用里逐个量文字与其背景的对比度，按 WCAG AA 判定。
//
//   npm run lint:contrast
//
// 设计系统 §7 把「明暗两套下均符合 WCAG AA」列为验收标准，但此前从未验证过。
// 静态检查做不了这件事——有效背景色要沿祖先链回溯，只有跑起来才知道。
//
// 颜色换算借道 canvas：getComputedStyle 会原样返回 oklch()，而 canvas 的
// fillStyle 会把任意合法颜色规范化成 rgb/rgba 字符串，正好当作转换器用。

import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { linkInferenceModels } from './inference-model-fixture'

const REPO_ROOT = path.resolve(__dirname, '..')
const DEBUG_PORT = 9350
const USER_DATA_DIR = path.join(os.tmpdir(), 'aidoc-contrast-audit')

/**
 * Electron 可执行文件的真实路径。
 *
 * **不能 spawn `node_modules/.bin/electron`** —— 那是个 Node 包装脚本，它把真正的
 * Electron 二进制 fork 成自己的子进程，于是 `child.kill()` 只杀掉包装脚本，主进程
 * 连同渲染/GPU 进程全部变成孤儿。曾实测到 111 个残留进程、合计约 7.8GB。
 * `path.txt` 是 electron 包自己定位二进制用的文件，跨平台正确。
 */
function resolveElectronBinary(): string {
  const executable = fs.readFileSync(path.join(REPO_ROOT, 'node_modules/electron/path.txt'), 'utf8').trim()
  const binary = path.join(REPO_ROOT, 'node_modules/electron/dist', executable)
  if (!fs.existsSync(binary)) throw new Error(`未找到 Electron 可执行文件：${binary}`)
  return binary
}

const ELECTRON_BINARY = resolveElectronBinary()
const BOOT_SETTLE_MS = 7000
const VIEWPORT = { width: 1440, height: 900 }

/** 每个场景：进入前要点的图标类名 + 是否深色 */
interface Scene { name: string; clicks: string[]; route?: string; dark?: boolean }

/**
 * 场景表按 v0.2 布局重排（窄导航条 + 模式 + 两栏）。
 *
 * 旧表里的「上下文+对话」在 v0.2 下不存在：会话是独占第三栏的模式，上下文
 * 抽屉只属于笔记模式，二者不可能同屏。拆成「笔记+抽屉」与「会话」两个场景，
 * 并新增「提案」—— 提案模式的两个面板是 v0.2 新建组件，此前完全没有被审计过。
 */
const SCENES: Scene[] = [
  { name: '主界面（浅）', clicks: [] },
  { name: '笔记+抽屉（浅）', clicks: ['lucide-panel-right'] },
  { name: '会话（浅）', clicks: ['lucide-message-circle'] },
  { name: '提案（浅）', clicks: ['lucide-inbox'] },
  { name: '设置（浅）', clicks: ['lucide-settings'] },
  { name: '长文编辑器（浅）', clicks: [], route: '/eval/editor-workspace' },
  { name: '全局搜索（浅）', clicks: [], route: '/eval/search-workspace' },
  { name: '笔记列表+信息栏（浅）', clicks: [], route: '/eval/sidebar-info-workspace' },
  { name: '统一反馈层（浅）', clicks: [], route: '/eval/feedback-layer' },
  { name: '垃圾箱（浅）', clicks: ['lucide-layout-grid'], route: '/eval/management-workspace' },
  { name: '收藏夹（浅）', clicks: ['lucide-layout-grid', 'lucide-folder-heart'], route: '/eval/management-workspace' },
  { name: '标签管理（浅）', clicks: ['lucide-layout-grid', 'lucide-tag'], route: '/eval/management-workspace' },
  { name: 'Agent 活动区展开（浅）', clicks: ['activity-toggle__chevron'], route: '/eval/agent-workspace' },
  { name: '主界面（深）', clicks: [], dark: true },
  { name: '笔记+抽屉（深）', clicks: ['lucide-panel-right'], dark: true },
  { name: '会话（深）', clicks: ['lucide-message-circle'], dark: true },
  { name: '提案（深）', clicks: ['lucide-inbox'], dark: true },
  { name: '设置（深）', clicks: ['lucide-settings'], dark: true },
  { name: '长文编辑器（深）', clicks: [], route: '/eval/editor-workspace', dark: true },
  { name: '全局搜索（深）', clicks: [], route: '/eval/search-workspace', dark: true },
  { name: '笔记列表+信息栏（深）', clicks: [], route: '/eval/sidebar-info-workspace', dark: true },
  { name: '统一反馈层（深）', clicks: [], route: '/eval/feedback-layer', dark: true },
  { name: '垃圾箱（深）', clicks: ['lucide-layout-grid'], route: '/eval/management-workspace', dark: true },
  { name: '收藏夹（深）', clicks: ['lucide-layout-grid', 'lucide-folder-heart'], route: '/eval/management-workspace', dark: true },
  { name: '标签管理（深）', clicks: ['lucide-layout-grid', 'lucide-tag'], route: '/eval/management-workspace', dark: true },
  { name: 'Agent 活动区展开（深）', clicks: ['activity-toggle__chevron'], route: '/eval/agent-workspace', dark: true },
]

interface Finding {
  ratio: number
  required: number
  text: string
  selector: string
  color: string
  background: string
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function httpGet(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = ''
      res.on('data', (chunk) => { data += chunk })
      res.on('end', () => resolve(data))
    }).on('error', reject)
  })
}

async function waitForTarget(port: number, timeoutMs = 60000): Promise<string> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const targets = JSON.parse(await httpGet(`http://localhost:${port}/json`)) as {
        type: string; webSocketDebuggerUrl: string
      }[]
      const page = targets.find((t) => t.type === 'page')
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl
    } catch { /* 尚未监听，继续轮询 */ }
    await delay(500)
  }
  throw new Error(`等待调试端口 ${port} 超时`)
}

async function removeUserDataDir(): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try { fs.rmSync(USER_DATA_DIR, { recursive: true, force: true }); return } catch { await delay(500) }
  }
}

/**
 * 在页面上下文里执行的审计脚本。
 *
 * 颜色换算不能用 canvas 的 fillStyle 规范化 —— 实测它对 oklch() 原样返回，
 * 不做转换（首版脚本因此把 oklch 的三个分量误当成 rgb 分量，算出的对比度全是 1.00）。
 * 改为「实际绘制一个像素再读回」：无论输入什么颜色格式，读回的必定是 sRGB。
 * 半透明也顺势解决 —— 先铺底色再叠上去，读回的就是合成结果，正是对比度需要的。
 */
const AUDIT_SCRIPT = `(() => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const compositeOn = (color, base) => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = 'rgb(' + base.join(',') + ')';
    ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]];
  };

  const WHITE = [255, 255, 255];
  const BLACK = [0, 0, 0];
  // 在白底与黑底上合成结果一致，即该色不透明
  const isOpaque = (color) => {
    const a = compositeOn(color, WHITE);
    const b = compositeOn(color, BLACK);
    return a.every((v, i) => Math.abs(v - b[i]) <= 1);
  };

  const luminance = ([r, g, b]) => {
    const ch = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
  };

  const contrast = (a, b) => {
    const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (l1 + 0.05) / (l2 + 0.05);
  };

  const isTransparent = (color) => {
    const onWhite = compositeOn(color, WHITE);
    const onBlack = compositeOn(color, BLACK);
    return onWhite.every((v, i) => v === WHITE[i]) && onBlack.every((v, i) => v === BLACK[i]);
  };

  /**
   * 预收集脱离文档流的背景层。
   *
   * elementsFromPoint 拿不到 pointer-events:none 的元素，而 EP 分段控件的选中块
   * 正是这种——不预收集就会把紫色选中底漏掉，误报成「浅字压浅底 1.12:1」。
   * 因此改为按几何覆盖判断，不依赖命中测试。
   */
  const overlayLayers = [...document.querySelectorAll('*')].filter((el) => {
    const st = getComputedStyle(el);
    if (!['absolute', 'fixed', 'sticky'].includes(st.position)) return false;
    if (st.visibility === 'hidden' || st.display === 'none') return false;
    return !isTransparent(st.backgroundColor);
  }).map((el) => ({ el, rect: el.getBoundingClientRect(), bg: getComputedStyle(el).backgroundColor }));

  const viewportArea = innerWidth * innerHeight;

  /**
   * 几何上覆盖目标元素中心点的脱流层。
   *
   * 不按 DOM 序过滤：EP 分段控件的选中块在 DOM 中排在文字之前（它本就是背景层），
   * 若只取「位于目标之后」的元素会把它整个漏掉。既然是背景，就在文字之下，
   * 位置无关。真正压在文字上方的大面积遮罩由 isBehindModal 单独识别。
   */
  const layersFor = (el, cx, cy) => overlayLayers.filter((layer) => {
    if (layer.el === el || layer.el.contains(el) || el.contains(layer.el)) return false;
    const r = layer.rect;
    return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
  });

  const effectiveBackground = (el, cx, cy) => {
    const layers = [];
    for (const layer of layersFor(el, cx, cy).reverse()) {
      layers.push(layer.bg);
      if (isOpaque(layer.bg)) break;
    }
    let node = el;
    while (node && !(layers.length > 0 && isOpaque(layers[layers.length - 1]))) {
      const bg = getComputedStyle(node).backgroundColor;
      if (!isTransparent(bg)) {
        layers.push(bg);
        if (isOpaque(bg)) break;
      }
      node = node.parentElement;
    }
    let composed = WHITE;
    for (let i = layers.length - 1; i >= 0; i -= 1) composed = compositeOn(layers[i], composed);
    return composed;
  };

  /** 是否被模态遮罩盖住 —— 盖住的内容用户本就看不见，不参与审计。 */
  const isBehindModal = (el, cx, cy) => layersFor(el, cx, cy).some((layer) => {
    const area = layer.rect.width * layer.rect.height;
    return area > viewportArea * 0.6 && !isTransparent(layer.bg);
  });

  const describe = (el) => {
    const cls = (el.className || '').toString().trim().split(/\\s+/).filter(Boolean).slice(0, 2).join('.');
    return el.tagName.toLowerCase() + (cls ? '.' + cls : '');
  };

  const findings = [];
  const seen = new Set();
  document.querySelectorAll('*').forEach((el) => {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim())
      .map((n) => n.textContent.trim()).join(' ');
    if (!own) return;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.15) return;
    // WCAG 对禁用控件不作对比度要求
    if (el.closest('[disabled], .is-disabled, [aria-disabled="true"]')) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    if (isBehindModal(el, cx, cy)) return;

    const bg = effectiveBackground(el, cx, cy);
    const fg = compositeOn(style.color, bg);   // 文字半透明时直接与背景合成

    const size = parseFloat(style.fontSize);
    const weight = Number(style.fontWeight) || 400;
    const isLarge = size >= 24 || (size >= 18.66 && weight >= 700);
    const required = isLarge ? 3 : 4.5;
    const ratio = contrast(fg, bg);

    if (ratio < required) {
      const key = describe(el) + '|' + own.slice(0, 20);
      if (seen.has(key)) return;
      seen.add(key);
      findings.push({
        ratio: Math.round(ratio * 100) / 100,
        required,
        text: own.slice(0, 28),
        selector: describe(el),
        color: 'rgb(' + fg.join(',') + ')',
        background: 'rgb(' + bg.join(',') + ')',
      });
    }
  });
  return JSON.stringify(findings.sort((a, b) => a.ratio - b.ratio));
})()`

class Cdp {
  private nextId = 0
  private pending = new Map<number, (r: unknown) => void>()
  private constructor(private socket: WebSocket) {}

  static async connect(url: string): Promise<Cdp> {
    const socket = new WebSocket(url)
    const session = new Cdp(socket)
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as { id?: number; result?: unknown }
      if (message.id !== undefined) { session.pending.get(message.id)?.(message.result); session.pending.delete(message.id) }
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
      this.pending.set(id, resolve as (r: unknown) => void)
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate<T = unknown>(expression: string): Promise<T> {
    const result = await this.send<{ result: { value: T } }>('Runtime.evaluate', { expression, returnByValue: true })
    return result.result.value
  }

  close(): void { this.socket.close() }
}

function clickScript(iconClass: string): string {
  return `(() => { const i = document.querySelector('.${iconClass}'); const b = i && (i.closest('button') || i.parentElement); if (b) b.click(); })()`
}

async function main(): Promise<void> {
  const strict = process.argv.includes('--strict')
  const mainPath = path.join(REPO_ROOT, 'dist_electron/electron/main.js')
  if (!fs.existsSync(mainPath) || !fs.existsSync(path.join(REPO_ROOT, 'dist/index.html'))) {
    console.error('缺少构建产物，请先运行 npm run build:electron 与 ELECTRON=true npx vite build')
    process.exit(1)
  }

  // 没有模型时那条「未就绪」横幅会顶掉版面、还会被当成待审文字取样进来。
  if (!linkInferenceModels(USER_DATA_DIR)) {
    console.warn('⚠ 未找到已下载的推理模型，审计样本里会多出一条「模型未就绪」横幅。')
  }

  let total = 0
  for (const [index, scene] of SCENES.entries()) {
    await removeUserDataDir()
    // 目录刚被清空，模型链接要跟着重建。
    linkInferenceModels(USER_DATA_DIR)
    const port = DEBUG_PORT + index
    let child: ChildProcess | null = null
    let session: Cdp | null = null
    try {
      child = spawn(ELECTRON_BINARY,
        [mainPath, `--remote-debugging-port=${port}`, `--user-data-dir=${USER_DATA_DIR}`],
        { cwd: REPO_ROOT, stdio: 'ignore' })
      session = await Cdp.connect(await waitForTarget(port))
      await session.send('Emulation.setDeviceMetricsOverride', { ...VIEWPORT, deviceScaleFactor: 1, mobile: false })
      await delay(BOOT_SETTLE_MS)
      if (scene.route) {
        await session.evaluate(`window.location.hash = ${JSON.stringify(`#${scene.route}`)}`)
        await delay(700)
      }
      if (scene.dark) {
        await session.evaluate(`document.documentElement.classList.add('dark'); document.documentElement.style.colorScheme = 'dark'`)
        await delay(400)
      } else {
        await session.evaluate(`document.documentElement.classList.remove('dark'); document.documentElement.style.colorScheme = 'light'`)
      }
      for (const icon of scene.clicks) { await session.evaluate(clickScript(icon)); await delay(600) }
      await delay(500)

      const findings = JSON.parse(await session.evaluate<string>(AUDIT_SCRIPT)) as Finding[]
      total += findings.length
      console.log(`\n### ${scene.name}  —— ${findings.length === 0 ? '全部达标' : `${findings.length} 处未达标`}`)
      for (const f of findings.slice(0, 12)) {
        console.log(`  ${f.ratio.toFixed(2).padStart(5)} : 1  (需 ${f.required})  ${f.selector.padEnd(28)} ${JSON.stringify(f.text)}`)
        console.log(`${' '.repeat(20)}前景 ${f.color}  背景 ${f.background}`)
      }
      if (findings.length > 12) console.log(`  …… 另有 ${findings.length - 12} 处`)
    } finally {
      session?.close()
      if (child) {
        const running = child
        const exited = new Promise<'exited'>((resolve) => running.once('exit', () => resolve('exited')))
        running.kill('SIGKILL')
        const outcome = await Promise.race([exited, delay(10000).then(() => 'timeout' as const)])
        if (outcome === 'timeout') {
          console.warn(`  ⚠ ${scene.name}: Electron (pid ${running.pid}) 未在 10s 内退出，可能残留进程`)
        }
      }
    }
  }
  await removeUserDataDir()

  console.log(`\n合计 ${total} 处低于 WCAG AA。`)
  if (strict && total > 0) process.exit(1)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
