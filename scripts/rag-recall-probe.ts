#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')

const { configureQuietNativeLogging } = require('./rag-eval-native-logging')
configureQuietNativeLogging(process.env)

const { setupEvalInferenceClient } = require('./eval-inference-helper')
const { createShutdownGuard } = require('./eval-shutdown-guard')
const { generateChatCompletion } = require('../electron/aiGeneration/generationClient')
const { buildChatProfile } = require('./rag-eval-agentic.ts')

import {
  type RecallChunk,
  type RecallQuestion,
  isCorpusFile,
  stripObsidianSyntax,
  chunkMarkdown,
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
  createEmbeddingCache,
  embeddingCacheMatches,
} from './rag-recall-probe-lib'

const shutdownGuard = createShutdownGuard()

interface RecallCorpusNote {
  rel: string
  text: string
}

interface RecallQuestionRecord {
  query: string
  answerPoints: string[]
  sourceRel: string
  queryVector?: number[]
}

interface StoredQuestionEntry {
  sourceRel: string
  questions: RecallQuestion[]
}

interface StoredRecallRecord {
  query: string
  sourceRel: string
  answerPoints: string[]
  k: number
  cov: number
  topRels: Array<string | undefined>
}

interface PartialEmbeddingRecord {
  index: number
  vector: number[]
}

function parsePositiveInteger(name: string, raw: unknown, fallback: string): number {
  const value = Number(raw ?? fallback)
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`)
  }
  return value
}

function resolveConfig(env = process.env) {
  if (!env.AIDOC_OBBASE_DIR) throw new Error('AIDOC_OBBASE_DIR is required (path to the Obsidian vault)')
  if (!env.AIDOC_AGENTIC_MODEL) throw new Error('AIDOC_AGENTIC_MODEL is required (chat model for question generation)')
  const sampleN = parsePositiveInteger('AIDOC_RECALL_SAMPLE_N', env.AIDOC_RECALL_SAMPLE_N, '40')
  return {
    obbaseDir: env.AIDOC_OBBASE_DIR,
    sampleN,
    k: parsePositiveInteger('AIDOC_RECALL_K', env.AIDOC_RECALL_K, '5'),
    maxCharsPerNote: parsePositiveInteger('AIDOC_RECALL_MAX_NOTE_CHARS', env.AIDOC_RECALL_MAX_NOTE_CHARS, '12000'),
    reportJson: env.AIDOC_RECALL_REPORT_JSON || 'docs/rag/eval/obbase-recall-report.json',
    reportMd: env.AIDOC_RECALL_REPORT_MD || 'docs/rag/eval/obbase-recall-report.md',
    runDir: env.AIDOC_RECALL_RUN_DIR || 'docs/rag/eval/obbase-recall-run',
    embedCache: env.AIDOC_RECALL_EMBED_CACHE || 'docs/rag/eval/obbase-recall-embed-cache.json',
    promptVersion: 4,
    chunkMaxChars: 1200,
    chunkMinChars: 30,
    embedding: {
      interfaceType: 'transformers',
      model: 'bge-m3',
      dtype: 'q8',
    },
    genTimeoutMs: parsePositiveInteger('AIDOC_RECALL_GEN_TIMEOUT_MS', env.AIDOC_RECALL_GEN_TIMEOUT_MS, '30000'),
    genMaxTokens: parsePositiveInteger('AIDOC_RECALL_GEN_MAX_TOKENS', env.AIDOC_RECALL_GEN_MAX_TOKENS, '2048'),
    chat: {
      profileType: env.AIDOC_AGENTIC_PROFILE_TYPE || 'openaiCompatible',
      baseUrl: env.AIDOC_AGENTIC_BASE_URL,
      apiKey: env.AIDOC_AGENTIC_API_KEY,
      model: env.AIDOC_AGENTIC_MODEL,
    },
  }
}

function readJson(filePath: string) {
  if (!fs.existsSync(filePath)) return null
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function writeJson(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`)
}

function writeJsonAtomic(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tempPath = `${filePath}.tmp-${process.pid}`
  fs.writeFileSync(tempPath, `${JSON.stringify(value)}\n`)
  fs.renameSync(tempPath, filePath)
}

