// 把 <style> 块里的裸 hex 批量换成设计系统 token。
//
//   npx tsx scripts/migrate-hex-to-tokens.ts <文件...>          预演，只打印
//   npx tsx scripts/migrate-hex-to-tokens.ts --write <文件...>  实际写入
//
// 只处理有把握的等价映射；命中不了的留给人工判断，脚本会单独列出来。
// 这是过渡工具，裸 hex 清零后即可删除。

import fs from 'node:fs'
import path from 'node:path'

/** hex（小写、无 #）→ token。按用途分组，同组内亮度递进。 */
const MAP: Record<string, string> = {
  // 纯白/纯黑：作为页面底色或反色文字
  'fff': 'var(--background)',
  'ffffff': 'var(--background)',
  '000': 'var(--foreground)',
  '000000': 'var(--foreground)',

  // 浅灰底
  'fafafa': 'var(--foreground-2)',
  'f9f9f9': 'var(--foreground-2)',
  'f8f9fa': 'var(--foreground-2)',
  'f5f5f5': 'var(--foreground-3)',
  'f5f7fa': 'var(--foreground-3)',
  'f2f3f5': 'var(--foreground-3)',
  'f0f0f0': 'var(--foreground-5)',

  // 边框灰
  'eaeaea': 'var(--foreground-10)',
  'eef0f3': 'var(--foreground-5)',
  'ebeef5': 'var(--foreground-10)',
  'e9ecef': 'var(--foreground-10)',
  'e0e0e0': 'var(--foreground-10)',
  'e4e7ed': 'var(--foreground-10)',
  'dcdfe6': 'var(--foreground-10)',
  'ddd': 'var(--foreground-10)',
  'dddddd': 'var(--foreground-10)',
  'ccc': 'var(--foreground-20)',
  'cccccc': 'var(--foreground-20)',

  // 次级文字
  '999': 'var(--foreground-40)',
  '999999': 'var(--foreground-40)',
  '909399': 'var(--foreground-40)',
  '888': 'var(--foreground-50)',
  '666': 'var(--foreground-60)',
  '666666': 'var(--foreground-60)',
  '606266': 'var(--foreground-60)',
  '78787e': 'var(--foreground-50)',
  '6b7280': 'var(--foreground-50)',   // tailwind gray-500

  // 主文字（含 Notion 风格的 #37352f）
  '333': 'var(--foreground)',
  '333333': 'var(--foreground)',
  '303133': 'var(--foreground)',
  '37352f': 'var(--foreground)',
  '32323c': 'var(--foreground)',
  '374151': 'var(--foreground-80)',   // tailwind gray-700

  // 语义色
  '409eff': 'var(--accent)',
  '1a73e8': 'var(--accent)',
  '6667ab': 'var(--accent)',
  'f56c6c': 'var(--destructive)',
  'ff4d4f': 'var(--destructive)',
  'd93025': 'var(--destructive)',
  'e81123': 'var(--destructive)',
  '67c23a': 'var(--success)',
  '52c41a': 'var(--success)',
  '4caf50': 'var(--success)',
  'e6a23c': 'var(--info)',
  'faad14': 'var(--info)',
  'ffb74d': 'var(--info)',

  // 编辑器里的一批交互色，语义按上下文归入 accent / info / 中性阶梯
  '4285f4': 'var(--accent)',
  '70cff8': 'color-mix(in oklch, var(--accent) 45%, var(--background))',
  'adf': 'color-mix(in oklch, var(--accent) 30%, var(--background))',
  '0d0d0d': 'var(--code-bg)',
  'ced4da': 'var(--foreground-20)',
  '24292f': 'var(--foreground)',
  'c9d1d9': 'var(--code-fg)',
  'f1f3f5': 'var(--foreground-3)',
  '1a1a1a': 'var(--foreground)',
  'b3b3b3': 'var(--foreground-30)',
  'd9d9d9': 'var(--foreground-20)',
  'd3d3d3': 'var(--foreground-20)',
  'e6e8eb': 'var(--foreground-5)',
  'f0f2f5': 'var(--foreground-3)',
  'ecf5ff': 'color-mix(in oklch, var(--accent) 10%, var(--background))',
  '2ecc71': 'var(--success)',
  '555': 'var(--foreground-70)',
  '555555': 'var(--foreground-70)',
  'adb5bd': 'var(--foreground-40)',

  // Element Plus 默认色板的语义淡底与文字色
  'fde2e2': 'color-mix(in oklch, var(--destructive) 16%, var(--background))',
  'c45656': 'var(--destructive-text)',
  'e1f3d8': 'color-mix(in oklch, var(--success) 20%, var(--background))',
  'b3e19d': 'color-mix(in oklch, var(--success) 35%, var(--background))',
  'f0f9eb': 'color-mix(in oklch, var(--success) 10%, var(--background))',
  '529b2e': 'var(--success-text)',
  'f0f9ff': 'color-mix(in oklch, var(--accent) 8%, var(--background))',
  'fafbfc': 'var(--foreground-2)',

  // Tiptap lowlight 示例的代码着色，归入 --code-* 系列
  '616161': 'var(--code-comment)',
  'f98181': 'var(--code-keyword)',
  'fbbc88': 'var(--code-number)',
  'b9f18d': 'var(--code-string)',
  'faf594': 'var(--code-function)',
}

const HEX = /#([0-9a-fA-F]{3,8})\b/g

/**
 * 字面 rgb()/rgba() → token。
 *
 * 项目里这类色值几乎全是 Notion 配色的那一支灰 rgb(55, 53, 47)，
 * 按不透明度映射到 foreground 阶梯即可；其余按语义归入 accent / destructive。
 * key 为归一化后的 "r,g,b" 或 "r,g,b,a"。
 */
