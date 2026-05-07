const test = require('node:test')
const assert = require('node:assert/strict')

const { createCrossEncoderScoreFn } = require('./crossEncoderModel')

test('createCrossEncoderScoreFn lazily loads the pipeline once across many calls', async () => {
  let loadCount = 0
  const fakePipeline = async () => [{ label: 'LABEL_0', score: 0.42 }]
  const scoreFn = createCrossEncoderScoreFn({
    async loadPipeline() {
      loadCount += 1
      return fakePipeline
    },
  })

  const a = await scoreFn({ query: 'q', passage: 'p1' })
  const b = await scoreFn({ query: 'q', passage: 'p2' })

  assert.equal(loadCount, 1)
  assert.equal(a, 0.42)
  assert.equal(b, 0.42)
})

test('createCrossEncoderScoreFn passes query + passage as paired strings', async () => {
  const calls = []
  const fakePipeline = async (input) => {
    calls.push(input)
    return [{ score: 0.5 }]
  }
  const scoreFn = createCrossEncoderScoreFn({
    async loadPipeline() {
      return fakePipeline
    },
  })

  await scoreFn({ query: 'apple', passage: 'red fruit' })

  assert.deepEqual(calls[0], { text: 'apple', text_pair: 'red fruit' })
})

test('createCrossEncoderScoreFn surfaces load errors', async () => {
  const scoreFn = createCrossEncoderScoreFn({
    async loadPipeline() {
      throw new Error('model missing')
    },
  })
  await assert.rejects(() => scoreFn({ query: 'q', passage: 'p' }), /model missing/)
})

test('createCrossEncoderScoreFn handles output as raw .data array fallback', async () => {
  const fakePipeline = async () => ({ data: [0.7] })
  const scoreFn = createCrossEncoderScoreFn({
    async loadPipeline() { return fakePipeline },
  })
  const score = await scoreFn({ query: 'q', passage: 'p' })
  assert.equal(score, 0.7)
})