function writeProgress(runDir: string, progress: Record<string, unknown>): void {
  writeJson(path.join(runDir, 'progress.json'), {
    ...progress,
    updatedAt: new Date().toISOString(),
  })
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function createEmbeddingCacheMeta(cache: { version: unknown; config: unknown; chunksCount: unknown; chunksFingerprint: unknown }) {
  return {
    version: cache.version,
    config: cache.config,
    chunksCount: cache.chunksCount,
    chunksFingerprint: cache.chunksFingerprint,
  }
}

function walkMarkdown(rootDir: string): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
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

function buildQuestionPrompt(noteText: string, answerPointCandidates: string[] = []): string {
  return [
    '你是一个帮助构造检索测试题的助手。下面是一篇用户笔记的正文。',
    '请基于这篇笔记，生成 1-2 个"用户口吻"的检索问题，问题要口语化，像真实用户提问。',
    '每个问题配 2-4 个 answerPoints。',
    'answerPoints 的硬性规则：',
    '1. 每个 answerPoint 必须从下面的候选列表里逐字复制。',
    '2. 不要改写、不要概括、不要翻译、不要加同义词。',
    '3. 如果候选列表里没有合适短语，就输出 {"questions":[]}.',
    '只输出 JSON：{"questions":[{"query":"...","answerPoints":["...","..."]}]}',
    '',
    '候选 answerPoints（只能从这里选择）：',
    JSON.stringify(answerPointCandidates.slice(0, 60), null, 2),
    '',
    '笔记正文：',
    noteText.slice(0, 8000),
  ].join('\n')
}

function sample<T>(array: T[], n: number): T[] {
  const copy = [...array]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy.slice(0, n)
}

async function main() {
  const config = resolveConfig(process.env)
  const runDir = config.runDir
  const manifestPath = path.join(runDir, 'manifest.json')
  const questionsPath = path.join(runDir, 'questions.jsonl')
  const recordsPath = path.join(runDir, 'records.jsonl')
  fs.mkdirSync(runDir, { recursive: true })
  writeProgress(runDir, { stage: 'start', done: 0, total: null })
  let manifest = readJson(manifestPath)
  if (manifest?.sampledRels?.length > 0 && !manifestMatchesConfig(manifest, config)) {
    throw new Error(`Existing recall run manifest is incompatible with current config: ${manifestPath}. Use a new AIDOC_RECALL_RUN_DIR or remove the old run directory.`)
  }

  const chatProfile = buildChatProfile(config.chat.profileType, {
    baseUrl: config.chat.baseUrl,
    apiKey: config.chat.apiKey,
    model: config.chat.model,
  })
  const generate = async (prompt: string): Promise<string> => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(new Error(`question generation timed out after ${config.genTimeoutMs}ms`)), config.genTimeoutMs)
    try {
      const r = await generateChatCompletion({
        profile: chatProfile,
        messages: [{ role: 'user', content: prompt }],
        options: { maxOutputTokens: config.genMaxTokens },
        signal: controller.signal,
      })
      return r.text || ''
    } finally {
      clearTimeout(timeout)
    }
  }

  // 1. Scan + clean corpus.
  const allFiles = walkMarkdown(config.obbaseDir)
  const corpus: RecallCorpusNote[] = []
  for (const abs of allFiles) {
    const rel = path.relative(config.obbaseDir, abs)
    if (!isCorpusFile(rel)) continue
    const raw = fs.readFileSync(abs, 'utf8')
    const text = stripObsidianSyntax(raw).slice(0, config.maxCharsPerNote)
    if (text.replace(/\s+/g, '').length < 200) continue // content-level floor (drop tiny notes)
    corpus.push({ rel, text })
  }
  console.log(`corpus: ${corpus.length} notes (from ${allFiles.length} md files)`)
  writeProgress(runDir, { stage: 'scanned', done: corpus.length, total: allFiles.length })

  // 2. Chunk + embed all corpus chunks (in memory).
  const { embeddings, shutdown } = await setupEvalInferenceClient()
  shutdownGuard.setShutdown(shutdown)
  const chunks: RecallChunk[] = []
  for (const note of corpus) {
    for (const c of chunkMarkdown(note.text, { maxChars: config.chunkMaxChars, minChars: config.chunkMinChars })) chunks.push({ ...c, rel: note.rel })
  }
  const cachedEmbeddings = readJson(config.embedCache)
  if (embeddingCacheMatches(cachedEmbeddings, { config, chunks })) {
    cachedEmbeddings.vectors.forEach((vector: number[], i: number) => { chunks[i].vector = vector })
    console.log(`chunks: ${chunks.length}; embedding cache hit: ${config.embedCache}`)
    writeProgress(runDir, { stage: 'embedding-cache-hit', done: chunks.length, total: chunks.length })
  } else {
    console.log(`chunks: ${chunks.length}; embedding cache miss: ${config.embedCache}`)
    const emptyCache = createEmbeddingCache({ config, chunks, vectors: [] })
    const partialMetaPath = `${config.embedCache}.partial.meta.json`
    const partialPath = `${config.embedCache}.partial.jsonl`
    const expectedMeta = createEmbeddingCacheMeta(emptyCache)
    const existingMeta = readJson(partialMetaPath)
    if (!sameJson(existingMeta, expectedMeta)) {
      writeJson(partialMetaPath, expectedMeta)
      fs.rmSync(partialPath, { force: true })
    }

    const partialRecords = readJsonl(partialPath) as PartialEmbeddingRecord[]
    for (const record of partialRecords) {
      if (Number.isInteger(record?.index) && record.index >= 0 && record.index < chunks.length && Array.isArray(record.vector)) {
        chunks[record.index].vector = record.vector
      }
    }
    const resumed = chunks.filter((chunk) => Array.isArray(chunk.vector)).length
    if (resumed > 0) {
      console.log(`embedding partial cache resumed: ${resumed}/${chunks.length}`)
      writeProgress(runDir, { stage: 'embedding-partial-cache-hit', done: resumed, total: chunks.length })
    }

    console.log('embedding...')
    const BATCH = 64
    const missingIndexes = chunks
      .map((chunk, index) => (Array.isArray(chunk.vector) ? null : index))
      .filter((index) => index !== null)
    for (let i = 0; i < missingIndexes.length; i += BATCH) {
      const indexes = missingIndexes.slice(i, i + BATCH)
      const vectors = await embeddings.embedDocuments(indexes.map((index) => chunks[index].text))
      indexes.forEach((chunkIndex, j) => {
        chunks[chunkIndex].vector = vectors[j]
        appendJsonl(partialPath, { index: chunkIndex, vector: vectors[j] })
      })
      const done = chunks.filter((chunk) => Array.isArray(chunk.vector)).length
      console.log(`embedded ${done}/${chunks.length}`)
      writeProgress(runDir, { stage: 'embedding', done, total: chunks.length })
    }
    writeJsonAtomic(config.embedCache, createEmbeddingCache({
      config,
      chunks,
      vectors: chunks.map((chunk) => chunk.vector),
    }))
    fs.rmSync(partialPath, { force: true })
    fs.rmSync(partialMetaPath, { force: true })
    console.log(`embedding cache written: ${config.embedCache}`)
  }

  // 3. Sample notes, generate questions, keep only anchored ones.
  const corpusByRel = new Map(corpus.map((note) => [note.rel, note]))
  let sampled: RecallCorpusNote[]
  if (manifest?.sampledRels?.length > 0) {
    sampled = manifest.sampledRels
      .map((rel: string) => corpusByRel.get(rel))
      .filter((note: RecallCorpusNote | undefined): note is RecallCorpusNote => Boolean(note))
    console.log(`resume manifest: ${sampled.length}/${manifest.sampledRels.length} sampled notes`)
  } else {
    sampled = sample(corpus, Math.min(config.sampleN, corpus.length))
    manifest = createManifest({ config, corpus, sampled, chunksCount: chunks.length })
    writeJson(manifestPath, manifest)
    console.log(`manifest: ${manifestPath}`)
  }
  writeProgress(runDir, { stage: 'sampled', done: sampled.length, total: Math.min(config.sampleN, corpus.length) })

  const questionEntries = readJsonl(questionsPath) as StoredQuestionEntry[]
  const questionsBySource = indexByKey(questionEntries, (entry) => entry.sourceRel)
  const questions: RecallQuestionRecord[] = []
  for (let i = 0; i < sampled.length; i++) {
    const note = sampled[i]
    const existing = questionsBySource.get(note.rel)
    if (existing) {
      console.log(`gen ${i + 1}/${sampled.length}: ${note.rel} (resume ${existing.questions.length})`)
      for (const q of existing.questions) questions.push({ ...q, sourceRel: note.rel })
      writeProgress(runDir, { stage: 'questions', done: i + 1, total: sampled.length })
      continue
    }

    console.log(`gen ${i + 1}/${sampled.length}: ${note.rel}`)
    let raw = ''
    const answerPointCandidates = extractAnswerPointCandidates(note.text)
    const candidateSet = new Set(answerPointCandidates.map((candidate) => candidate.toLowerCase()))
    try {
      raw = await generate(buildQuestionPrompt(note.text, answerPointCandidates))
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error(`gen failed ${note.rel}: ${message}`)
      continue
    }
    const candidateQuestions = parseGeneratedQuestions(raw)
      .map((q) => ({
        ...q,
        answerPoints: q.answerPoints.filter((point) => candidateSet.has(point.toLowerCase())),
      }))
      .filter((q) => q.answerPoints.length > 0)
    const anchored = filterAnchoredQuestions(candidateQuestions, note.text)
    console.log(`anchored ${note.rel}: ${anchored.length}`)
    appendJsonl(questionsPath, {
      sourceRel: note.rel,
      questions: anchored,
      generatedAt: new Date().toISOString(),
    })
    for (const q of anchored) questions.push({ ...q, sourceRel: note.rel })
    writeProgress(runDir, { stage: 'questions', done: i + 1, total: sampled.length })
  }
  console.log(`questions: ${questions.length} (anchored, from ${sampled.length} sampled notes)`)
  if (questions.length === 0) {
    throw new Error('No anchored questions were generated; cannot compute a recall verdict.')
  }

  // 4. Embed each query, measure top-k vector recall.
  const existingRecords = readJsonl(recordsPath) as StoredRecallRecord[]
  const recordsByKey = indexByKey(existingRecords.filter((record) => record.k === config.k), (record) => `${record.sourceRel}\n${record.query}`)
  const records = [...recordsByKey.values()]
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i]
    const key = `${q.sourceRel}\n${q.query}`
    if (recordsByKey.has(key)) {
      console.log(`recall ${i + 1}/${questions.length}: ${q.query} (resume)`)
      writeProgress(runDir, { stage: 'recall', done: i + 1, total: questions.length })
      continue
    }

    console.log(`recall ${i + 1}/${questions.length}: ${q.query}`)
    const evaluationQuestion = { ...q, queryVector: await embeddings.embedQuery(q.query) }
    const { cov, top } = recallForQuestion(evaluationQuestion, chunks, { k: config.k })
    const record = { query: q.query, sourceRel: q.sourceRel, answerPoints: q.answerPoints, k: config.k, cov, topRels: top.map((c) => c.rel) }
    recordsByKey.set(key, record)
    records.push(record)
    appendJsonl(recordsPath, record)
    writeProgress(runDir, { stage: 'recall', done: i + 1, total: questions.length })
  }

  // 5. Summarize + write report.
  const summary = summarizeRecall(records)
  const generatedAt = new Date().toISOString()
  const report = { generatedAt, config: { sampleN: config.sampleN, k: config.k, corpusNotes: corpus.length, chunks: chunks.length, runDir }, summary, records }
  fs.mkdirSync(path.dirname(config.reportJson), { recursive: true })
  fs.mkdirSync(path.dirname(config.reportMd), { recursive: true })
  fs.writeFileSync(config.reportJson, `${JSON.stringify(report, null, 2)}\n`)

  const md = [
    '# ObBase Recall Probe (vector lower bound)',
    '',
    `Generated: ${generatedAt}`,
    `Corpus: ${corpus.length} notes, ${chunks.length} chunks; queries: ${records.length}; top-k=${config.k}`,
    '',
    '## Verdict',
    '',
    summary.verdict,
    '',
    '## Distribution',
    '',
    `- full coverage (cov=1): ${summary.full}/${summary.count} (${(summary.fullRate * 100).toFixed(1)}%)`,
    `- partial (0<cov<1): ${summary.partial}`,
    `- miss (cov=0): ${summary.miss}`,
    `- mean cov: ${summary.mean.toFixed(3)}`,
    '',
    '## Miss / partial queries',
    '',
    '| cov | query | source note | answer points |',
    '| ---: | --- | --- | --- |',
    ...records.filter((r) => r.cov < 1).sort((a, b) => a.cov - b.cov)
      .map((r) => `| ${r.cov.toFixed(2)} | ${r.query.replace(/\|/g, '/')} | ${r.sourceRel} | ${r.answerPoints.join(', ').replace(/\|/g, '/')} |`),
    '',
  ].join('\n')
  fs.writeFileSync(config.reportMd, md)

  console.log(`\nfull-coverage rate: ${(summary.fullRate * 100).toFixed(1)}%  mean cov: ${summary.mean.toFixed(3)}`)
  console.log(`verdict: ${summary.verdict}`)
  console.log(`report: ${config.reportMd}`)
  writeProgress(runDir, { stage: 'done', done: records.length, total: questions.length })
  await shutdownGuard.shutdownOnce()
}

main().catch(async (error: unknown) => {
  await shutdownGuard.shutdownOnce()
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})

export { resolveConfig }
