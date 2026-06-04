const test = require('node:test')
const assert = require('node:assert/strict')

const {
  stripObsidianSyntax,
  chunkMarkdown,
  cosineSimilarity,
  topKBySimilarity,
  isCorpusFile,
  parseGeneratedQuestions,
  filterAnchoredQuestions,
  summarizeRecall,
} = require('./rag-recall-probe-lib')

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
