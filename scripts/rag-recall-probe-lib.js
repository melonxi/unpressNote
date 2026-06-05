const { computePointCoverage } = require('./rag-diagnose-fallback-lib')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const JUNK_DIR_PREFIXES = ['.venv-tools/', '模板/', 'Excalidraw/']
const JUNK_NAME_PATTERNS = [/首页导航/, /题库/, /\.excalidraw\.md$/i]

function isCorpusFile(relPath) {
  const p = String(relPath || '')
  if (!p.endsWith('.md')) return false
  if (JUNK_DIR_PREFIXES.some((prefix) => p.startsWith(prefix) || p.includes('/' + prefix))) return false
  if (JUNK_NAME_PATTERNS.some((re) => re.test(p))) return false
  return true
}

function stripObsidianSyntax(text) {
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

function chunkMarkdown(text, { maxChars = 1200, minChars = 30 } = {}) {
  const lines = String(text || '').split('\n')
  const chunks = []
  let heading = ''
  let buf = []
  const flush = () => {
    const body = buf.join('\n').trim()
    if (body) {
      for (let i = 0; i < body.length; i += maxChars) {
        const piece = body.slice(i, i + maxChars).trim()
        if (piece.length >= minChars) chunks.push({ text: piece, headingPath: heading })
      }
    }
    buf = []
  }
  for (const line of lines) {
    const m = /^(#{1,6})\s+(.*)$/.exec(line)
    if (m) { flush(); heading = m[2].trim() }
    else buf.push(line)
  }
  flush()
  return chunks
}

function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  if (na === 0 || nb === 0) return 0
  return dot / (Math.sqrt(na) * Math.sqrt(nb))
}

function topKBySimilarity(queryVector, chunks, k) {
  return (Array.isArray(chunks) ? chunks : [])
    .map((chunk) => ({ chunk, score: cosineSimilarity(queryVector, chunk.vector) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, k)
    .map(({ chunk }) => chunk)
}

function parseGeneratedQuestions(text) {
  let parsed
  try { parsed = JSON.parse(String(text)) } catch { return [] }
  const list = Array.isArray(parsed?.questions) ? parsed.questions : []
  const out = []
  for (const item of list) {
    const query = typeof item?.query === 'string' ? item.query.trim() : ''
    const answerPoints = Array.isArray(item?.answerPoints)
      ? item.answerPoints.filter((p) => typeof p === 'string' && p.trim()).map((p) => p.trim())
      : []
    if (query && answerPoints.length > 0) out.push({ query, answerPoints })
  }
  return out
}

function addCandidate(out, seen, value) {
  const candidate = String(value || '').replace(/\s+/g, ' ').trim()
  if (candidate.length < 2 || candidate.length > 80) return
  const key = candidate.toLowerCase()
  if (seen.has(key)) return
  seen.add(key)
  out.push(candidate)
}

function extractAnswerPointCandidates(text, { limit = 120 } = {}) {
  const source = String(text || '')
  const out = []
  const seen = new Set()

  for (const match of source.matchAll(/^#{1,6}\s+(.+)$/gm)) addCandidate(out, seen, match[1])
  for (const match of source.matchAll(/\*\*([^*\n]{2,80})\*\*/g)) addCandidate(out, seen, match[1])
  for (const match of source.matchAll(/`([^`\n]{2,80})`/g)) addCandidate(out, seen, match[1])
  for (const match of source.matchAll(/(?:^|\n)\s*[-*]\s*([^:\n：]{2,40})[：:]/g)) addCandidate(out, seen, match[1])
  for (const match of source.matchAll(/([^。\n，,；;：:]{4,40})[：:]/g)) addCandidate(out, seen, match[1])
  for (const match of source.matchAll(/[：:]\s*([^。\n，,；;]{4,40})/g)) addCandidate(out, seen, match[1])

  for (const match of source.matchAll(/\b[A-Za-z_][A-Za-z0-9_.:-]{2,80}\b/g)) {
    const token = match[0]
    if (/[A-Z0-9_.:-]/.test(token) || token.length >= 6) addCandidate(out, seen, token)
  }

  return out.slice(0, limit)
}

function normalizeForMatch(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase()
}

function filterAnchoredQuestions(questions, noteText) {
  const hay = normalizeForMatch(noteText)
  const out = []
  for (const q of questions) {
    const anchored = q.answerPoints.filter((p) => hay.includes(normalizeForMatch(p)))
    if (anchored.length === q.answerPoints.length && anchored.length > 0) out.push(q)
  }
  return out
}

function summarizeRecall(records) {
  const covs = records.map((r) => Number(r.cov)).filter((v) => Number.isFinite(v))
  const count = covs.length
  const full = covs.filter((c) => c >= 1).length
  const partial = covs.filter((c) => c > 0 && c < 1).length
  const miss = covs.filter((c) => c === 0).length
  const mean = count ? covs.reduce((a, b) => a + b, 0) / count : 0
  const fullRate = count ? full / count : 0
  let verdict
  if (fullRate >= 0.9) {
    verdict = 'Vector-recall lower bound already covers ~all queries; hybrid+rerank only higher → fallback is over-engineered for this corpus.'
  } else if (fullRate >= 0.7) {
    verdict = 'Mostly covered with a real miss tail; build the app-compatible store next to check whether hybrid/rerank closes the gap before judging fallback.'
  } else {
    verdict = 'Substantial recall gap even before ranking; fallback (or better retrieval) likely has genuine value here.'
  }
  return { count, full, partial, miss, mean, fullRate, verdict }
}

function recallForQuestion(question, chunks, { k = 5 } = {}) {
  const top = topKBySimilarity(question.queryVector, chunks, k)
  const evidence = top.map((c) => c.text).join('\n')
  const { score } = computePointCoverage(question.answerPoints, evidence)
  return { cov: score == null ? 0 : score, top }
}

function readJsonl(filePath) {
  if (!fs.existsSync(filePath)) return []
  return fs.readFileSync(filePath, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line)]
      } catch {
        return []
      }
    })
}

function appendJsonl(filePath, record) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.appendFileSync(filePath, `${JSON.stringify(record)}\n`)
}

function indexByKey(records, getKey) {
  const index = new Map()
  for (const record of Array.isArray(records) ? records : []) {
    const key = getKey(record)
    if (key) index.set(key, record)
  }
  return index
}

function createManifest({ config, corpus, sampled, chunksCount, generatedAt = new Date().toISOString() }) {
  return {
    generatedAt,
    config: {
      sampleN: config.sampleN,
      k: config.k,
      maxCharsPerNote: config.maxCharsPerNote,
      genTimeoutMs: config.genTimeoutMs,
      genMaxTokens: config.genMaxTokens,
      model: config.chat?.model,
      profileType: config.chat?.profileType,
      promptVersion: config.promptVersion,
    },
    corpusNotes: corpus.length,
    chunks: chunksCount,
    corpusRels: corpus.map((note) => note.rel).sort(),
    sampledRels: sampled.map((note) => note.rel),
  }
}

function manifestMatchesConfig(manifest, config) {
  const saved = manifest?.config || {}
  const current = {
    sampleN: config.sampleN,
    k: config.k,
    maxCharsPerNote: config.maxCharsPerNote,
    model: config.chat?.model,
    profileType: config.chat?.profileType,
    promptVersion: config.promptVersion,
  }
  return Object.entries(current).every(([key, value]) => saved[key] === value)
}

function stableJson(value) {
  return JSON.stringify(value)
}

function fingerprintChunks(chunks) {
  const hash = crypto.createHash('sha256')
  for (const chunk of chunks) {
    hash.update(stableJson({
      rel: chunk.rel,
      headingPath: chunk.headingPath || '',
      text: chunk.text,
    }))
    hash.update('\n')
  }
  return hash.digest('hex')
}

function embeddingCacheConfig(config) {
  return {
    maxCharsPerNote: config.maxCharsPerNote,
    chunkMaxChars: config.chunkMaxChars,
    chunkMinChars: config.chunkMinChars,
    embedding: config.embedding,
  }
}

function createEmbeddingCache({ config, chunks, vectors, generatedAt = new Date().toISOString() }) {
  return {
    version: 1,
    generatedAt,
    config: embeddingCacheConfig(config),
    chunksCount: chunks.length,
    chunksFingerprint: fingerprintChunks(chunks),
    vectors,
  }
}

function embeddingCacheMatches(cache, { config, chunks }) {
  if (!cache || cache.version !== 1) return false
  if (!Array.isArray(cache.vectors) || cache.vectors.length !== chunks.length) return false
  if (cache.chunksCount !== chunks.length) return false
  if (cache.chunksFingerprint !== fingerprintChunks(chunks)) return false
  return stableJson(cache.config) === stableJson(embeddingCacheConfig(config))
}

module.exports = {
  isCorpusFile,
  stripObsidianSyntax,
  chunkMarkdown,
  cosineSimilarity,
  topKBySimilarity,
  parseGeneratedQuestions,
  extractAnswerPointCandidates,
  filterAnchoredQuestions,
  summarizeRecall,
  recallForQuestion,
  readJsonl,
  appendJsonl,
  indexByKey,
  createManifest,
  manifestMatchesConfig,
  fingerprintChunks,
  createEmbeddingCache,
  embeddingCacheMatches,
}
