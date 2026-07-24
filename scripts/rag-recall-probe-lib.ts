import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { computePointCoverage } from './rag-diagnose-fallback-lib'

type JsonRecord = Record<string, unknown>

export interface RecallChunk {
  text: string
  headingPath?: string
  rel?: string
  vector?: number[]
}

export interface RecallQuestion {
  query: string
  answerPoints: string[]
  queryVector?: number[]
}

interface RecallRecord {
  cov: number
}

interface RecallConfig {
  sampleN?: number
  k?: number
  maxCharsPerNote?: number
  chunkMaxChars?: number
  chunkMinChars?: number
  genTimeoutMs?: number
  genMaxTokens?: number
  embedding?: unknown
  promptVersion?: number
  chat?: { model?: unknown; profileType?: unknown }
}

interface RecallNote {
  rel: string
  text?: string
}

interface RecallManifestConfig {
  sampleN?: number
  k?: number
  maxCharsPerNote?: number
  genTimeoutMs?: number
  genMaxTokens?: number
  model?: unknown
  profileType?: unknown
  promptVersion?: number
}

interface RecallManifest {
  config: RecallManifestConfig
  corpusNotes: number
  chunks: number
  corpusRels: string[]
  sampledRels: string[]
  generatedAt: string
}

interface EmbeddingCache {
  version: number
  generatedAt: string
  config: Record<string, unknown>
  chunksCount: number
  chunksFingerprint: string
  vectors: unknown[]
}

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

