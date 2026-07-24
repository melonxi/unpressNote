// 门禁覆盖自检：确保仓库里每个 *.test.ts / *.spec.ts 都被 `npm run test:ci` 真正执行到。
// 迁移期曾出现 11 个测试文件写好了却从未进 CI，这个脚本让同类缺口在 CI 里直接失败。

import fs from 'node:fs'
import path from 'node:path'

const REPO_ROOT = path.resolve(__dirname, '..')
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist_electron', '.git'])

// 故意不进门禁的文件，必须写明原因。
const INTENTIONALLY_UNGATED: Record<string, string> = {
  'slash/index.spec.ts': 'tiptap 官方示例自带的 Cypress E2E 用例，项目未安装 Cypress，slash/ 也未被任何源码引用',
}

function listTestFiles(directory: string, collected: string[] = []): string[] {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const absolutePath = path.join(directory, entry.name)
    if (entry.isDirectory()) listTestFiles(absolutePath, collected)
    else if (/\.(test|spec)\.ts$/.test(entry.name)) {
      collected.push(path.relative(REPO_ROOT, absolutePath))
    }
  }
  return collected
}

function splitScriptArgs(script: string): string[] {
  return [...script.matchAll(/'([^']*)'|(\S+)/g)].map((match) => match[1] ?? match[2])
}

function globToRegExp(pattern: string): RegExp {
  const source = pattern
    .split('/')
    .map((segment) => (segment === '**'
      ? '__GLOBSTAR__'
      : segment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')))
    .join('/')
    .replace(/__GLOBSTAR__\//g, '(?:[^/]+/)*')
    .replace(/__GLOBSTAR__/g, '.*')
  return new RegExp(`^${source}$`)
}

function collectGatedPatterns(scripts: Record<string, string>): RegExp[] {
  const patterns: RegExp[] = []
  const visited = new Set<string>()

  const visit = (scriptName: string): void => {
    if (visited.has(scriptName)) return
    visited.add(scriptName)
    const body = scripts[scriptName]
    if (!body) throw new Error(`package.json 缺少 script: ${scriptName}`)

    for (const match of body.matchAll(/npm run ([\w:-]+)/g)) visit(match[1])

    const args = splitScriptArgs(body)
    const testFlagIndex = args.indexOf('--test')
    if (testFlagIndex === -1) return
    for (const arg of args.slice(testFlagIndex + 1)) {
      if (arg.startsWith('-')) continue
      patterns.push(globToRegExp(arg))
    }
  }

  visit('test:ci')
  return patterns
}

function main(): void {
  const packageJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>
  }
  const patterns = collectGatedPatterns(packageJson.scripts)
  const testFiles = listTestFiles(REPO_ROOT).sort()

  const ungated: string[] = []
  for (const file of testFiles) {
    if (patterns.some((pattern) => pattern.test(file))) continue
    if (file in INTENTIONALLY_UNGATED) continue
    ungated.push(file)
  }

  const staleAllowlist = Object.keys(INTENTIONALLY_UNGATED).filter((file) => !testFiles.includes(file))

  if (ungated.length || staleAllowlist.length) {
    if (ungated.length) {
      console.error(`以下 ${ungated.length} 个测试文件没有被 npm run test:ci 覆盖：`)
      for (const file of ungated) console.error(`  - ${file}`)
      console.error('请把它们加进某个 test:* 脚本，或在 scripts/check-test-gate-coverage.ts 的 INTENTIONALLY_UNGATED 里写明豁免原因。')
    }
    if (staleAllowlist.length) {
      console.error(`INTENTIONALLY_UNGATED 里有已不存在的文件：${staleAllowlist.join(', ')}`)
    }
    process.exit(1)
  }

  console.log(`门禁覆盖自检通过：${testFiles.length} 个测试文件，其中 ${Object.keys(INTENTIONALLY_UNGATED).length} 个已登记豁免。`)
}

main()
