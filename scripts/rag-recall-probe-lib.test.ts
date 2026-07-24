import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  stripObsidianSyntax,
  chunkMarkdown,
  cosineSimilarity,
  topKBySimilarity,
  isCorpusFile,
  parseGeneratedQuestions,
  extractAnswerPointCandidates,
  filterAnchoredQuestions,
  summarizeRecall,
  readJsonl,
  appendJsonl,
  indexByKey,
  createManifest,
  manifestMatchesConfig,
  fingerprintChunks,
  createEmbeddingCache,
  embeddingCacheMatches,
} from './rag-recall-probe-lib'

test('stripObsidianSyntax removes frontmatter and unwraps wikilinks', () => {
  const input = '---\ntitle: x\ntags: [a]\n---\n# H\n看 [[RAG 索引|索引]] 和 [[bge-m3]]。'
  const out = stripObsidianSyntax(input)
  assert.equal(out.includes('---'), false)
  assert.equal(out.includes('title: x'), false)
  assert.match(out, /看 索引 和 bge-m3。/)
  assert.match(out, /# H/)
})

test('stripObsidianSyntax removes embeds before unwrapping wikilinks', () => {
  const input = 'pre ![[embedded-note]] mid [[real-note|shown]] post'
  const out = stripObsidianSyntax(input)
  assert.equal(out.includes('embedded-note'), false)
  assert.match(out, /shown/)
})

test('chunkMarkdown splits by heading and caps long bodies', () => {
  const md = '# 标题A\n' + 'a'.repeat(50) + '\n## 标题B\n' + 'b'.repeat(1500)
  const chunks = chunkMarkdown(md, { maxChars: 1000 })
  assert.equal(chunks.length, 3) // A(50) + B split into 1000 + 500
  assert.equal(chunks[0].headingPath, '标题A')
  assert.equal(chunks[1].headingPath, '标题B')
  assert.equal(chunks[2].headingPath, '标题B')
  assert.ok(chunks[1].text.length <= 1000)
})

test('chunkMarkdown drops tiny fragments below floor', () => {
  const chunks = chunkMarkdown('# H\nok\n\n   \n', { maxChars: 1000, minChars: 30 })
  assert.equal(chunks.length, 0) // "ok" is below minChars 30
})

test('cosineSimilarity computes correctly and handles zero vectors', () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1)
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0)
  assert.equal(cosineSimilarity([0, 0], [1, 1]), 0)
  assert.ok(Math.abs(cosineSimilarity([1, 1], [1, 0]) - 0.7071) < 0.001)
})

test('topKBySimilarity returns the k most similar chunks in order', () => {
  const chunks = [
    { text: 'far', vector: [0, 1] },
    { text: 'near', vector: [1, 0] },
    { text: 'mid', vector: [1, 1] },
  ]
  const top = topKBySimilarity([1, 0], chunks, 2)
  assert.equal(top.length, 2)
  assert.equal(top[0].text, 'near')
  assert.equal(top[1].text, 'mid')
})

test('isCorpusFile rejects junk dirs, templates, drawings; keeps real notes', () => {
  assert.equal(isCorpusFile('02_Agent学习/RAG 实战.md'), true)
  assert.equal(isCorpusFile('01_项目/织词AI/架构.md'), true)
  assert.equal(isCorpusFile('.venv-tools/whatever.md'), false)
  assert.equal(isCorpusFile('模板/项目复盘模板.md'), false)
  assert.equal(isCorpusFile('Excalidraw/Drawing 1.excalidraw.md'), false)
  assert.equal(isCorpusFile('02_Agent学习/首页导航.md'), false)
  assert.equal(isCorpusFile('金融量化Agent岗_笔试逻辑数学题库.md'), false)
})

test('parseGeneratedQuestions accepts valid JSON and rejects malformed', () => {
  const ok = parseGeneratedQuestions(JSON.stringify({
    questions: [{ query: '向量多少维?', answerPoints: ['embeddingDim', 'bge-m3'] }],
  }))
  assert.equal(ok.length, 1)
  assert.equal(ok[0].query, '向量多少维?')
  assert.deepEqual(ok[0].answerPoints, ['embeddingDim', 'bge-m3'])

  assert.deepEqual(parseGeneratedQuestions('not json'), [])
  assert.deepEqual(parseGeneratedQuestions(JSON.stringify({ questions: [{ query: '', answerPoints: [] }] })), [])
})

test('extractAnswerPointCandidates keeps headings, emphasized terms, and identifiers', () => {
  const note = [
    '# Agent Loop 设计',
    '核心机制：状态机驱动工具调用。',
    '关键字段是 `thread_id` 和 `ToolRegistry`。',
    '这里还有 **Prompt Caching** 与 **结构化错误上下文**。',
    '文件路径是 agent_loop.py。',
  ].join('\n')

  const candidates = extractAnswerPointCandidates(note)
  assert.ok(candidates.includes('Agent Loop 设计'))
  assert.ok(candidates.includes('状态机驱动工具调用'))
  assert.ok(candidates.includes('thread_id'))
  assert.ok(candidates.includes('ToolRegistry'))
  assert.ok(candidates.includes('Prompt Caching'))
  assert.ok(candidates.includes('结构化错误上下文'))
  assert.ok(candidates.includes('agent_loop.py'))
})

test('filterAnchoredQuestions keeps only answerPoints present verbatim in the note', () => {
  const note = 'RAG 的 embeddingDim 是 1024,模型是 bge-m3。'
  const questions = [
    { query: 'q1', answerPoints: ['embeddingDim', 'bge-m3'] },
    { query: 'q2', answerPoints: ['embeddingDim', 'nonexistent-term'] },
    { query: 'q3', answerPoints: ['nope'] },
  ]
  const kept = filterAnchoredQuestions(questions, note)
  assert.equal(kept.length, 1)
  assert.equal(kept[0].query, 'q1')
})

