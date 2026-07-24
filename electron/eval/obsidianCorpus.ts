// Obsidian 语料过滤与清洗的共享实现。
// 主进程（obbase-real-eval-lib）与 scripts/ 下的评测脚本都依赖它，
// 因此必须放在 electron/ 内，才能被 tsconfig.electron.build.json 编译进安装包。

const JUNK_DIR_PREFIXES = ['.venv-tools/', '模板/', 'Excalidraw/']
const JUNK_NAME_PATTERNS = [/首页导航/, /题库/, /\.excalidraw\.md$/i]

export function isCorpusFile(relPath: unknown): boolean {
  const p = String(relPath || '')
  if (!p.endsWith('.md')) return false
  if (JUNK_DIR_PREFIXES.some((prefix) => p.startsWith(prefix) || p.includes('/' + prefix))) return false
  if (JUNK_NAME_PATTERNS.some((re) => re.test(p))) return false
  return true
}

export function stripObsidianSyntax(text: unknown): string {
  let out = String(text || '')
  // Remove YAML frontmatter at the very top.
  out = out.replace(/^---\n[\s\S]*?\n---\n?/, '')
  // Drop embeds ![[...]] entirely.
  out = out.replace(/!\[\[[^\]]*\]\]/g, '')
  // Unwrap wikilinks: [[target|alias]] -> alias, [[target]] -> target.
  out = out.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
  out = out.replace(/\[\[([^\]]+)\]\]/g, '$1')
  return out
}
