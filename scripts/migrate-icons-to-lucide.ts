// 一次性迁移脚本：把 IconPark + Element Plus 的图标全部换成 Lucide。
//
//   npx tsx scripts/migrate-icons-to-lucide.ts --dry    只报告不落盘
//   npx tsx scripts/migrate-icons-to-lucide.ts          实际改写
//
// 跑完即可删除。留在仓库里是为了让这次替换可复核 —— 91 个图标合并成 78 个，
// 对照表见 docs/next/icon-system-migration.md。
//
// 处理四件事：改 import 来源与名字、改模板标签、删 theme 属性、去掉逐处写的 size。
// 尺寸和线宽改由 global.css 的 .lucide 统一管，所以调用处一律不再写。

import fs from 'node:fs'
import path from 'node:path'

const REPO_ROOT = path.resolve(__dirname, '..')
const SRC = path.join(REPO_ROOT, 'src')

/** 旧图标名 → Lucide 名。同一个目标出现多次即为合并同义图标。 */
const MAP: Record<string, string> = {
  // 文本格式
  TextBold: 'Bold', TextItalic: 'Italic', TextUnderline: 'Underline',
  Strikethrough: 'Strikethrough', HighLight: 'Highlighter', Fill: 'Baseline',
  ClearFormat: 'RemoveFormatting', Code: 'Code', ListTwo: 'List',
  // 文件与笔记
  Book: 'Book', Notebook: 'Notebook', Notes: 'StickyNote', FileText: 'FileText',
  Document: 'FileText', DocumentFolder: 'FolderOpen', FileAddition: 'FilePlus',
  FileAdditionOne: 'FilePlus', FileEditingOne: 'FilePenLine', Newlybuild: 'SquarePen',
  // 增删改
  Add: 'Plus', Plus: 'Plus', Close: 'X', CloseSmall: 'X', CloseOne: 'CircleX',
  Delete: 'Trash2', DeleteOne: 'Trash2', DeleteThree: 'Trash2', DeleteFour: 'Trash2',
  Edit: 'Pencil', EditOne: 'SquarePen', Save: 'Save',
  // 状态与反馈
  Check: 'Check', CheckOne: 'CircleCheck', CircleCheckFilled: 'CircleCheck',
  FullSelection: 'SquareCheckBig', Loading: 'LoaderCircle', Attention: 'CircleAlert',
  Info: 'Info', Lock: 'Lock',
  // 导航与布局
  ExpandLeft: 'PanelLeftClose', ExpandRight: 'PanelLeftOpen', RightBar: 'PanelRight',
  AllApplication: 'LayoutGrid', Inbox: 'Inbox', MoreOne: 'Ellipsis',
  MoreTwo: 'EllipsisVertical', ArrowDown: 'ChevronDown', ArrowUp: 'ChevronUp',
  ArrowLeft: 'ArrowLeft', DoubleDown: 'ChevronsDown', DoubleUp: 'ChevronsUp',
  Left: 'ArrowLeft', Right: 'ArrowRight', FullScreen: 'Maximize2', OffScreen: 'Minimize2',
  // 会话与 AI
  Message: 'MessageCircle', ChatLineRound: 'MessageCircle', Communication: 'MessagesSquare',
  Robot: 'Bot', Magic: 'Sparkles', MagicWand: 'Wand', Send: 'Send', AfferentTwo: 'Share2',
  // 其它
  Search: 'Search', Refresh: 'RefreshCw', Play: 'Play', VideoPlay: 'CirclePlay',
  PauseOne: 'Pause', Star: 'Star', FolderFocus: 'FolderHeart', TagOne: 'Tag',
  Setting: 'Settings', Monitor: 'Monitor', Browser: 'Globe', Platte: 'Palette',
  Clipboard: 'Clipboard', CardTwo: 'Layers', NewspaperFolding: 'Newspaper',
  Warehousing: 'Archive', ScreenshotTwo: 'Camera', AfferentThree: 'Import',
  DataAll: 'Database', Datab: 'Database', DataFile: 'FileCode', LinkOne: 'Link',
  LinkFour: 'Link', Unlink: 'Unlink', Redo: 'Redo2', Connection: 'Plug',
  DataAnalysis: 'ChartColumn', UploadFilled: 'Upload',

  // 编辑器工具栏与斜杠命令
  H1: 'Heading1', H2: 'Heading2', H3: 'Heading3', Quote: 'Quote',
  List: 'List', UnorderedList: 'List', OrderedList: 'ListOrdered',
  InsertTable: 'Table', DividingLineOne: 'Minus', Undo: 'Undo2',
  AddPicture: 'ImagePlus', UploadPicture: 'Upload', Export: 'Download',
  DocAdd: 'FilePlus', FileCode: 'FileCode',
  // 搜索面板
  PreviewOpen: 'Eye', PreviewCloseOne: 'EyeOff', Switch: 'ArrowLeftRight',
  DocSearch: 'FileSearch', DatabaseSearch: 'DatabaseSearch', ArrowRight: 'ArrowRight',
  // 笔记树右键菜单
  AddOne: 'Plus', CopyOne: 'Copy', Copy: 'Copy', CopyLink: 'Link2',
  MoveInOne: 'FolderInput', DeleteFive: 'Trash2', DeleteThemes: 'Trash2',
  FolderClose: 'Folder', FolderOpen: 'FolderOpen',
  // 知识库入库状态：已入库用普通数据库图标，未入库用带闪电的（待处理）
  DatabaseSuccess: 'Database', Data: 'DatabaseZap', DatabaseSync: 'RefreshCcwDot',
  // 会话工具
  Toolkit: 'Wrench', ThinkingProblem: 'Brain', Compression: 'ChevronsDownUp',
}

