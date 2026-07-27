const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

export {}

const {
  appendCheckpoint,
  createRunFingerprint,
  initializeRunState,
  readJsonl,
  stableJson,
  writeRunProgress,
} = require('./rag-eval-run-state.ts')

test('run fingerprint and stable JSON ignore object key order', () => {
  assert.equal(stableJson({ b: 2, a: { d: 4, c: 3 } }), '{"a":{"c":3,"d":4},"b":2}')
  assert.equal(createRunFingerprint({ b: 2, a: 1 }), createRunFingerprint({ a: 1, b: 2 }))
})

test('run state checkpoints resume by latest question id', () => {
  const runDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-eval-state-'))
  const state = initializeRunState({
    runDirectory,
    identity: { model: 'test' },
    questionIds: ['q1', 'q2'],
    resume: true,
  })
  appendCheckpoint(state.entriesPath, { id: 'q1', attempt: 1 })
  appendCheckpoint(state.entriesPath, { id: 'q1', attempt: 2 })
  const resumed = initializeRunState({
    runDirectory,
    identity: { model: 'test' },
    questionIds: ['q1', 'q2'],
    resume: true,
  })
  assert.equal(resumed.completedById.get('q1')?.attempt, 2)
})

test('readJsonl tolerates an interrupted final line and progress writes atomically', () => {
  const runDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-eval-state-'))
  const entriesPath = path.join(runDirectory, 'entries.jsonl')
  fs.writeFileSync(entriesPath, '{"id":"q1"}\n{"id":')
  assert.deepEqual(readJsonl(entriesPath), [{ id: 'q1' }])

  const progressPath = path.join(runDirectory, 'progress.json')
  writeRunProgress(progressPath, { completed: 1, total: 2 })
  const progress = JSON.parse(fs.readFileSync(progressPath, 'utf8'))
  assert.equal(progress.completed, 1)
  assert.equal(progress.total, 2)
  assert.equal(progress.schemaVersion, 1)
})

