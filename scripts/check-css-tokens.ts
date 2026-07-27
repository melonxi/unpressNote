// 设计系统护栏：样式里不得出现裸 hex 色值和裸 z-index 数字，必须走 token。
//
// 迁移期分两档运行：
//   npm run lint:css          报告模式，只打印违规数，退出码恒为 0
//   npm run lint:css -- --strict   门禁模式，有违规即失败
//
// P1 期间用报告模式跟踪进度，清零后在 CI 里切到 --strict。

import fs from 'node:fs'
import path from 'node:path'

const REPO_ROOT = path.resolve(__dirname, '..')
const SCAN_ROOT = path.join(REPO_ROOT, 'src')
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist_electron', '.git', 'assets'])

/** token 定义文件本身允许写字面量——色板总得有个源头。 */
const TOKEN_SOURCE_FILES = new Set([
  'src/styles/tokens.css',
])

const HEX = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g
const Z_INDEX = /z-index\s*:\s*(-?\d+)/g
// rgb()/rgba() 里直接写数字的字面色。基于 token 的 rgba(var(--foreground-rgb), .06) 合法，
// 因此只匹配左括号后紧跟数字的形式。
const RGB_LITERAL = /\brgba?\(\s*\d/g
// 裸 px 字号。字号标度收敛后必须走 token，否则档位很快又会散开。
// em/rem/% 与 inherit 属于相对写法，不在此列。
const FONT_SIZE_PX = /font-size\s*:\s*\d+px/g
// 颜色关键字。只在 color / background 类属性上判定，避免误伤 border-style: none 之类。
const COLOR_KEYWORD = /(?:^|[\s;{])(?:color|background|background-color|border-color|fill|stroke)\s*:\s*(white|black)\b/g

/**
 * 已经废弃的图标库。全项目统一用 Lucide，尺寸与线宽由 global.css 的 .lucide 管。
 *
 * 加这条检查是因为图标那次乱得很典型：两套库混着用、同一个动作四种画法、
 * 尺寸全靠继承字号。清干净容易，保持住难 —— 只要有人再 import 一次旧库就前功尽弃。
 * 迁移记录见 docs/next/icon-system-migration.md。
 */
const BANNED_ICON_SOURCES = /from\s*['"](@icon-park\/vue-next|@element-plus\/icons-vue)['"]/g

/**
 * 图标尺寸只能由 .lucide 统一给，调用处再写 size 就会把三档规范撕开。
 * 属性名前必须是空白，否则会误伤 SplitterPanel 的 :default-size / :min-size。
 */
const INLINE_ICON_SIZE = /<[A-Z][A-Za-z0-9]*\s[^>]*?\s:?(?:size|stroke-width|strokeWidth)=/g

interface Violation {
  file: string
  line: number
  kind: 'hex' | 'z-index' | 'rgb' | 'keyword' | 'font-size' | 'icon-source' | 'icon-size'
  text: string
}

function listStyleFiles(directory: string, collected: string[] = []): string[] {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const absolutePath = path.join(directory, entry.name)
    if (entry.isDirectory()) listStyleFiles(absolutePath, collected)
    else if (/\.(vue|css|less|scss)$/.test(entry.name)) collected.push(absolutePath)
  }
  return collected
}

/** 从 .vue 中切出 <style> 块；非 .vue 文件整体视为样式。 */
function styleRegions(source: string, isVue: boolean): { text: string; lineOffset: number }[] {
  if (!isVue) return [{ text: source, lineOffset: 0 }]

  const regions: { text: string; lineOffset: number }[] = []
  const open = /<style[^>]*>/g
  let match: RegExpExecArray | null
  while ((match = open.exec(source)) !== null) {
    const start = match.index + match[0].length
    const end = source.indexOf('</style>', start)
    if (end === -1) break
    regions.push({
      text: source.slice(start, end),
      lineOffset: source.slice(0, start).split('\n').length - 1,
    })
    open.lastIndex = end
  }
  return regions
}

function scanFile(absolutePath: string): Violation[] {
  const relativePath = path.relative(REPO_ROOT, absolutePath)
  if (TOKEN_SOURCE_FILES.has(relativePath)) return []

  const source = fs.readFileSync(absolutePath, 'utf8')
  const violations: Violation[] = []

  // 图标检查扫全文而不只是 style 区：违规发生在 import 和模板里。
  source.split('\n').forEach((line, index) => {
    for (const hit of line.matchAll(BANNED_ICON_SOURCES)) {
      violations.push({ file: relativePath, line: index + 1, kind: 'icon-source', text: hit[1] })
    }
    for (const hit of line.matchAll(INLINE_ICON_SIZE)) {
      violations.push({ file: relativePath, line: index + 1, kind: 'icon-size', text: hit[0].trim() })
    }
  })

  for (const region of styleRegions(source, absolutePath.endsWith('.vue'))) {
    region.text.split('\n').forEach((line, index) => {
      if (line.trimStart().startsWith('/*') || line.trimStart().startsWith('*')) return
      const lineNumber = region.lineOffset + index + 1

      for (const hit of line.matchAll(HEX)) {
        violations.push({ file: relativePath, line: lineNumber, kind: 'hex', text: hit[0] })
      }
      for (const hit of line.matchAll(RGB_LITERAL)) {
        violations.push({ file: relativePath, line: lineNumber, kind: 'rgb', text: hit[0] })
      }
      for (const hit of line.matchAll(FONT_SIZE_PX)) {
        violations.push({ file: relativePath, line: lineNumber, kind: 'font-size', text: hit[0] })
      }
      for (const hit of line.matchAll(COLOR_KEYWORD)) {
        violations.push({ file: relativePath, line: lineNumber, kind: 'keyword', text: hit[1] })
      }
      for (const hit of line.matchAll(Z_INDEX)) {
        // 0 / 1 / -1 是布局常识值，不强制走 token
        if (['0', '1', '-1'].includes(hit[1])) continue
        violations.push({ file: relativePath, line: lineNumber, kind: 'z-index', text: hit[0] })
      }
    })
  }
  return violations
}

function main(): void {
  const strict = process.argv.includes('--strict')
  const violations = listStyleFiles(SCAN_ROOT).sort().flatMap(scanFile)

  const hexCount = violations.filter((v) => v.kind === 'hex').length
  const zCount = violations.filter((v) => v.kind === 'z-index').length
  const rgbCount = violations.filter((v) => v.kind === 'rgb').length
  const keywordCount = violations.filter((v) => v.kind === 'keyword').length
  const fontCount = violations.filter((v) => v.kind === 'font-size').length
  const iconSourceCount = violations.filter((v) => v.kind === 'icon-source').length
  const iconSizeCount = violations.filter((v) => v.kind === 'icon-size').length

  if (violations.length === 0) {
    console.log('设计系统护栏通过：样式中无字面色值、无裸 z-index、无裸 px 字号，图标全部走 Lucide。')
    return
  }

  const byFile = new Map<string, Violation[]>()
  for (const violation of violations) {
    const list = byFile.get(violation.file) ?? []
    list.push(violation)
    byFile.set(violation.file, list)
  }

  const ranked = [...byFile.entries()].sort((a, b) => b[1].length - a[1].length)
  console.log(`裸 hex ${hexCount} 处，字面 rgb/rgba ${rgbCount} 处，颜色关键字 ${keywordCount} 处，`
    + `裸 z-index ${zCount} 处，裸 px 字号 ${fontCount} 处，`
    + `废弃图标库 ${iconSourceCount} 处，图标内联尺寸 ${iconSizeCount} 处，`
    + `分布在 ${byFile.size} 个文件。`)
  console.log('\n违规最多的 15 个文件：')
  for (const [file, list] of ranked.slice(0, 15)) {
    console.log(`  ${String(list.length).padStart(4)}  ${file}`)
  }

  if (strict) {
    console.error('\n--strict 模式：存在违规，构建失败。请改用 src/styles/tokens.css 中的 token。')
    process.exit(1)
  }
  console.log('\n（报告模式，不阻断。清零后在 CI 中改用 lint:css -- --strict）')
}

main()