export function chunkMarkdown(text: unknown, { maxChars = 1200, minChars = 30 }: { maxChars?: number; minChars?: number } = {}): RecallChunk[] {
  const lines = String(text || '').split('\n')
  const chunks: RecallChunk[] = []
  let heading = ''
  let buf: string[] = []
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

export function cosineSimilarity(a: unknown, b: unknown): number {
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

export function topKBySimilarity(queryVector: number[], chunks: RecallChunk[], k: number): RecallChunk[] {
  return (Array.isArray(chunks) ? chunks : [])
    .map((chunk) => ({ chunk, score: cosineSimilarity(queryVector, chunk.vector) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, k)
    .map(({ chunk }) => chunk)
}

export function parseGeneratedQuestions(text: unknown): RecallQuestion[] {
  let parsed
  try { parsed = JSON.parse(String(text)) } catch { return [] }
  const list = isPlainObject(parsed) && Array.isArray(parsed.questions) ? parsed.questions : []
  const out: RecallQuestion[] = []
  for (const item of list) {
    const itemRecord = isPlainObject(item) ? item : {}
    const query = typeof itemRecord.query === 'string' ? itemRecord.query.trim() : ''
    const answerPoints = Array.isArray(itemRecord.answerPoints)
      ? itemRecord.answerPoints.filter((point): point is string => typeof point === 'string' && Boolean(point.trim())).map((point) => point.trim())
      : []
    if (query && answerPoints.length > 0) out.push({ query, answerPoints })
  }
  return out
}

function isPlainObject(value: unknown): value is JsonRecord {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function addCandidate(out: string[], seen: Set<string>, value: unknown): void {
  const candidate = String(value || '').replace(/\s+/g, ' ').trim()
  if (candidate.length < 2 || candidate.length > 80) return
  const key = candidate.toLowerCase()
  if (seen.has(key)) return
  seen.add(key)
  out.push(candidate)
}

export function extractAnswerPointCandidates(text: unknown, { limit = 120 }: { limit?: number } = {}): string[] {
  const source = String(text || '')
  const out: string[] = []
  const seen = new Set<string>()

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

function normalizeForMatch(value: unknown): string {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase()
}

export function filterAnchoredQuestions(questions: RecallQuestion[], noteText: unknown): RecallQuestion[] {
  const hay = normalizeForMatch(noteText)
  const out = []
  for (const q of questions) {
    const anchored = q.answerPoints.filter((p) => hay.includes(normalizeForMatch(p)))
    if (anchored.length === q.answerPoints.length && anchored.length > 0) out.push(q)
  }
  return out
}

export function summarizeRecall(records: RecallRecord[]): { count: number; full: number; partial: number; miss: number; mean: number; fullRate: number; verdict: string } {
  const covs = records.map((r) => Number(r.cov)).filter((v) => Number.isFinite(v))
  const count = covs.length
  const full = covs.filter((c) => c >= 1).length
  const partial = covs.filter((c) => c > 0 && c < 1).length
  const miss = covs.filter((c) => c === 0).length
  const mean = count ? covs.reduce((a, b) => a + b, 0) / count : 0
  const fullRate = count ? full / count : 0
  let verdict: string
  if (fullRate >= 0.9) {
    verdict = 'Vector-recall lower bound already covers ~all queries; hybrid+rerank only higher → fallback is over-engineered for this corpus.'
  } else if (fullRate >= 0.7) {
    verdict = 'Mostly covered with a real miss tail; build the app-compatible store next to check whether hybrid/rerank closes the gap before judging fallback.'
  } else {
    verdict = 'Substantial recall gap even before ranking; fallback (or better retrieval) likely has genuine value here.'
  }
  return { count, full, partial, miss, mean, fullRate, verdict }
}

export function recallForQuestion(question: Required<RecallQuestion>, chunks: RecallChunk[], { k = 5 }: { k?: number } = {}): { cov: number; top: RecallChunk[] } {
  const top = topKBySimilarity(question.queryVector, chunks, k)
  const evidence = top.map((c) => c.text).join('\n')
  const { score } = computePointCoverage(question.answerPoints, evidence)
  return { cov: score == null ? 0 : score, top }
}

export function readJsonl(filePath: string): unknown[] {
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

export function appendJsonl(filePath: string, record: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.appendFileSync(filePath, `${JSON.stringify(record)}\n`)
}

export function indexByKey<T>(records: T[], getKey: (record: T) => string): Map<string, T> {
  const index = new Map<string, T>()
  for (const record of Array.isArray(records) ? records : []) {
    const key = getKey(record)
    if (key) index.set(key, record)
  }
  return index
}

export function createManifest({ config, corpus, sampled, chunksCount, generatedAt = new Date().toISOString() }: {
  config: RecallConfig
  corpus: RecallNote[]
  sampled: RecallNote[]
  chunksCount: number
  generatedAt?: string
}): RecallManifest {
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

export function manifestMatchesConfig(manifest: Partial<RecallManifest> | null | undefined, config: RecallConfig): boolean {
  const saved: RecallManifestConfig = manifest?.config || {}
  const current = {
    sampleN: config.sampleN,
    k: config.k,
    maxCharsPerNote: config.maxCharsPerNote,
    model: config.chat?.model,
    profileType: config.chat?.profileType,
    promptVersion: config.promptVersion,
  }
  return saved.sampleN === current.sampleN
    && saved.k === current.k
    && saved.maxCharsPerNote === current.maxCharsPerNote
    && saved.model === current.model
    && saved.profileType === current.profileType
    && saved.promptVersion === current.promptVersion
}

function stableJson(value: unknown): string {
  return JSON.stringify(value)
}

export function fingerprintChunks(chunks: RecallChunk[]): string {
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

function embeddingCacheConfig(config: RecallConfig): Record<string, unknown> {
  return {
    maxCharsPerNote: config.maxCharsPerNote,
    chunkMaxChars: config.chunkMaxChars,
    chunkMinChars: config.chunkMinChars,
    embedding: config.embedding,
  }
}

export function createEmbeddingCache({ config, chunks, vectors, generatedAt = new Date().toISOString() }: {
  config: RecallConfig
  chunks: RecallChunk[]
  vectors: unknown[]
  generatedAt?: string
}): EmbeddingCache {
  return {
    version: 1,
    generatedAt,
    config: embeddingCacheConfig(config),
    chunksCount: chunks.length,
    chunksFingerprint: fingerprintChunks(chunks),
    vectors,
  }
}

export function embeddingCacheMatches(cache: Partial<EmbeddingCache> | null | undefined, { config, chunks }: { config: RecallConfig; chunks: RecallChunk[] }): boolean {
  if (!cache || cache.version !== 1) return false
  if (!Array.isArray(cache.vectors) || cache.vectors.length !== chunks.length) return false
  if (cache.chunksCount !== chunks.length) return false
  if (cache.chunksFingerprint !== fingerprintChunks(chunks)) return false
  return stableJson(cache.config) === stableJson(embeddingCacheConfig(config))
}