test('summarizeRecall reports distribution and verdict', () => {
  const s = summarizeRecall([
    { cov: 1 }, { cov: 1 }, { cov: 1 }, { cov: 0.5 }, { cov: 0 },
  ])
  assert.equal(s.count, 5)
  assert.equal(s.full, 3)
  assert.equal(s.partial, 1)
  assert.equal(s.miss, 1)
  assert.ok(Math.abs(s.mean - 0.7) < 0.001)
  assert.equal(s.fullRate, 0.6)
  assert.equal(typeof s.verdict, 'string')
})

test('readJsonl and appendJsonl persist resumable checkpoint records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recall-probe-jsonl-'))
  const file = path.join(dir, 'records.jsonl')

  appendJsonl(file, { id: 'a', value: 1 })
  fs.appendFileSync(file, 'not json\n')
  appendJsonl(file, { id: 'b', value: 2 })

  assert.deepEqual(readJsonl(file), [
    { id: 'a', value: 1 },
    { id: 'b', value: 2 },
  ])
  assert.deepEqual(readJsonl(path.join(dir, 'missing.jsonl')), [])
})

test('indexByKey keeps existing checkpoint records addressable for resume', () => {
  const records = [
    { sourceRel: 'a.md', query: 'q1', value: 1 },
    { sourceRel: 'a.md', query: 'q1', value: 2 },
    { sourceRel: 'b.md', query: 'q2', value: 3 },
  ]
  const index = indexByKey(records, (record) => `${record.sourceRel}\n${record.query}`)

  assert.equal(index.size, 2)
  const first = index.get('a.md\nq1')
  const second = index.get('b.md\nq2')
  assert.ok(first)
  assert.ok(second)
  assert.equal(first.value, 2)
  assert.equal(second.value, 3)
})

test('createManifest fixes sampled note paths for resumable runs', () => {
  const manifest = createManifest({
    config: { sampleN: 2, k: 5, promptVersion: 2 },
    corpus: [
      { rel: 'b.md', text: 'bbb' },
      { rel: 'a.md', text: 'aaa' },
      { rel: 'c.md', text: 'ccc' },
    ],
    sampled: [
      { rel: 'c.md' },
      { rel: 'a.md' },
    ],
    chunksCount: 7,
    generatedAt: '2026-06-04T00:00:00.000Z',
  })

  assert.deepEqual(manifest.sampledRels, ['c.md', 'a.md'])
  assert.deepEqual(manifest.corpusRels, ['a.md', 'b.md', 'c.md'])
  assert.equal(manifest.config.sampleN, 2)
  assert.equal(manifest.config.promptVersion, 2)
  assert.equal(manifest.chunks, 7)
})

test('manifestMatchesConfig rejects checkpoint reuse across incompatible configs', () => {
  const manifest = {
    config: {
      sampleN: 2,
      k: 5,
      maxCharsPerNote: 12000,
      model: 'deepseek-v4-flash',
      profileType: 'openaiCompatible',
      promptVersion: 2,
    },
  }
  const config = {
    sampleN: 2,
    k: 5,
    maxCharsPerNote: 12000,
    promptVersion: 2,
    chat: { model: 'deepseek-v4-flash', profileType: 'openaiCompatible' },
  }

  assert.equal(manifestMatchesConfig(manifest, config), true)
  assert.equal(manifestMatchesConfig(manifest, { ...config, k: 10 }), false)
  assert.equal(manifestMatchesConfig(manifest, { ...config, promptVersion: 3 }), false)
  assert.equal(manifestMatchesConfig(manifest, { ...config, chat: { ...config.chat, model: 'other-model' } }), false)
})

test('fingerprintChunks changes when chunk identity or text changes', () => {
  const chunks = [
    { rel: 'a.md', headingPath: 'H', text: 'alpha' },
    { rel: 'b.md', headingPath: 'H2', text: 'beta' },
  ]

  const base = fingerprintChunks(chunks)
  assert.equal(fingerprintChunks([...chunks]), base)
  assert.notEqual(fingerprintChunks([{ ...chunks[0], text: 'changed' }, chunks[1]]), base)
  assert.notEqual(fingerprintChunks([chunks[1], chunks[0]]), base)
})

test('embedding cache matches only the same embedding and chunk config', () => {
  const config = {
    maxCharsPerNote: 12000,
    chunkMaxChars: 1200,
    chunkMinChars: 30,
    embedding: { interfaceType: 'transformers', model: 'bge-m3', dtype: 'q8' },
  }
  const chunks = [
    { rel: 'a.md', headingPath: 'H', text: 'alpha' },
    { rel: 'b.md', headingPath: 'H2', text: 'beta' },
  ]
  const cache = createEmbeddingCache({
    config,
    chunks,
    vectors: [[1, 0], [0, 1]],
    generatedAt: '2026-06-04T00:00:00.000Z',
  })

  assert.equal(embeddingCacheMatches(cache, { config, chunks }), true)
  assert.equal(embeddingCacheMatches(cache, { config: { ...config, chunkMaxChars: 800 }, chunks }), false)
  assert.equal(embeddingCacheMatches(cache, { config: { ...config, embedding: { ...config.embedding, dtype: 'fp32' } }, chunks }), false)
  assert.equal(embeddingCacheMatches(cache, { config, chunks: [{ ...chunks[0], text: 'changed' }, chunks[1]] }), false)
  assert.equal(embeddingCacheMatches({ ...cache, vectors: [[1, 0]] }, { config, chunks }), false)
})
