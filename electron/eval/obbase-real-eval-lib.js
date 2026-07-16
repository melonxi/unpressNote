const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  isCorpusFile,
  stripObsidianSyntax,
} = require('../../scripts/rag-recall-probe-lib')

function resolveObbaseRealEvalConfig(env = process.env) {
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

function parseDiagnosticKValues(value) {
  return [...new Set(String(value || '')
    .split(',')
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isInteger(item) && item > 0))]
    .sort((a, b) => a - b)
}

function applyEvalUserDataOverride(appLike, env = process.env) {
  const config = resolveObbaseRealEvalConfig(env)
  if (!config.enabled) return null
  appLike.setPath('userData', config.userDataDir)
  return config.userDataDir
}

function walkMarkdown(rootDir) {
  const out = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.obsidian' || entry.name === '.git') continue
      const abs = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(abs)
      else if (entry.name.endsWith('.md')) out.push(abs)
    }
  }
  walk(rootDir)
  return out
}

function scanObbaseCorpus(rootDir, { maxCharsPerNote = 12000 } = {}) {
  const files = walkMarkdown(rootDir)
  const corpus = []
  for (const abs of files) {
    const rel = path.relative(rootDir, abs)
    if (!isCorpusFile(rel)) continue
    const rawMarkdown = fs.readFileSync(abs, 'utf8')
    const cleaned = stripObsidianSyntax(rawMarkdown).slice(0, maxCharsPerNote)
    if (cleaned.replace(/\s+/g, '').length < 200) continue
    corpus.push({ rel, abs, rawMarkdown })
  }
  corpus.sort((a, b) => a.rel.localeCompare(b.rel, 'zh-Hans-CN'))
  return corpus
}

module.exports = {
  applyEvalUserDataOverride,
  resolveObbaseRealEvalConfig,
  scanObbaseCorpus,
}
