const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { createShutdownGuard } = require('./eval-shutdown-guard')

test('shutdown guard is a no-op before shutdown is registered', async () => {
  const guard = createShutdownGuard()

  await assert.doesNotReject(() => guard.shutdownOnce())
})

test('shutdown guard calls the registered shutdown once', async () => {
  const guard = createShutdownGuard()
  let calls = 0
  guard.setShutdown(async () => { calls += 1 })

  await guard.shutdownOnce()
  await guard.shutdownOnce()

  assert.equal(calls, 1)
})

test('shutdown guard waits for async shutdown work', async () => {
  const guard = createShutdownGuard()
  const events = []
  guard.setShutdown(async () => {
    events.push('start')
    await Promise.resolve()
    events.push('done')
  })

  await guard.shutdownOnce()

  assert.deepEqual(events, ['start', 'done'])
})

test('eval runners explicitly shutdown inference client instead of waiting for exit', () => {
  const repoRoot = path.join(__dirname, '..')
  for (const scriptName of ['rag-eval-retrieval.js', 'rag-eval-agentic.js']) {
    const source = fs.readFileSync(path.join(repoRoot, 'scripts', scriptName), 'utf8')

    assert.match(source, /shutdownGuard\.setShutdown\(shutdown\)/, `${scriptName} should register shutdown`)
    assert.match(source, /await shutdownGuard\.shutdownOnce\(\)/, `${scriptName} should explicitly await shutdown`)
    assert.doesNotMatch(source, /process\.on\(['"]exit['"]/, `${scriptName} should not rely on process exit`)
  }
})