const RGB_MAP: Record<string, string> = {
  '55,53,47': 'var(--foreground)',
  '55,53,47,0.03': 'var(--foreground-3)',
  '55,53,47,0.04': 'var(--foreground-3)',
  '55,53,47,0.06': 'var(--foreground-3)',
  '55,53,47,0.08': 'var(--foreground-5)',
  '55,53,47,0.09': 'var(--border)',
  '55,53,47,0.16': 'var(--foreground-20)',
  '55,53,47,0.2': 'var(--foreground-20)',
  '55,53,47,0.24': 'var(--foreground-30)',
  '55,53,47,0.3': 'var(--foreground-30)',
  '55,53,47,0.65': 'var(--foreground-60)',
  '55,53,47,0.8': 'var(--foreground-80)',
  '251,251,250': 'var(--foreground-2)',
  '15,15,15,0.6': 'var(--overlay)',
  '15,15,15,0.05': 'color-mix(in oklch, var(--foreground) 5%, transparent)',
  '15,15,15,0.1': 'color-mix(in oklch, var(--foreground) 10%, transparent)',
  '15,15,15,0.2': 'color-mix(in oklch, var(--foreground) 20%, transparent)',
  '55,53,47,0.6': 'var(--foreground-60)',
  '55,53,47,0.12': 'var(--foreground-10)',
  '0,0,0,0.2': 'color-mix(in oklch, var(--foreground) 20%, transparent)',
  '0,0,0,0.12': 'color-mix(in oklch, var(--foreground) 12%, transparent)',
  '0,0,0,0.08': 'color-mix(in oklch, var(--foreground) 8%, transparent)',
  '0,0,0,0.15': 'color-mix(in oklch, var(--foreground) 15%, transparent)',
  '0,0,0,0.3': 'color-mix(in oklch, var(--foreground) 30%, transparent)',
  '0,0,0,0.5': 'var(--overlay)',
  '0,0,0,.1': 'color-mix(in oklch, var(--foreground) 10%, transparent)',
  '255,255,255,0.8': 'color-mix(in oklch, var(--background) 80%, transparent)',
  '255,213,0,0.4': 'color-mix(in oklch, var(--info) 40%, transparent)',
  '255,213,0,0.8': 'color-mix(in oklch, var(--info) 80%, transparent)',
  '0,0,0,0.05': 'color-mix(in oklch, var(--foreground) 5%, transparent)',
  '0,0,0,0.1': 'color-mix(in oklch, var(--foreground) 10%, transparent)',
  '245,108,108,0.05': 'color-mix(in oklch, var(--destructive) 8%, var(--background))',
  '26,115,232,0.04': 'color-mix(in oklch, var(--accent) 6%, var(--background))',
  '217,48,37,0.04': 'color-mix(in oklch, var(--destructive) 6%, var(--background))',
}

const RGB_LITERAL = /\brgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)/g

interface Region { start: number; end: number }

/** .vue 取 <style> 块；.css/.less/.scss 整个文件都是样式。 */
function styleRegions(source: string, isVue: boolean): Region[] {
  if (!isVue) return [{ start: 0, end: source.length }]
  const regions: Region[] = []
  const open = /<style[^>]*>/g
  let match: RegExpExecArray | null
  while ((match = open.exec(source)) !== null) {
    const start = match.index + match[0].length
    const end = source.indexOf('</style>', start)
    if (end === -1) break
    regions.push({ start, end })
    open.lastIndex = end
  }
  return regions
}

function main(): void {
  const write = process.argv.includes('--write')
  const files = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
  if (files.length === 0) {
    console.error('用法：tsx scripts/migrate-hex-to-tokens.ts [--write] <文件...>')
    process.exit(1)
  }

  let replaced = 0
  const unmapped = new Map<string, number>()

  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8')
    const regions = styleRegions(source, file.endsWith('.vue'))
    let output = ''
    let cursor = 0
    let fileReplaced = 0

    for (const region of regions) {
      output += source.slice(cursor, region.start)
      const chunk = source.slice(region.start, region.end)
        .replace(HEX, (whole, hex: string) => {
          const token = MAP[hex.toLowerCase()]
          if (!token) {
            unmapped.set(hex.toLowerCase(), (unmapped.get(hex.toLowerCase()) ?? 0) + 1)
            return whole
          }
          fileReplaced += 1
          return token
        })
        .replace(RGB_LITERAL, (whole, r: string, g: string, b: string, a?: string) => {
          const key = a === undefined ? `${r},${g},${b}` : `${r},${g},${b},${a}`
          const token = RGB_MAP[key]
          if (!token) {
            unmapped.set(`rgb(${key})`, (unmapped.get(`rgb(${key})`) ?? 0) + 1)
            return whole
          }
          fileReplaced += 1
          return token
        })
      output += chunk
      cursor = region.end
    }
    output += source.slice(cursor)

    if (fileReplaced > 0) {
      replaced += fileReplaced
      console.log(`  ${String(fileReplaced).padStart(3)}  ${path.relative(process.cwd(), file)}`)
      if (write) fs.writeFileSync(file, output)
    }
  }

  console.log(`\n${write ? '已替换' : '可替换'} ${replaced} 处。`)

  if (unmapped.size > 0) {
    const ranked = [...unmapped.entries()].sort((a, b) => b[1] - a[1])
    console.log(`\n未收录、需人工判断的 ${unmapped.size} 个色值：`)
    for (const [hex, count] of ranked) console.log(`  ${String(count).padStart(3)}  #${hex}`)
  }
  if (!write) console.log('\n（预演模式，加 --write 才会写入）')
}

main()