const OLD_SOURCES = ['@icon-park/vue-next', '@element-plus/icons-vue']

const toKebab = (name: string): string =>
  name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()

function listVueFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return listVueFiles(full)
    return entry.isFile() && full.endsWith('.vue') ? [full] : []
  })
}

interface FileResult { file: string; imported: string[]; unmapped: string[] }

function migrate(file: string, dry: boolean): FileResult | null {
  const original = fs.readFileSync(file, 'utf8')
  let text = original
  const imported = new Set<string>()
  const unmapped: string[] = []

  // 1) 收集并移除旧的 import，记下用到的图标名
  for (const source of OLD_SOURCES) {
    const pattern = new RegExp(`import\\s*\\{([^}]+)\\}\\s*from\\s*['"]${source}['"]\\s*\\n?`, 'g')
    text = text.replace(pattern, (_full, names: string) => {
      for (const raw of names.split(',')) {
        const name = raw.trim().split(/\s+as\s+/)[0].trim()
        if (!name) continue
        if (MAP[name]) imported.add(MAP[name])
        else unmapped.push(name)
      }
      return ''
    })
  }

  if (imported.size === 0 && unmapped.length === 0) return null

  // 2) 模板标签与表达式里的标识符：kebab 与 Pascal 两种写法都要换
  for (const [from, to] of Object.entries(MAP)) {
    text = text.replace(new RegExp(`<${toKebab(from)}(?=[\\s/>])`, 'g'), `<${to}`)
    text = text.replace(new RegExp(`</${toKebab(from)}>`, 'g'), `</${to}>`)
    text = text.replace(new RegExp(`\\b${from}\\b`, 'g'), to)
  }

  // 3) theme 是 IconPark 的属性，Lucide 不认，留着会变成脏 DOM 属性
  text = text.replace(/\s+theme="(outline|filled|two-tone|multi-color)"/g, '')

  // 4) 逐处写的 size / strokeWidth 一律去掉，改由 global.css 统一
  text = text.replace(/\s+:?size="\d+"/g, '')
  text = text.replace(/\s+:strokeWidth="\d+"/g, '')

  // 5) 在 <script setup> 顶部插入合并后的 lucide import
  if (imported.size > 0) {
    const names = [...imported].sort().join(', ')
    text = text.replace(/(<script setup[^>]*>\n)/, `$1import { ${names} } from 'lucide-vue-next'\n`)
  }

  if (!dry && text !== original) fs.writeFileSync(file, text)
  return { file: path.relative(REPO_ROOT, file), imported: [...imported], unmapped }
}

const dry = process.argv.includes('--dry')
const results = listVueFiles(SRC).map((f) => migrate(f, dry)).filter((r): r is FileResult => r !== null)

console.log(`${dry ? '[预演] ' : ''}处理了 ${results.length} 个文件`)
const unmapped = results.flatMap((r) => r.unmapped.map((n) => `${r.file}: ${n}`))
if (unmapped.length) {
  console.log(`\n⚠ 对照表里没有、需要人工处理的 ${unmapped.length} 处：`)
  for (const line of unmapped) console.log(`  ${line}`)
}
