#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')

const { configureQuietNativeLogging } = require('./rag-eval-native-logging')
configureQuietNativeLogging(process.env)

const { setupEvalInferenceClient } = require('./eval-inference-helper')
const { createShutdownGuard } = require('./eval-shutdown-guard')
const { generateChatCompletion } = require('../electron/aiGeneration/generationClient')
const { buildChatProfile } = require('./rag-eval-agentic')

const {
  isCorpusFile,
  stripObsidianSyntax,
  chunkMarkdown,
  parseGeneratedQuestions,
  filterAnchoredQuestions,
  summarizeRecall,
  recallForQuestion,
} = require('./rag-recall-probe-lib')

const shutdownGuard = createShutdownGuard()

function parsePositiveInteger(name, raw, fallback) {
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
    chat: {
      profileType: env.AIDOC_AGENTIC_PROFILE_TYPE || 'openaiCompatible',
      baseUrl: env.AIDOC_AGENTIC_BASE_URL,
      apiKey: env.AIDOC_AGENTIC_API_KEY,
      model: env.AIDOC_AGENTIC_MODEL,
    },
  }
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

function buildQuestionPrompt(noteText) {
  return [
    '你是一个帮助构造检索测试题的助手。下面是一篇用户笔记的正文。',
    '请基于这篇笔记，生成 1-2 个"用户口吻"的检索问题(口语化、像真实用户提问，不要照抄笔记原句)。',
    '每个问题配 2-4 个 answerPoints：必须是**笔记原文里逐字出现**的关键术语/短语(英文标识符、字段名、专有名词优先)。',
    '只输出 JSON：{"questions":[{"query":"...","answerPoints":["...","..."]}]}',
    '',
    '笔记正文：',
    noteText.slice(0, 8000),
  ].join('\n')
}

function sample(array, n) {
  const copy = [...array]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy.slice(0, n)
}

async function main() {
  const config = resolveConfig(process.env)
  const chatProfile = buildChatProfile(config.chat.profileType, {
    baseUrl: config.chat.baseUrl,
    apiKey: config.chat.apiKey,
    model: config.chat.model,
  })
  const generate = async (prompt) => {
    const r = await generateChatCompletion({ profile: chatProfile, messages: [{ role: 'user', content: prompt }] })
    return r.text || ''
  }

  // 1. Scan + clean corpus.
  const allFiles = walkMarkdown(config.obbaseDir)
  const corpus = []
  for (const abs of allFiles) {
    const rel = path.relative(config.obbaseDir, abs)
    if (!isCorpusFile(rel)) continue
    const raw = fs.readFileSync(abs, 'utf8')
    const text = stripObsidianSyntax(raw).slice(0, config.maxCharsPerNote)
    if (text.replace(/\s+/g, '').length < 200) continue // content-level floor (drop tiny notes)
    corpus.push({ rel, text })
  }
  console.log(`corpus: ${corpus.length} notes (from ${allFiles.length} md files)`)

  // 2. Chunk + embed all corpus chunks (in memory).
  const { embeddings, shutdown } = await setupEvalInferenceClient()
  shutdownGuard.setShutdown(shutdown)
  const chunks = []
  for (const note of corpus) {
    for (const c of chunkMarkdown(note.text)) chunks.push({ ...c, rel: note.rel })
  }
  console.log(`chunks: ${chunks.length}; embedding...`)
  const BATCH = 64
  for (let i = 0; i < chunks.length; i += BATCH) {
    const slice = chunks.slice(i, i + BATCH)
    const vectors = await embeddings.embedDocuments(slice.map((c) => c.text))
    slice.forEach((c, j) => { c.vector = vectors[j] })
  }

  // 3. Sample notes, generate questions, keep only anchored ones.
  const sampled = sample(corpus, Math.min(config.sampleN, corpus.length))
  const questions = []
  for (const note of sampled) {
    let raw = ''
    try { raw = await generate(buildQuestionPrompt(note.text)) } catch (err) { console.error(`gen failed ${note.rel}: ${err.message}`); continue }
    const anchored = filterAnchoredQuestions(parseGeneratedQuestions(raw), note.text)
    for (const q of anchored) questions.push({ ...q, sourceRel: note.rel })
  }
  console.log(`questions: ${questions.length} (anchored, from ${sampled.length} sampled notes)`)
  if (questions.length === 0) {
    throw new Error('No anchored questions were generated; cannot compute a recall verdict.')
  }

  // 4. Embed each query, measure top-k vector recall.
  const records = []
  for (const q of questions) {
    q.queryVector = await embeddings.embedQuery(q.query)
    const { cov, top } = recallForQuestion(q, chunks, { k: config.k })
    records.push({ query: q.query, sourceRel: q.sourceRel, answerPoints: q.answerPoints, cov, topRels: top.map((c) => c.rel) })
  }

  // 5. Summarize + write report.
  const summary = summarizeRecall(records)
  const generatedAt = new Date().toISOString()
  const report = { generatedAt, config: { sampleN: config.sampleN, k: config.k, corpusNotes: corpus.length, chunks: chunks.length }, summary, records }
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
  await shutdownGuard.shutdownOnce()
}

main().catch(async (error) => {
  await shutdownGuard.shutdownOnce()
  console.error(error.message)
  process.exit(1)
})
