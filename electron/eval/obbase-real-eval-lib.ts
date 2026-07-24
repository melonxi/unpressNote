import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

interface RecallProbeLibrary {
  isCorpusFile(relativePath: string): boolean
  stripObsidianSyntax(markdown: string): string
}

const { isCorpusFile, stripObsidianSyntax } = require('../../scripts/rag-recall-probe-lib') as RecallProbeLibrary

type Environment = NodeJS.ProcessEnv | Record<string, string | undefined>

export interface DisabledObbaseRealEvalConfig {
  enabled: false
  mode: 'disabled'
}

export interface ObbaseRealEvalConfig {
  enabled: true
  mode: 'obbase-real'
  routePath: string
  devServerUrl: string
  obbaseDir: string
  phase1ReportPath: string
  reportJsonPath: string
  reportMdPath: string
  topK: number
  diagnosticKValues: number[]
  reuseExistingIndex: boolean
  refreshIndexMetadata: boolean
  deterministicQueries: boolean
  deterministicQueryMode: string
  userDataDir: string
  maxCharsPerNote: number
}

export type ResolvedObbaseRealEvalConfig = DisabledObbaseRealEvalConfig | ObbaseRealEvalConfig

export interface ObbaseCorpusNote {
  rel: string
  abs: string
  rawMarkdown: string
}

export interface UserDataPathApp {
  setPath(name: 'userData', value: string): void
}

export function resolveObbaseRealEvalConfig(env: Environment = process.env): ResolvedObbaseRealEvalConfig {
  if (env.AIDOC_EVAL_MODE !== 'obbase-real') {
    return { enabled: false, mode: 'disabled' }
  }

  if (!env.AIDOC_OBBASE_DIR) {
    throw new Error('AIDOC_OBBASE_DIR is required for obbase-real eval')
  }
  if (!env.AIDOC_OBBASE_PHASE1_REPORT) {
    throw new Error('AIDOC_OBBASE_PHASE1_REPORT is required for obbase-real eval')
  }

  const stamp = env.AIDOC_EVAL_RUN_ID || new Date().toISOString().replace(/[:.]/g, '-')
  const userDataDir = env.AIDOC_EVAL_USER_DATA_DIR
    || path.join(os.tmpdir(), `unpressnote-obbase-real-${stamp}`)
  const topK = Number(env.AIDOC_OBBASE_REAL_TOP_K || '5')
  const diagnosticKValues = parseDiagnosticKValues(env.AIDOC_OBBASE_REAL_K_VALUES || '5,10,20')
  const deterministicQueryMode = env.AIDOC_OBBASE_REAL_DETERMINISTIC_QUERY_MODE
    || (env.AIDOC_OBBASE_REAL_DETERMINISTIC_QUERIES === '1' ? 'oracle' : 'off')

  return {
    enabled: true,
    mode: 'obbase-real',
    routePath: '/eval/obbase-real',
    devServerUrl: env.ELECTRON_RENDERER_URL || 'http://localhost:5173',
    obbaseDir: env.AIDOC_OBBASE_DIR,
    phase1ReportPath: env.AIDOC_OBBASE_PHASE1_REPORT,
    reportJsonPath: env.AIDOC_OBBASE_REAL_REPORT_JSON || 'docs/rag/eval/obbase-real-pipeline-report.json',
    reportMdPath: env.AIDOC_OBBASE_REAL_REPORT_MD || 'docs/rag/eval/obbase-real-pipeline-report.md',
    topK,
    diagnosticKValues,
    reuseExistingIndex: env.AIDOC_OBBASE_REAL_REUSE_INDEX === '1',
    refreshIndexMetadata: env.AIDOC_OBBASE_REAL_REFRESH_INDEX_METADATA === '1',
    deterministicQueries: deterministicQueryMode !== 'off',
    deterministicQueryMode,
    userDataDir,
    maxCharsPerNote: Number(env.AIDOC_RECALL_MAX_NOTE_CHARS || '12000'),
  }
}

function parseDiagnosticKValues(value: unknown): number[] {
  return [...new Set(String(value || '')
    .split(',')
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isInteger(item) && item > 0))]
    .sort((a, b) => a - b)
}

export function applyEvalUserDataOverride(appLike: UserDataPathApp, env: Environment = process.env): string | null {
  const config = resolveObbaseRealEvalConfig(env)
  if (!config.enabled) return null
  appLike.setPath('userData', config.userDataDir)
  return config.userDataDir
}

function walkMarkdown(rootDir: string): string[] {
  const out: string[] = []
  const walk = (directory: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === '.obsidian' || entry.name === '.git') continue
      const absolutePath = path.join(directory, entry.name)
      if (entry.isDirectory()) walk(absolutePath)
      else if (entry.name.endsWith('.md')) out.push(absolutePath)
    }
  }
  walk(rootDir)
  return out
}

export function scanObbaseCorpus(rootDir: string, { maxCharsPerNote = 12000 }: { maxCharsPerNote?: number } = {}): ObbaseCorpusNote[] {
  const files = walkMarkdown(rootDir)
  const corpus: ObbaseCorpusNote[] = []
  for (const absolutePath of files) {
    const rel = path.relative(rootDir, absolutePath)
    if (!isCorpusFile(rel)) continue
    const rawMarkdown = fs.readFileSync(absolutePath, 'utf8')
    const cleaned = stripObsidianSyntax(rawMarkdown).slice(0, maxCharsPerNote)
    if (cleaned.replace(/\s+/g, '').length < 200) continue
    corpus.push({ rel, abs: absolutePath, rawMarkdown })
  }
  corpus.sort((a, b) => a.rel.localeCompare(b.rel, 'zh-Hans-CN'))
  return corpus
}
